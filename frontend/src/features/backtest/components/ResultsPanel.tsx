import React from 'react';
import { Play } from 'lucide-react';
import { BacktestResult, BacktestTrade } from '../../../types/backtest';
import { fmtDuration, fmtPct, fmtProfitFactor, fmtUsd } from '../utils/strategy';

interface Props {
  result: BacktestResult;
  onReview: (index: number) => void;
}

const tsLabel = (ts: number) => new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 16);

const Tile: React.FC<{ k: string; v: string; tone?: 'pos' | 'neg' | 'neutral' }> = ({ k, v, tone = 'neutral' }) => (
  <div className="bg-[#0c1018] border border-[#242b3a] rounded p-2">
    <div className="text-[10px] text-[#738299]">{k}</div>
    <div className={`font-mono font-bold text-[12px] mt-0.5 ${tone === 'pos' ? 'text-[#089981]' : tone === 'neg' ? 'text-[#f23645]' : 'text-white'}`}>{v}</div>
  </div>
);

function linePath(values: number[], width: number, height: number, min: number, max: number): string {
  if (values.length < 2) return '';
  const span = Math.max(1e-9, max - min);
  return values
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (values.length - 1)) * width).toFixed(1)},${(height - ((v - min) / span) * height).toFixed(1)}`)
    .join(' ');
}

const EquityChart: React.FC<{ result: BacktestResult }> = ({ result }) => {
  const pts = result.equity_curve;
  if (pts.length < 2) return <div className="text-[11px] text-[#738299] py-6 text-center">Not enough bars to draw an equity curve.</div>;
  const w = 600, h = 140;
  const eq = pts.map((p) => p.equity);
  const min = Math.min(...eq, result.config.initial_capital as number), max = Math.max(...eq, result.config.initial_capital as number);
  const baseline = h - ((((result.config.initial_capital as number) - min) / Math.max(1e-9, max - min)) * h);
  const up = eq[eq.length - 1] >= (result.config.initial_capital as number);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[140px] bg-[#0c1018] border border-[#242b3a] rounded" preserveAspectRatio="none">
      <line x1="0" x2={w} y1={baseline} y2={baseline} stroke="#363c4e" strokeDasharray="4 4" />
      <path d={linePath(eq, w, h, min, max)} fill="none" stroke={up ? '#089981' : '#f23645'} strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
      <text x="6" y="12" fill="#738299" fontSize="10">{fmtUsd(max, 0)}</text>
      <text x="6" y={h - 4} fill="#738299" fontSize="10">{fmtUsd(min, 0)}</text>
    </svg>
  );
};

const DrawdownChart: React.FC<{ result: BacktestResult }> = ({ result }) => {
  const pts = result.drawdown_curve.map((p) => p.drawdown_pct);
  if (pts.length < 2) return null;
  const w = 600, h = 90;
  const max = Math.max(1, ...pts);
  // Zero drawdown sits at the top of the chart; deeper drawdowns hang lower.
  const coords = pts.map((v, i) => `${((i / (pts.length - 1)) * w).toFixed(1)},${((v / max) * h).toFixed(1)}`);
  const line = `M${coords.join(' L')}`;
  const area = `${line} L${w},0 L0,0 Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[90px] bg-[#0c1018] border border-[#242b3a] rounded" preserveAspectRatio="none">
      <path d={area} fill="#f23645" fillOpacity={0.18} />
      <path d={line} fill="none" stroke="#f23645" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
      <text x="6" y="12" fill="#738299" fontSize="10">Drawdown, deepest -{max.toFixed(2)}%</text>
    </svg>
  );
};

const TradeRow: React.FC<{ t: BacktestTrade; index: number; onReview: (i: number) => void }> = ({ t, index, onReview }) => (
  <tr className="border-b border-[#1b2232] hover:bg-[#131823]">
    <td className="px-2 py-1 text-[#738299]">{index + 1}</td>
    <td className="px-2 py-1 font-mono text-[10px] text-[#cbd5e1] whitespace-nowrap">{tsLabel(t.entry_timestamp)}</td>
    <td className="px-2 py-1 font-mono text-[10px] text-[#cbd5e1] whitespace-nowrap">{tsLabel(t.exit_timestamp)}</td>
    <td className={`px-2 py-1 font-bold ${t.direction === 'LONG' ? 'text-[#2962ff]' : 'text-[#f23645]'}`}>{t.direction}</td>
    <td className="px-2 py-1 font-mono text-right">{t.entry_price.toFixed(4)}</td>
    <td className="px-2 py-1 font-mono text-right">{t.exit_price.toFixed(4)}</td>
    <td className="px-2 py-1 font-mono text-right">{t.quantity.toFixed(4)}</td>
    <td className="px-2 py-1 font-mono text-right text-[#94a3b8]">{fmtUsd(t.fees)}</td>
    <td className={`px-2 py-1 font-mono text-right font-semibold ${t.net_pnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>{fmtUsd(t.net_pnl)}</td>
    <td className="px-2 py-1 text-[10px] text-[#94a3b8] whitespace-nowrap">{t.closing_reason.replace(/_/g, ' ').toLowerCase()}</td>
    <td className="px-2 py-1 text-right">
      <button type="button" onClick={() => onReview(index)} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1b2232] hover:bg-[#252e42] text-[10px] text-[#cbd5e1]">
        <Play size={10} /> Replay
      </button>
    </td>
  </tr>
);

export const ResultsPanel: React.FC<Props> = ({ result, onReview }) => {
  const m = result.metrics;
  const tiles: { k: string; v: string; tone?: 'pos' | 'neg' | 'neutral' }[] = [
    { k: 'Total net profit', v: fmtUsd(m.net_profit), tone: m.net_profit >= 0 ? 'pos' : 'neg' },
    { k: 'Total return', v: fmtPct(m.total_return_pct), tone: m.total_return_pct >= 0 ? 'pos' : 'neg' },
    { k: 'Win rate', v: `${m.win_rate_pct.toFixed(2)}% (${m.winning_trades}W / ${m.losing_trades}L)` },
    { k: 'Profit factor', v: fmtProfitFactor(m.profit_factor) },
    { k: 'Max drawdown', v: `${fmtUsd(-m.max_drawdown_usd)} (-${m.max_drawdown_pct.toFixed(2)}%)`, tone: 'neg' },
    { k: 'Avg winning trade', v: fmtUsd(m.average_winning_trade), tone: 'pos' },
    { k: 'Avg losing trade', v: fmtUsd(m.average_losing_trade), tone: 'neg' },
    { k: 'Risk-to-reward', v: m.risk_reward_ratio ? `${m.risk_reward_ratio.toFixed(2)} : 1` : 'N/A' },
    { k: 'Total trades', v: String(m.total_trades) },
    { k: 'Avg trade duration', v: fmtDuration(m.average_trade_duration_sec) },
    { k: 'Total fees', v: fmtUsd(m.total_fees) },
    { k: 'Buy & hold (benchmark)', v: fmtPct(m.buy_and_hold_return_pct) },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-[14px] font-semibold text-white">{result.name}</div>
          <div className="text-[10px] text-[#738299]">
            {result.symbol} · {result.timeframe} · {result.bars.tradable.toLocaleString()} tradable bars · {result.bars.warmup} warmup bars · {result.config.direction as string}
          </div>
        </div>
        <div className="text-[10px] text-[#738299]">Fills: next bar open · Signals on closed bars only</div>
      </div>

      {result.warnings.length > 0 && (
        <ul className="rounded border border-[#f5b942]/40 bg-[#f5b942]/10 p-2 space-y-0.5">
          {result.warnings.map((w) => <li key={w} className="text-[11px] text-[#fcd34d]">{w}</li>)}
        </ul>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2">
        {tiles.map((t) => <Tile key={t.k} k={t.k} v={t.v} tone={t.tone} />)}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <div>
          <div className="text-[11px] font-semibold text-[#94a3b8] mb-1">Equity curve</div>
          <EquityChart result={result} />
        </div>
        <div>
          <div className="text-[11px] font-semibold text-[#94a3b8] mb-1">Drawdown</div>
          <DrawdownChart result={result} />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <div className="text-[11px] font-semibold text-[#94a3b8]">Trade history ({result.trades.length})</div>
          {result.rejected_orders.length > 0 && (
            <div className="text-[10px] text-[#f5b942]">{result.rejected_orders.length} order(s) rejected: {result.rejected_orders[0].reason}</div>
          )}
        </div>
        {result.trades.length === 0 ? (
          <div className="text-[11px] text-[#738299] py-6 text-center border border-dashed border-[#242b3a] rounded">No trades were taken with these conditions.</div>
        ) : (
          <div className="overflow-auto max-h-[420px] border border-[#242b3a] rounded">
            <table className="w-full text-[11px] text-left">
              <thead className="sticky top-0 bg-[#131823] text-[#738299] text-[10px]">
                <tr>
                  <th className="px-2 py-1">#</th>
                  <th className="px-2 py-1">Entry time (UTC)</th>
                  <th className="px-2 py-1">Exit time (UTC)</th>
                  <th className="px-2 py-1">Side</th>
                  <th className="px-2 py-1 text-right">Entry</th>
                  <th className="px-2 py-1 text-right">Exit</th>
                  <th className="px-2 py-1 text-right">Qty</th>
                  <th className="px-2 py-1 text-right">Fees</th>
                  <th className="px-2 py-1 text-right">P&amp;L</th>
                  <th className="px-2 py-1">Closed by</th>
                  <th className="px-2 py-1" />
                </tr>
              </thead>
              <tbody>
                {result.trades.map((t, i) => <TradeRow key={t.trade_id} t={t} index={i} onReview={onReview} />)}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
