import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../../services/api/client';
import type { InstrumentSpec, Timeframe } from '../../../types/simulator';
import type { CompareResponse } from '../../../types/workspace';

const TIMEFRAMES: Timeframe[] = ['5m', '15m', '30m', '1h', '4h', '1W'];
const WINDOWS: { id: string; label: string }[] = [
  { id: '1W', label: '1 week' }, { id: '1M', label: '1 month' }, { id: '3M', label: '3 months' },
  { id: '6M', label: '6 months' }, { id: '1Y', label: '1 year' }, { id: '3Y', label: '3 years' }, { id: 'CUSTOM', label: 'Custom' },
];
const PALETTE = ['#2962ff', '#089981', '#f23645', '#f59e0b', '#a855f7', '#22d3ee'];

const fmtPct = (v: number | null | undefined, digits = 2) => (v === null || v === undefined ? '--' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`);
const fmtNum = (v: number | null | undefined, digits = 2) => (v === null || v === undefined ? '--' : v.toFixed(digits));
const fmtDate = (ts: number | null | undefined) => (ts ? new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ') : '--');

/** Minimal SVG line chart. No animation; each series is one polyline. */
function LineChart({ times, series, colors, height = 170, baseline = 100 }: {
  times: number[];
  series: Record<string, (number | null)[]>;
  colors: Record<string, string>;
  height?: number;
  baseline?: number;
}) {
  const width = 640;
  const pad = 26;
  const names = Object.keys(series);
  const values = names.flatMap((n) => series[n].filter((v): v is number => v !== null));
  if (times.length < 2 || values.length === 0) {
    return <div className="h-[170px] flex items-center justify-center text-[11px] text-[#64748b]">Not enough overlapping bars to plot.</div>;
  }
  const lo = Math.min(...values, baseline);
  const hi = Math.max(...values, baseline);
  const span = Math.max(hi - lo, 1e-9);
  const t0 = times[0];
  const tSpan = Math.max(times[times.length - 1] - t0, 1);
  const x = (t: number) => pad + ((t - t0) / tSpan) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - lo) / span) * (height - pad * 2);
  const yBase = y(baseline);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Comparison chart">
      <line x1={pad} x2={width - pad} y1={yBase} y2={yBase} stroke="#2c3548" strokeDasharray="4 4" />
      <text x={4} y={yBase + 3} fontSize="9" fill="#64748b">{baseline}</text>
      <text x={4} y={pad + 3} fontSize="9" fill="#64748b">{hi.toFixed(1)}</text>
      <text x={4} y={height - pad + 9} fontSize="9" fill="#64748b">{lo.toFixed(1)}</text>
      {names.map((name) => {
        const pts: string[] = [];
        series[name].forEach((v, i) => {
          if (v !== null) pts.push(`${x(times[i]).toFixed(1)},${y(v).toFixed(1)}`);
        });
        return <polyline key={name} points={pts.join(' ')} fill="none" stroke={colors[name]} strokeWidth="1.5" />;
      })}
    </svg>
  );
}

export interface ComparePanelProps {
  instruments: InstrumentSpec[];
  defaultTimeframe: Timeframe;
  onClose: () => void;
}

export const ComparePanel: React.FC<ComparePanelProps> = ({ instruments, defaultTimeframe, onClose }) => {
  const available = instruments.filter((i) => (i.availability?.available ?? true)).map((i) => i.symbol);
  const [selected, setSelected] = useState<string[]>(() => available.slice(0, 2));
  const [timeframe, setTimeframe] = useState<Timeframe>(TIMEFRAMES.includes(defaultTimeframe) ? defaultTimeframe : '1h');
  const [windowId, setWindowId] = useState('3M');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [result, setResult] = useState<CompareResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const colors = useMemo(() => {
    const out: Record<string, string> = {};
    selected.forEach((s, i) => { out[s] = PALETTE[i % PALETTE.length]; });
    return out;
  }, [selected]);

  const toggle = (sym: string) => {
    setSelected((cur) => (cur.includes(sym) ? cur.filter((s) => s !== sym) : cur.length >= 6 ? cur : [...cur, sym]));
  };

  const run = async () => {
    setError(null);
    if (selected.length < 2) {
      setError('Choose at least two instruments.');
      return;
    }
    const body: { symbols: string[]; timeframe: string; window: string; start_ts?: number; end_ts?: number } = {
      symbols: selected, timeframe, window: windowId,
    };
    if (windowId === 'CUSTOM') {
      const from = Math.floor(new Date(`${customFrom}T00:00:00Z`).getTime() / 1000);
      const to = customTo ? Math.floor(new Date(`${customTo}T23:59:59Z`).getTime() / 1000) : undefined;
      if (!Number.isFinite(from)) {
        setError('Enter a start date for the custom period.');
        return;
      }
      body.start_ts = from;
      if (to !== undefined) body.end_ts = to;
    }
    setBusy(true);
    try {
      setResult(await api.compareInstruments(body));
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : 'Comparison failed');
    } finally {
      setBusy(false);
    }
  };

  const correlationPairs = result
    ? result.instruments.flatMap((a, i) => result.instruments.slice(i + 1).map((b) => ({ a: a.symbol, b: b.symbol })))
    : [];

  return (
    <div className="absolute inset-0 z-40 flex items-stretch justify-center bg-black/50 p-2" role="dialog" aria-label="Compare instruments">
      <div className="w-full max-w-[1000px] mx-auto bg-[#0f131c] border border-[#2c3548] rounded-xl shadow-2xl flex flex-col min-h-0 overflow-hidden text-[11px] text-[#e2e8f0]">
        <div className="flex items-center justify-between px-3 h-9 border-b border-[#1e2636] shrink-0">
          <span className="font-semibold">Compare instruments</span>
          <button onClick={onClose} className="p-1 rounded hover:bg-[#1e2636] text-[#94a3b8] hover:text-white" aria-label="Close comparison">
            <X size={14} />
          </button>
        </div>

        <div className="flex flex-col md:flex-row min-h-0 flex-1 overflow-y-auto">
          <div className="md:w-[240px] shrink-0 p-3 space-y-3 border-b md:border-b-0 md:border-r border-[#1e2636]">
            <div>
              <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Instruments (2 to 6)</div>
              <div className="grid grid-cols-2 gap-1 max-h-[150px] overflow-y-auto">
                {available.map((sym) => (
                  <label key={sym} className={`flex items-center gap-1 px-1.5 py-1 rounded cursor-pointer ${selected.includes(sym) ? 'bg-[#1a2130]' : 'hover:bg-[#1a2130]'}`}>
                    <input type="checkbox" checked={selected.includes(sym)} onChange={() => toggle(sym)} className="accent-[#2962ff]" />
                    <span className="font-mono text-[10.5px]">{sym}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <label className="flex-1">
                <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Bar size</div>
                <select value={timeframe} onChange={(e) => setTimeframe(e.target.value as Timeframe)} className="w-full h-6 px-1 rounded bg-[#171d2a] border border-[#242e42] text-[11px] outline-none">
                  {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
                </select>
              </label>
              <label className="flex-1">
                <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Period</div>
                <select value={windowId} onChange={(e) => setWindowId(e.target.value)} className="w-full h-6 px-1 rounded bg-[#171d2a] border border-[#242e42] text-[11px] outline-none">
                  {WINDOWS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                </select>
              </label>
            </div>
            {windowId === 'CUSTOM' && (
              <div className="flex gap-2">
                <label className="flex-1">
                  <div className="text-[10px] text-[#94a3b8] mb-1">From (UTC)</div>
                  <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="w-full h-6 px-1 rounded bg-[#171d2a] border border-[#242e42] text-[11px] outline-none" />
                </label>
                <label className="flex-1">
                  <div className="text-[10px] text-[#94a3b8] mb-1">To (UTC)</div>
                  <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="w-full h-6 px-1 rounded bg-[#171d2a] border border-[#242e42] text-[11px] outline-none" />
                </label>
              </div>
            )}
            <button onClick={() => void run()} disabled={busy} className="w-full h-7 rounded bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold disabled:opacity-40">
              {busy ? 'Comparing' : 'Compare'}
            </button>
            <p className="text-[10px] text-[#64748b] leading-relaxed">
              Uses only bars at or before the replay position, so a comparison never looks ahead. Each instrument is compared on the bars all of them share.
            </p>
            {error && <div className="text-[10.5px] text-[#f23645]">{error}</div>}
          </div>

          <div className="flex-1 min-w-0 p-3 space-y-3">
            {!result && <div className="text-[#64748b] py-10 text-center">Choose instruments and a period, then compare.</div>}
            {result && (
              <>
                {result.status !== 'ok' && (
                  <div className="text-[10.5px] text-[#f59e0b]">
                    {result.status === 'no_overlap' ? 'These instruments share no common bars in this period.' : 'Choose at least two instruments with data in this period.'}
                  </div>
                )}
                <div className="text-[10px] text-[#64748b] font-mono">
                  {fmtDate(result.start_ts)} to {fmtDate(result.end_ts)} UTC · {result.timeframe} · {result.common.bars} shared bars
                  {result.replay_cursor_ts ? ' · replay position' : ' · latest data'}
                </div>

                <div>
                  <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Normalized performance (first shared bar = 100)</div>
                  <div className="rounded bg-[#0c0f14] border border-[#1e2636] p-1">
                    <LineChart times={result.normalized.times} series={result.normalized.series} colors={colors} />
                  </div>
                  <Legend colors={colors} names={Object.keys(result.normalized.series)} />
                </div>

                <div>
                  <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Relative price movement (ratio to {result.relative.base ?? 'first instrument'}, rebased to 100)</div>
                  <div className="rounded bg-[#0c0f14] border border-[#1e2636] p-1">
                    <LineChart times={result.relative.times} series={result.relative.series} colors={Object.fromEntries(Object.keys(result.relative.series).map((n, i) => [n, PALETTE[(i + 1) % PALETTE.length]]))} />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-[10.5px] font-mono">
                    <thead className="text-[#64748b] text-left">
                      <tr>
                        <th className="py-1 pr-2 font-semibold">Instrument</th>
                        <th className="py-1 pr-2 font-semibold text-right">Bars</th>
                        <th className="py-1 pr-2 font-semibold text-right">Return</th>
                        <th className="py-1 pr-2 font-semibold text-right">Ann. vol</th>
                        <th className="py-1 pr-2 font-semibold text-right">Max DD</th>
                        <th className="py-1 pr-2 font-semibold text-right">Best bar</th>
                        <th className="py-1 font-semibold text-right">Worst bar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.instruments.map((r) => (
                        <tr key={r.symbol} className="border-t border-[#1a2130]">
                          <td className="py-1 pr-2"><span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: colors[r.symbol] }} />{r.symbol}</td>
                          <td className="py-1 pr-2 text-right">{r.bars}</td>
                          <td className={`py-1 pr-2 text-right ${(r.return_pct ?? 0) >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>{fmtPct(r.return_pct)}</td>
                          <td className="py-1 pr-2 text-right">{fmtPct(r.annualized_vol_pct, 1)}</td>
                          <td className="py-1 pr-2 text-right">{fmtPct(r.max_drawdown_pct)}</td>
                          <td className="py-1 pr-2 text-right">{fmtPct(r.best_bar_pct, 3)}</td>
                          <td className="py-1 text-right">{fmtPct(r.worst_bar_pct, 3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Correlation of bar returns (shown when enough shared bars exist, minimum {result.correlation.min_overlap})</div>
                  <div className="grid gap-1 text-[10.5px] font-mono">
                    {correlationPairs.map(({ a, b }) => {
                      const v = result.correlation.matrix[a]?.[b] ?? null;
                      const n = result.correlation.overlap[a]?.[b] ?? 0;
                      return (
                        <div key={`${a}-${b}`} className="flex justify-between gap-2 px-2 py-1 rounded bg-[#1a2130]">
                          <span className="truncate">{a} vs {b}</span>
                          <span className="shrink-0 text-[#94a3b8]">{v === null ? `n/a (${n} shared returns)` : fmtNum(v, 3)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {(result.excluded.length > 0 || result.warnings.length > 0) && (
                  <div className="space-y-1 text-[10.5px] text-[#f59e0b]">
                    {result.excluded.map((e) => (
                      <div key={`ex-${e.symbol}`}>Excluded {e.symbol}: {e.reason}</div>
                    ))}
                    {result.warnings.map((w) => (
                      <div key={w}>{w}</div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function Legend({ colors, names }: { colors: Record<string, string>; names: string[] }) {
  return (
    <div className="flex flex-wrap gap-3 mt-1 text-[10.5px] font-mono">
      {names.map((n) => (
        <span key={n} className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5" style={{ background: colors[n] }} />
          {n}
        </span>
      ))}
    </div>
  );
}
