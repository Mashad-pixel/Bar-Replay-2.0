import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlaskConical, Trash2 } from 'lucide-react';
import { api } from '../../../services/api/client';
import { BacktestMeta, BacktestResult, BacktestSummary, ReviewPayload } from '../../../types/backtest';
import { defaultDraft, StrategyDraft, toRequest, validateDraft } from '../utils/strategy';
import { StrategyForm } from './StrategyForm';
import { ResultsPanel } from './ResultsPanel';
import { TradeReview } from './TradeReview';

const PLAY_INTERVAL_MS = 350;

export const BacktestView: React.FC = () => {
  const [meta, setMeta] = useState<BacktestMeta | null>(null);
  const [draft, setDraft] = useState<StrategyDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [saved, setSaved] = useState<BacktestSummary[]>([]);
  const [review, setReview] = useState<ReviewPayload | null>(null);
  const [playing, setPlaying] = useState(false);
  const clockRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const m = await api.backtestMeta();
        if (!alive) return;
        setMeta(m);
        setDraft(defaultDraft(m));
        setSaved(await api.listBacktests());
      } catch (e) {
        if (alive) setLoadError(e instanceof Error ? e.message : 'Could not load backtest settings');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const errors = useMemo(() => (meta && draft ? validateDraft(draft, meta) : []), [meta, draft]);

  const patch = (p: Partial<StrategyDraft>) => setDraft((d) => (d ? { ...d, ...p } : d));

  const runBacktest = async () => {
    if (!meta || !draft) return;
    setRunning(true);
    setRunError(null);
    try {
      const res = await api.runBacktest(toRequest(draft, meta));
      setResult(res);
      setReview(null);
      setPlaying(false);
      setSaved(await api.listBacktests());
    } catch (e) {
      setRunError(e instanceof Error ? e.message : 'Backtest failed');
    } finally {
      setRunning(false);
    }
  };

  const openSaved = async (id: string) => {
    try {
      setResult(await api.getBacktest(id));
      setReview(null);
      setRunError(null);
    } catch (e) {
      setRunError(e instanceof Error ? e.message : 'Could not load backtest');
    }
  };

  const deleteSaved = async (id: string) => {
    await api.deleteBacktest(id);
    if (result?.id === id) {
      setResult(null);
      setReview(null);
    }
    setSaved(await api.listBacktests());
  };

  const openReview = async (index: number) => {
    if (!result) return;
    try {
      const payload = await api.openTradeReview(result.id, index);
      clockRef.current = (payload.state.clock?.current_ts ?? 0);
      setReview(payload);
      setPlaying(false);
    } catch (e) {
      setRunError(e instanceof Error ? e.message : 'Could not open trade replay');
    }
  };

  const step = async (direction: 'forward' | 'backward') => {
    try {
      const payload = await api.reviewStep(direction);
      clockRef.current = (payload.state.clock?.current_ts ?? 0);
      setReview(payload);
      return payload;
    } catch (e) {
      setPlaying(false);
      setRunError(e instanceof Error ? e.message : 'Replay step failed');
      return null;
    }
  };

  const closeReview = async () => {
    setPlaying(false);
    setReview(null);
    await api.closeReview().catch(() => undefined);
  };

  // Playback: step forward until the replay reaches its end (the clock stops moving).
  useEffect(() => {
    if (!playing || !review) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      const before = clockRef.current;
      const payload = await step('forward');
      if (cancelled) return;
      if (!payload || (payload.state.clock?.current_ts ?? 0) === before) setPlaying(false);
    }, PLAY_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // step is stable enough for this timer; we only need to restart when play state or trade changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, review?.result_id, review?.trade_index]);

  if (loadError) {
    return <div className="p-6 text-[12px] text-[#f23645]">{loadError}</div>;
  }
  if (!meta || !draft) {
    return <div className="p-6 text-[12px] text-[#738299]">Loading backtest workspace…</div>;
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#0b0f17] text-[#d1d4dc]">
      <aside className="lg:w-[380px] lg:min-w-[380px] lg:border-r border-b lg:border-b-0 border-[#242b3a] overflow-y-auto p-3">
        <div className="flex items-center gap-2 mb-3">
          <FlaskConical size={16} className="text-[#5b8cff]" />
          <div className="text-[14px] font-semibold text-white">Strategy backtester</div>
        </div>
        <StrategyForm meta={meta} draft={draft} onChange={patch} errors={errors} running={running} onRun={runBacktest} />
        {runError && <div className="mt-2 text-[11px] text-[#f23645]">{runError}</div>}

        <div className="mt-5">
          <div className="text-[10px] uppercase tracking-wider font-bold text-[#5f6b80] mb-1">Saved backtests</div>
          {saved.length === 0 ? (
            <div className="text-[11px] text-[#738299]">Runs appear here. The latest 20 are kept for this session.</div>
          ) : (
            <ul className="space-y-1">
              {saved.map((s) => (
                <li key={s.id} className={`flex items-center gap-1 rounded border px-2 py-1 ${result?.id === s.id ? 'border-[#2962ff] bg-[#131823]' : 'border-[#242b3a]'}`}>
                  <button type="button" onClick={() => openSaved(s.id)} className="flex-1 min-w-0 text-left">
                    <div className="text-[11px] text-white truncate">{s.name}</div>
                    <div className="text-[10px] text-[#738299] font-mono">
                      {s.total_trades} trades · {s.total_return_pct >= 0 ? '+' : ''}{s.total_return_pct.toFixed(2)}% · DD {s.max_drawdown_pct.toFixed(2)}%
                    </div>
                  </button>
                  <button type="button" onClick={() => deleteSaved(s.id)} className="p-1 text-[#7c879b] hover:text-[#f23645]" aria-label="Delete backtest">
                    <Trash2 size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto p-3">
        {review ? (
          <TradeReview
            meta={meta}
            review={review}
            symbol={result?.symbol ?? draft.symbol}
            playing={playing}
            onStep={(d) => step(d)}
            onTogglePlay={() => setPlaying((p) => !p)}
            onBack={closeReview}
            onClose={closeReview}
          />
        ) : result ? (
          <ResultsPanel result={result} onReview={openReview} />
        ) : (
          <div className="h-full flex items-center justify-center">
            <div className="max-w-md text-center space-y-2">
              <div className="text-[14px] font-semibold text-white">No backtest yet</div>
              <div className="text-[12px] text-[#738299]">
                Pick an instrument and date range, define entry and exit conditions, then run the backtest. Every trade can be replayed bar by bar.
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
