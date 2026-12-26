import React from 'react';
import { BacktestDirection, BacktestMeta, ExitKind, SizingMode } from '../../../types/backtest';
import { ConditionEditor } from './ConditionEditor';
import { StrategyDraft, tsToDate } from '../utils/strategy';

interface Props {
  meta: BacktestMeta;
  draft: StrategyDraft;
  onChange: (patch: Partial<StrategyDraft>) => void;
  errors: string[];
  running: boolean;
  onRun: () => void;
}

const label = 'text-[10px] text-[#738299] flex flex-col gap-0.5';
const input = 'bg-[#0c1018] border border-[#242b3a] rounded px-2 py-1 text-[12px] text-[#e2e8f0] focus:outline-none focus:border-[#2962ff] w-full';
const section = 'text-[10px] uppercase tracking-wider font-bold text-[#5f6b80] mt-2';

export const StrategyForm: React.FC<Props> = ({ meta, draft, onChange, errors, running, onRun }) => {
  const inst = meta.instruments.find((i) => i.symbol === draft.symbol);
  const bounds = inst?.timeframes[draft.timeframe];
  const tfOptions = inst ? meta.timeframes.filter((tf) => inst.timeframes[tf]) : meta.timeframes;
  const needLong = draft.direction !== 'SHORT';
  const needShort = draft.direction !== 'LONG';

  const onInstrument = (symbol: string) => {
    const next = meta.instruments.find((i) => i.symbol === symbol);
    const tf = next?.timeframes[draft.timeframe] ? draft.timeframe : next ? Object.keys(next.timeframes)[0] ?? draft.timeframe : draft.timeframe;
    onChange({ symbol, timeframe: tf, commissionPct: next ? next.commission_pct.toFixed(4) : draft.commissionPct });
  };

  return (
    <div className="space-y-3">
      <div>
        <div className={section}>Market</div>
        <div className="grid grid-cols-2 gap-2 mt-1">
          <label className={`${label} col-span-2`}>Name (optional)
            <input className={input} value={draft.name} maxLength={80} onChange={(e) => onChange({ name: e.target.value })} placeholder="e.g. EMA 9/21 trend" />
          </label>
          <label className={`${label} col-span-2`}>Instrument
            <select className={input} value={draft.symbol} onChange={(e) => onInstrument(e.target.value)}>
              {meta.instruments.map((i) => <option key={i.symbol} value={i.symbol}>{i.symbol} · {i.display_name}</option>)}
            </select>
          </label>
          <label className={`${label} col-span-2`}>Timeframe
            <select className={input} value={draft.timeframe} onChange={(e) => onChange({ timeframe: e.target.value })}>
              {tfOptions.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
            </select>
          </label>
          <label className={label}>From
            <input type="date" className={input} value={draft.startDate} min={bounds ? tsToDate(bounds.start_ts) : undefined} max={bounds ? tsToDate(bounds.end_ts) : undefined} onChange={(e) => onChange({ startDate: e.target.value })} />
          </label>
          <label className={label}>To
            <input type="date" className={input} value={draft.endDate} min={bounds ? tsToDate(bounds.start_ts) : undefined} max={bounds ? tsToDate(bounds.end_ts) : undefined} onChange={(e) => onChange({ endDate: e.target.value })} />
          </label>
        </div>
        {bounds && <div className="text-[10px] text-[#5f6b80] mt-1">Stored {draft.timeframe} history: {tsToDate(bounds.start_ts)} to {tsToDate(bounds.end_ts)}</div>}
      </div>

      <div>
        <div className={section}>Capital and execution</div>
        <div className="grid grid-cols-2 gap-2 mt-1">
          <label className={label}>Starting capital ($)
            <input type="number" className={input} value={draft.initialCapital} onChange={(e) => onChange({ initialCapital: e.target.value })} />
          </label>
          <label className={label}>Leverage (x)
            <input type="number" className={input} min={1} max={meta.max_leverage} value={draft.leverage} onChange={(e) => onChange({ leverage: e.target.value })} />
          </label>
          <label className={label}>Position sizing
            <select className={input} value={draft.sizingMode} onChange={(e) => onChange({ sizingMode: e.target.value as SizingMode })}>
              <option value="PERCENT_EQUITY">% of equity (margin)</option>
              <option value="FIXED_MARGIN">Fixed margin ($)</option>
              <option value="FIXED_NOTIONAL">Fixed notional ($)</option>
            </select>
          </label>
          <label className={label}>Size value
            <input type="number" className={input} value={draft.sizingValue} onChange={(e) => onChange({ sizingValue: e.target.value })} />
          </label>
          <label className={label}>Commission (% per side)
            <input type="number" step="0.0001" className={input} value={draft.commissionPct} onChange={(e) => onChange({ commissionPct: e.target.value })} />
          </label>
          <label className={label}>Slippage (bps)
            <input type="number" className={input} value={draft.slippageBps} onChange={(e) => onChange({ slippageBps: e.target.value })} />
          </label>
        </div>
      </div>

      <div>
        <div className={section}>Entry and exit conditions</div>
        <div className="grid grid-cols-1 gap-2 mt-1">
          <label className={label}>Direction
            <select className={input} value={draft.direction} onChange={(e) => onChange({ direction: e.target.value as BacktestDirection })}>
              {meta.directions.map((d) => <option key={d} value={d}>{d === 'BOTH' ? 'Long and short' : d === 'LONG' ? 'Long only' : 'Short only'}</option>)}
            </select>
          </label>
          {needLong && (
            <ConditionEditor title="Long entry (buy when)" meta={meta} logic={draft.longLogic} onLogic={(l) => onChange({ longLogic: l })}
              conditions={draft.longConditions} onChange={(c) => onChange({ longConditions: c })} />
          )}
          {needShort && (
            <ConditionEditor title="Short entry (sell when)" meta={meta} logic={draft.shortLogic} onLogic={(l) => onChange({ shortLogic: l })}
              conditions={draft.shortConditions} onChange={(c) => onChange({ shortConditions: c })} />
          )}
          <ConditionEditor title="Exit (close when, optional)" meta={meta} logic={draft.exitLogic} onLogic={(l) => onChange({ exitLogic: l })}
            conditions={draft.exitConditions} onChange={(c) => onChange({ exitConditions: c })} />
        </div>
      </div>

      <div>
        <div className={section}>Protection</div>
        <div className="grid grid-cols-2 gap-2 mt-1">
          <ExitInput label="Stop-loss" kind={draft.slKind} value={draft.slValue}
            onKind={(k) => onChange({ slKind: k })} onValue={(v) => onChange({ slValue: v })} />
          <ExitInput label="Take-profit" kind={draft.tpKind} value={draft.tpValue}
            onKind={(k) => onChange({ tpKind: k })} onValue={(v) => onChange({ tpValue: v })} />
        </div>
      </div>

      {errors.length > 0 && (
        <ul className="rounded border border-[#f23645]/40 bg-[#f23645]/10 p-2 space-y-0.5">
          {errors.map((e) => <li key={e} className="text-[11px] text-[#fca5a5]">{e}</li>)}
        </ul>
      )}

      <button
        type="button"
        onClick={onRun}
        disabled={running || errors.length > 0}
        className="w-full py-2 rounded bg-[#2962ff] hover:bg-[#1e53e5] text-white text-[12px] font-semibold disabled:opacity-50"
      >
        {running ? 'Running backtest…' : 'Run backtest'}
      </button>
    </div>
  );
};

const ExitInput: React.FC<{ label: string; kind: ExitKind; value: string; onKind: (k: ExitKind) => void; onValue: (v: string) => void }> = ({ label: text, kind, value, onKind, onValue }) => (
  <div className="flex flex-col gap-0.5 text-[10px] text-[#738299]">
    {text}
    <div className="flex gap-1">
      <select className={`${input} w-[96px] shrink-0`} value={kind} onChange={(e) => onKind(e.target.value as ExitKind)}>
        <option value="none">None</option>
        <option value="percent">Percent</option>
        <option value="points">Points</option>
      </select>
      <input type="number" className={`${input} min-w-0 flex-1`} value={value} disabled={kind === 'none'} onChange={(e) => onValue(e.target.value)} />
    </div>
  </div>
);
