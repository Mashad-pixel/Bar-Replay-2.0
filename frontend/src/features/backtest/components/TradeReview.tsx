import React from 'react';
import { ChevronLeft, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { CandlestickChart } from '../../chart/components/CandlestickChart';
import { ReviewOverlay, overlayPhase } from '../../chart/utils/reviewOverlay';
import { BacktestMeta, ReviewPayload } from '../../../types/backtest';
import { fmtUsd, precisionFor, tsToDate } from '../utils/strategy';

interface Props {
  meta: BacktestMeta;
  review: ReviewPayload;
  symbol: string;
  playing: boolean;
  onStep: (direction: 'forward' | 'backward') => void;
  onTogglePlay: () => void;
  onBack: () => void;
  onClose: () => void;
}

const noop = () => {};

const btn = 'p-1.5 rounded bg-[#1b2232] hover:bg-[#252e42] text-[#cbd5e1] disabled:opacity-40';

export const TradeReview: React.FC<Props> = ({ meta, review, symbol, playing, onStep, onTogglePlay, onBack, onClose }) => {
  const t = review.trade;
  const clock = review.state.clock?.current_ts ?? 0;
  const overlay: ReviewOverlay = {
    cursorTs: clock,
    direction: t.direction,
    entryTs: t.entry_ts,
    entryPrice: t.entry_price,
    exitTs: t.exit_ts,
    exitPrice: t.exit_price,
    stopLoss: t.stop_loss,
    takeProfit: t.take_profit,
    netPnl: t.net_pnl,
    closingReason: t.closing_reason,
  };
  const phase = overlayPhase(overlay);
  const fmtTs = (ts: number) => new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 16);
  const phaseText =
    phase === 'before'
      ? 'Before entry. Step forward to reach the entry bar.'
      : phase === 'open'
        ? 'Position open. Stop-loss and take-profit are live.'
        : `Closed by ${t.closing_reason.replace(/_/g, ' ').toLowerCase()}. Final P&L ${fmtUsd(t.net_pnl)} (${t.return_pct.toFixed(2)}%).`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button type="button" onClick={onBack} className="flex items-center gap-1 px-2 py-1 rounded bg-[#1b2232] hover:bg-[#252e42] text-[11px] text-[#cbd5e1]">
            <ChevronLeft size={12} /> Back to results
          </button>
          <div className="text-[13px] font-semibold text-white">Trade review #{review.trade_index + 1}</div>
          <div className={`text-[11px] font-bold ${t.direction === 'LONG' ? 'text-[#2962ff]' : 'text-[#f23645]'}`}>{t.direction}</div>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" className={btn} onClick={() => onStep('backward')} aria-label="Step back"><SkipBack size={14} /></button>
          <button type="button" className={btn} onClick={onTogglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Pause size={14} /> : <Play size={14} />}</button>
          <button type="button" className={btn} onClick={() => onStep('forward')} aria-label="Step forward"><SkipForward size={14} /></button>
          <button type="button" className={`${btn} ml-2`} onClick={onClose} aria-label="Close review"><X size={14} /></button>
        </div>
      </div>

      <div className="h-[380px] flex flex-col bg-[#0c1018] border border-[#242b3a] rounded overflow-hidden">
        <CandlestickChart
          candles={review.state.candles}
          indicators={[]}
          chartType="CANDLES"
          precision={precisionFor(meta, symbol)}
          positions={[]}
          symbol={symbol}
          timeframeLabel={review.timeframe}
          accountBalance={0}
          cutMode={false}
          activeTool="cursor"
          drawings={[]}
          onSelectStartBar={noop}
          onAddDrawing={noop}
          onUpdateDrawing={noop}
          onDeleteDrawing={noop}
          reviewOverlay={overlay}
        />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
        <Info k="Replay clock (UTC)" v={fmtTs(clock)} />
        <Info k="Entry" v={`${fmtTs(t.entry_ts)} @ ${t.entry_price.toFixed(4)}`} />
        <Info k="Stop-loss / Take-profit" v={`${t.stop_loss ? t.stop_loss.toFixed(4) : '—'} / ${t.take_profit ? t.take_profit.toFixed(4) : '—'}`} />
        <Info k="Exit" v={phase === 'closed' ? `${fmtTs(t.exit_ts)} @ ${t.exit_price.toFixed(4)}` : '—'} />
        <Info k="Quantity" v={t.quantity.toFixed(4)} />
        <Info k="Fees" v={fmtUsd(t.fees)} />
        <Info k="Net P&L" v={phase === 'closed' ? fmtUsd(t.net_pnl) : '—'} tone={phase === 'closed' ? (t.net_pnl >= 0 ? 'pos' : 'neg') : undefined} />
        <Info k="Status" v={phaseText} wide />
      </div>
      <div className="text-[10px] text-[#5f6b80]">
        Candles after the replay clock are never sent. Current bar: {tsToDate(clock)}. Signals and fills use bar opens and closes only.
      </div>
    </div>
  );
};

const Info: React.FC<{ k: string; v: string; tone?: 'pos' | 'neg'; wide?: boolean }> = ({ k, v, tone, wide }) => (
  <div className={`bg-[#0c1018] border border-[#242b3a] rounded p-2 ${wide ? 'col-span-2 md:col-span-4' : ''}`}>
    <div className="text-[10px] text-[#738299]">{k}</div>
    <div className={`font-mono text-[11px] mt-0.5 ${tone === 'pos' ? 'text-[#089981]' : tone === 'neg' ? 'text-[#f23645]' : 'text-[#e2e8f0]'}`}>{v}</div>
  </div>
);
