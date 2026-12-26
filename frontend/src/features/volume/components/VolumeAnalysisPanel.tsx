import { useMemo, useState, type FC } from 'react';
import { api } from '../../../services/api/client';
import type { VolumeAnalysis, VolumeAnalysisRequest } from '../../../types/phase3';
import { barWidthPct, fmtPrice, fmtUnsignedPct, fmtUtc, parseUtcInput } from '../../phase3/utils/logic';

interface Props {
  symbol: string;
  timeframe: string;
}

const ROW_OPTIONS = [12, 24, 48];
const BAR_OPTIONS = [50, 100, 200, 500];

export const VolumeAnalysisPanel: FC<Props> = ({ symbol, timeframe }) => {
  const [mode, setMode] = useState<'VISIBLE' | 'FIXED'>('VISIBLE');
  const [bars, setBars] = useState(100);
  const [rows, setRows] = useState(24);
  const [fromInput, setFromInput] = useState('');
  const [toInput, setToInput] = useState('');
  const [result, setResult] = useState<VolumeAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setError(null);
    const req: VolumeAnalysisRequest = { symbol, timeframe, mode, rows, value_area: 0.7 };
    if (mode === 'VISIBLE') {
      req.bars = bars;
    } else {
      const from = parseUtcInput(fromInput);
      const to = parseUtcInput(toInput);
      if (from === null || to === null) return setError('Enter both range ends as YYYY-MM-DDTHH:MM (UTC)');
      if (from >= to) return setError('The range start must be before its end');
      req.from_ts = from;
      req.to_ts = to;
    }
    setBusy(true);
    try {
      setResult(await api.volumeAnalysis(req));
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Volume analysis failed');
    } finally {
      setBusy(false);
    }
  };

  const bins = useMemo(() => (result?.profile ? [...result.profile.bins].reverse() : []), [result]);
  const maxBin = useMemo(() => (bins.length ? Math.max(...bins.map((b) => b.volume)) : 0), [bins]);
  const isUnavailable = result?.status === 'UNAVAILABLE';

  return (
    <div className="flex flex-col gap-3 text-[12px] text-[#d1d4dc]">
      <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Volume analysis · {symbol} {timeframe}</div>

      <div className="rounded border border-[#5c4a14] bg-[#1a1608] px-3 py-2 text-[#d8b24a]">
        Volume here is tick volume (the number of price updates per bar). It is not exchange-reported traded volume, so use it as a relative activity measure.
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[#7c879b]">Range</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as 'VISIBLE' | 'FIXED')} className="bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1">
            <option value="VISIBLE">Last N bars</option>
            <option value="FIXED">Fixed range (UTC)</option>
          </select>
        </label>
        {mode === 'VISIBLE' ? (
          <label className="flex flex-col gap-1">
            <span className="text-[#7c879b]">Bars</span>
            <select value={bars} onChange={(e) => setBars(Number(e.target.value))} className="bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1">
              {BAR_OPTIONS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
        ) : (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">From</span>
              <input value={fromInput} placeholder="2026-01-05T00:00" onChange={(e) => setFromInput(e.target.value)} className="bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1 w-[170px]" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">To</span>
              <input value={toInput} placeholder="2026-01-06T00:00" onChange={(e) => setToInput(e.target.value)} className="bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1 w-[170px]" />
            </label>
          </>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[#7c879b]">Price levels</span>
          <select value={rows} onChange={(e) => setRows(Number(e.target.value))} className="bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1">
            {ROW_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <button onClick={run} disabled={busy} className="px-3 py-1.5 rounded bg-[#2962ff] text-white disabled:opacity-50">
          {busy ? 'Analysing…' : 'Analyse'}
        </button>
      </div>
      <div className="text-[#5f6b7e]">Uses only closed bars up to the replay cursor. Fixed ranges are cut off at the cursor.</div>

      {error && <div className="rounded border border-[#5c1f25] bg-[#1a0b0d] px-3 py-2 text-[#f23645]">{error}</div>}

      {result && isUnavailable && (
        <div className="rounded border border-[#2a3344] bg-[#0b0e14] px-3 py-3 text-[#f0b90b]">{result.message}</div>
      )}

      {result && result.status === 'OK' && result.profile && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Stat label="Point of control" value={fmtPrice(result.profile.poc)} />
            <Stat label="Value area high" value={fmtPrice(result.profile.vah)} />
            <Stat label="Value area low" value={fmtPrice(result.profile.val)} />
            <Stat label="Value area holds" value={fmtUnsignedPct(result.profile.value_area_volume_pct)} />
            <Stat label="Last bar relative volume" value={result.relative_volume?.last ? `${result.relative_volume.last.toFixed(2)}×` : '—'} />
            <Stat label="Bars with volume" value={`${result.bars_with_volume} / ${result.bars}`} />
            <Stat label="Window" value={result.window ? `${fmtUtc(result.window.from)} → ${fmtUtc(result.window.to)}` : '—'} wide />
          </div>

          <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Volume by price</div>
          <div className="flex flex-col gap-px rounded border border-[#19202e] bg-[#0b0e14] p-2">
            {bins.map((b) => (
              <div key={b.mid} className="flex items-center gap-2 h-4">
                <span className="w-[92px] text-right text-[10px] text-[#5f6b7e] tabular-nums">{fmtPrice(b.mid)}</span>
                <div className="flex-1 h-3 bg-[#111722] rounded-sm overflow-hidden">
                  <div
                    className={`h-full ${b.in_value_area ? 'bg-[#2962ff]/70' : 'bg-[#3a4456]'} ${Math.abs(b.mid - result.profile!.poc) < 1e-9 ? 'ring-1 ring-[#f0b90b]' : ''}`}
                    style={{ width: `${barWidthPct(b.volume, maxBin)}%` }}
                  />
                </div>
                <span className="w-[48px] text-[10px] text-[#7c879b] tabular-nums">{fmtUnsignedPct(b.share_pct, 1)}</span>
              </div>
            ))}
          </div>
          <div className="text-[#5f6b7e]">Blue bins are inside the value area. The gold outline marks the point of control.</div>

          {result.bull_bear && (
            <div className="flex flex-col gap-1">
              <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Bullish vs bearish volume</div>
              {result.bull_bear.bullish_share_pct === null ? (
                <div className="text-[#7c879b]">No directional bars in this range.</div>
              ) : (
                <div className="flex h-3 rounded overflow-hidden">
                  <div className="bg-[#089981]" style={{ width: `${result.bull_bear.bullish_share_pct}%` }} />
                  <div className="bg-[#f23645]" style={{ width: `${100 - result.bull_bear.bullish_share_pct}%` }} />
                </div>
              )}
              <div className="text-[#7c879b]">{result.bull_bear.method}</div>
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Volume spikes (≥ {result.spike_multiplier ?? 2}× recent average)</div>
              {result.spikes.length === 0 && <div className="text-[#7c879b]">No spikes in this range.</div>}
              {result.spikes.slice(0, 8).map((s) => (
                <div key={s.time} className="flex justify-between text-[#8b9bb4]">
                  <span>{fmtUtc(s.time)}</span>
                  <span className={s.direction === 'UP' ? 'text-[#26a69a]' : s.direction === 'DOWN' ? 'text-[#f23645]' : ''}>{s.relative_volume.toFixed(1)}× {s.direction.toLowerCase()}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-1">
              <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Sessions (UTC days)</div>
              {result.sessions.map((s) => (
                <div key={s.date} className="flex justify-between text-[#8b9bb4]">
                  <span>{s.date}</span>
                  <span>{Math.round(s.volume).toLocaleString('en-US')} · {s.bars} bars</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const Stat: FC<{ label: string; value: string; wide?: boolean }> = ({ label, value, wide }) => (
  <div className={`rounded border border-[#19202e] bg-[#0b0e14] px-2 py-1.5 ${wide ? 'col-span-2 md:col-span-4' : ''}`}>
    <div className="text-[10px] uppercase tracking-wider text-[#5f6b7e]">{label}</div>
    <div className="text-white tabular-nums">{value}</div>
  </div>
);
