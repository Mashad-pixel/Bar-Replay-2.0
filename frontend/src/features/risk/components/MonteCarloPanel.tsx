import React, { useState } from 'react';
import { api } from '../../../services/api/client';
import { MonteCarloPayload } from '../../../types/simulator';

const HORIZONS = [
  { value: 20, label: '20 bars' },
  { value: 60, label: '60 bars' },
  { value: 240, label: '240 bars' },
];

const fmtUsd = (v: number) =>
  `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

const fmtProb = (p: number) => `${(p * 100).toFixed(1)}%`;

export const MonteCarloPanel: React.FC = () => {
  const [horizon, setHorizon] = useState(60);
  const [method, setMethod] = useState<'bootstrap' | 'normal'>('bootstrap');
  const [result, setResult] = useState<MonteCarloPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(await api.getMonteCarlo({ horizon, paths: 2000, method }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Simulation failed');
    } finally {
      setLoading(false);
    }
  };

  const controls = (
    <div className="flex flex-wrap items-center gap-2 mb-2">
      <div className="text-[11px] font-semibold text-[#94a3b8] mr-auto">Monte Carlo simulation</div>
      <select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className="bg-[#0c1018] border border-[#242b3a] rounded px-1.5 py-0.5 text-[11px] text-[#cbd5e1]">
        {HORIZONS.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
      </select>
      <select value={method} onChange={(e) => setMethod(e.target.value as 'bootstrap' | 'normal')} className="bg-[#0c1018] border border-[#242b3a] rounded px-1.5 py-0.5 text-[11px] text-[#cbd5e1]">
        <option value="bootstrap">Historical bootstrap</option>
        <option value="normal">Normal model</option>
      </select>
      <button onClick={run} disabled={loading} className="px-2 py-0.5 rounded bg-[#2962ff] text-white text-[11px] font-semibold disabled:opacity-50">
        {loading ? 'Running…' : 'Run 2,000 paths'}
      </button>
    </div>
  );

  let body: React.ReactNode;
  if (error) {
    body = <div className="text-[11px] text-[#f23645]">{error}</div>;
  } else if (!result) {
    body = <div className="text-[11px] text-[#738299]">Run a simulation to see the range of possible P&amp;L over the chosen horizon.</div>;
  } else if (result.status !== 'ok') {
    body = <div className="text-[11px] text-[#738299]">{result.status === 'no_replay' ? 'Start a replay first.' : result.status === 'no_positions' ? 'Open a position to simulate it.' : 'Not enough price history for the open symbols yet.'}</div>;
  } else {
    const pct = result.terminal_pnl_percentiles ?? {};
    const beyond = result.probability_of_loss_beyond ?? {};
    const hist = result.histogram;
    const maxCount = hist ? Math.max(...hist.counts, 1) : 1;
    const tiles: [string, string][] = [
      ['P(loss)', fmtProb(result.probability_of_loss ?? 0)],
      ['VaR 95% (sim)', fmtUsd(result.var_95_usd ?? 0)],
      ['Exp. shortfall 95%', fmtUsd(result.expected_shortfall_95_usd ?? 0)],
      ['Median max drawdown', fmtUsd(result.max_drawdown_usd?.median ?? 0)],
      ['5th / 50th / 95th', `${fmtUsd(pct.p5 ?? 0)} / ${fmtUsd(pct.p50 ?? 0)} / ${fmtUsd(pct.p95 ?? 0)}`],
      ['Loss beyond 5% equity', beyond['5%'] !== undefined ? fmtProb(beyond['5%']) : 'N/A'],
    ];
    body = (
      <>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-2">
          {tiles.map(([k, v]) => (
            <div key={k} className="bg-[#0c1018] border border-[#242b3a] rounded p-1.5">
              <div className="text-[10px] text-[#738299]">{k}</div>
              <div className="font-mono font-bold text-white text-[11px] mt-0.5">{v}</div>
            </div>
          ))}
        </div>
        {hist && (
          <svg viewBox="0 0 400 70" className="w-full h-[70px] bg-[#0c1018] border border-[#242b3a] rounded">
            {hist.counts.map((c, i) => {
              const bw = 400 / hist.counts.length;
              const h = (c / maxCount) * 58;
              const edge = hist.edges[i];
              const negative = edge < 0;
              return <rect key={i} x={i * bw + 1} y={64 - h} width={bw - 2} height={h} fill={negative ? '#f23645' : '#089981'} opacity={0.8} />;
            })}
          </svg>
        )}
        <div className="text-[10px] text-[#738299] mt-1">
          Terminal P&amp;L distribution over {result.horizon_bars} bars, {result.paths?.toLocaleString()} paths, {result.method === 'normal' ? 'normal model' : 'historical bootstrap'}, {result.drift}, seed {result.seed}.
        </div>
        {result.warnings?.map((w) => <div key={w} className="text-[10px] text-[#f5b942]">{w}</div>)}
      </>
    );
  }

  return (
    <div>
      {controls}
      {body}
    </div>
  );
};
