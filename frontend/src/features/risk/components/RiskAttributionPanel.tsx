import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api/client';
import { RiskAttributionPayload } from '../../../types/simulator';

interface Props {
  /** Replay clock position. The panel refreshes (debounced) whenever it changes. */
  replayTs?: number;
}

const STATUS_TEXT: Record<Exclude<RiskAttributionPayload['status'], 'ok'>, string> = {
  no_replay: 'Start a replay to measure risk.',
  no_positions: 'Open a position to see where its risk comes from.',
  missing_history: 'Price history is missing for some open symbols.',
  insufficient_data: 'Not enough bars yet. Step the replay forward to build history.',
};

const fmtUsd = (v: number) =>
  `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtPct = (v: number) => `${v.toFixed(1)}%`;

export const RiskAttributionPanel: React.FC<Props> = ({ replayTs }) => {
  const [data, setData] = useState<RiskAttributionPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = ++requestSeq.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.getRiskAttribution(200);
        if (seq === requestSeq.current) {
          setData(res);
          setError(null);
        }
      } catch (e) {
        if (seq === requestSeq.current) setError(e instanceof Error ? e.message : 'Risk request failed');
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [replayTs]);

  const header = (
    <div className="flex items-center justify-between mb-1">
      <div>
        <div className="text-[11px] font-semibold text-[#94a3b8]">Portfolio risk attribution</div>
        {data && (
          <div className="text-[10px] text-[#738299]">
            One-bar risk on {data.timeframe || 'chart'} bars · {data.observations} observations · parametric 95%
          </div>
        )}
      </div>
      {loading && <span className="text-[10px] text-[#738299]">Updating…</span>}
    </div>
  );

  if (error) {
    return (
      <div>
        {header}
        <div className="text-[11px] text-[#f23645] py-2">{error}</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div>
        {header}
        <div className="text-[11px] text-[#738299] py-2">Loading risk…</div>
      </div>
    );
  }

  if (data.status !== 'ok' || !data.portfolio) {
    return (
      <div>
        {header}
        <div className="text-[11px] text-[#738299] py-2">{STATUS_TEXT[data.status as Exclude<RiskAttributionPayload['status'], 'ok'>] ?? 'Risk unavailable.'}</div>
        {data.missing_symbols && data.missing_symbols.length > 0 && (
          <div className="text-[10px] text-[#738299]">Missing: {data.missing_symbols.join(', ')}</div>
        )}
        {data.warnings.map((w) => (
          <div key={w} className="text-[10px] text-[#f5b942] mt-1">{w}</div>
        ))}
      </div>
    );
  }

  const p = data.portfolio;
  const tiles: [string, string][] = [
    ['Gross exposure', fmtUsd(p.gross_exposure_usd)],
    ['1-bar volatility', fmtUsd(p.volatility_usd)],
    ['VaR 95% (1 bar)', `${fmtUsd(p.var_95_usd)}${p.var_95_pct_equity !== null ? ` (${p.var_95_pct_equity.toFixed(3)}% eq.)` : ''}`],
    ['Diversification', p.diversification_ratio !== null ? `${p.diversification_ratio.toFixed(2)}x` : 'N/A'],
  ];
  const maxAbsPct = Math.max(...data.positions.map((r) => Math.abs(r.risk_contribution_pct)), 1);
  const symbols = data.positions.map((r) => r.symbol);

  return (
    <div>
      {header}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
        {tiles.map(([k, v]) => (
          <div key={k} className="bg-[#0c1018] border border-[#242b3a] rounded p-2">
            <div className="text-[10px] text-[#738299]">{k}</div>
            <div className="font-mono font-bold text-white mt-0.5 text-[11px]">{v}</div>
          </div>
        ))}
      </div>

      <div className="bg-[#0c1018] border border-[#242b3a] rounded overflow-hidden">
        <div className="grid grid-cols-[1.1fr_0.6fr_1fr_2fr_1fr] gap-2 px-2 py-1 text-[10px] text-[#738299] border-b border-[#242b3a]">
          <div>Symbol</div>
          <div>Side</div>
          <div className="text-right">Exposure</div>
          <div>Share of risk</div>
          <div className="text-right">Standalone vol</div>
        </div>
        {data.positions.map((r) => {
          const barWidth = (Math.abs(r.risk_contribution_pct) / maxAbsPct) * 100;
          const isHedge = r.risk_contribution_pct < 0;
          return (
            <div key={r.symbol} className="grid grid-cols-[1.1fr_0.6fr_1fr_2fr_1fr] gap-2 px-2 py-1.5 items-center text-[11px] font-mono border-b border-[#1b2232] last:border-b-0">
              <div className="text-white font-semibold">{r.symbol}</div>
              <div className={r.direction === 'LONG' ? 'text-[#089981]' : 'text-[#f23645]'}>{r.direction}</div>
              <div className="text-right text-[#cbd5e1]">{fmtUsd(r.exposure_usd)}</div>
              <div className="flex items-center gap-2 min-w-0">
                <div className="h-2 flex-1 bg-[#1b2232] rounded overflow-hidden">
                  <div className={`h-full ${isHedge ? 'bg-[#089981]' : 'bg-[#2962ff]'}`} style={{ width: `${barWidth}%` }} />
                </div>
                <span className="w-12 text-right text-white">{fmtPct(r.risk_contribution_pct)}</span>
              </div>
              <div className="text-right text-[#cbd5e1]">{fmtUsd(r.standalone_volatility_usd)}</div>
            </div>
          );
        })}
      </div>

      {symbols.length >= 2 && (
        <div className="mt-2 text-[10px] text-[#738299]">
          Correlation of 1-bar returns:{' '}
          {symbols.slice(0, -1).map((a, i) =>
            symbols.slice(i + 1).map((b) => {
              const c = data.correlation[a]?.[b];
              return (
                <span key={`${a}-${b}`} className="font-mono mr-3">
                  {a} / {b}: {c === null || c === undefined ? 'n/a' : c.toFixed(2)}
                </span>
              );
            })
          )}
        </div>
      )}

      {data.warnings.map((w) => (
        <div key={w} className="text-[10px] text-[#f5b942] mt-1">{w}</div>
      ))}
    </div>
  );
};
