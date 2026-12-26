import { mergeReplayState } from '../../../services/api/client';
import type { Candle, IndicatorOutput, ReplayStatePayload } from '../../../types/simulator';
import type { PaneRequest, PaneResponse, WorkspacePane } from '../../../types/workspace';

export interface PaneData {
  /** Identifies the instrument, timeframe and indicator set the candles belong to. A mismatch forces a full reload. */
  signature: string;
  candles: Candle[];
  indicators: IndicatorOutput[];
  hasOlder: boolean;
  loadingOlder: boolean;
  status: 'ok' | 'no_data' | 'error';
  message: string | null;
  currentPrice: number | null;
  replayTs: number | null;
}

export function paneSignature(p: Pick<WorkspacePane, 'symbol' | 'timeframe' | 'indicators'>): string {
  return JSON.stringify({
    s: p.symbol,
    t: p.timeframe,
    i: p.indicators.map((ind) => [ind.name, ind.params]),
  });
}

/** A pane follows the replay clock only when both the workspace switch and the pane's own switch are on. */
export function effectiveReplaySync(p: Pick<WorkspacePane, 'replay_sync'>, workspaceReplaySync: boolean): boolean {
  return workspaceReplaySync && p.replay_sync;
}

export function buildPaneRequest(
  p: WorkspacePane,
  opts: { replaySync: boolean; sinceTs?: number | null; beforeTs?: number | null },
): PaneRequest {
  return {
    id: p.id,
    symbol: p.symbol,
    timeframe: p.timeframe,
    indicators: p.indicators.map((i) => ({ id: i.id, name: i.name, params: i.params, visible: i.visible })),
    replay_sync: opts.replaySync,
    cursor_ts: opts.replaySync ? null : p.cursor_ts,
    since_ts: opts.sinceTs ?? null,
    before_ts: opts.beforeTs ?? null,
  };
}

/**
 * Folds one server response into a pane. Returns null when a delta cannot be applied because the pane changed
 * while the request was in flight; the caller then requests a full reload.
 */
export function applyPaneResponse(prev: PaneData | undefined, res: PaneResponse, signature: string): PaneData | null {
  const base = {
    signature,
    loadingOlder: false,
    status: res.status,
    message: res.message,
    currentPrice: res.current_price,
    replayTs: res.replay_ts,
  };
  if (res.status !== 'ok') {
    return { ...base, candles: [], indicators: [], hasOlder: false };
  }
  if (res.is_delta) {
    if (!prev || prev.signature !== signature) return null;
    const merged = mergeReplayState(
      { candles: prev.candles, indicators: prev.indicators, is_delta: false } as ReplayStatePayload,
      {
        candles: [],
        is_delta: true,
        candles_delta: res.candles_delta ?? [],
        indicators_delta: res.indicators_delta ?? [],
      } as ReplayStatePayload,
    );
    return { ...base, candles: merged.candles, indicators: merged.indicators ?? [], hasOlder: prev.hasOlder };
  }
  return { ...base, candles: res.candles, indicators: res.indicators, hasOlder: res.has_older };
}

/** Joins an older chunk onto the left of a pane. Indicator series are extended the same way. */
export function prependPaneChunk(prev: PaneData, res: PaneResponse): PaneData {
  if (res.status !== 'ok' || res.candles.length === 0) {
    return { ...prev, hasOlder: false, loadingOlder: false };
  }
  const indicators = prev.indicators.map((ind, i) => {
    const add = res.indicators[i]?.series ?? {};
    const series: Record<string, { time: number; value: number | null }[]> = {};
    for (const key of Object.keys(ind.series ?? {})) {
      series[key] = [...(add[key] ?? []), ...(ind.series[key] ?? [])];
    }
    return { ...ind, series };
  });
  return {
    ...prev,
    candles: [...res.candles, ...prev.candles],
    indicators,
    hasOlder: res.has_older,
    loadingOlder: false,
  };
}
