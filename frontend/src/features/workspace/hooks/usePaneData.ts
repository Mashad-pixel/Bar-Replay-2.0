import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../services/api/client';
import type { WorkspacePane } from '../../../types/workspace';
import {
  PaneData, applyPaneResponse, buildPaneRequest, effectiveReplaySync, paneSignature, prependPaneChunk,
} from '../utils/paneData';

const PANE_LIMIT = 5000;
const OLDER_LIMIT = 1000;

/**
 * Keeps every pane's candles in step with the workspace. One batch request covers all panes. Replay movement
 * arrives as deltas (only the changed tail), and history is paged in on demand. Requests never overlap: a change
 * that arrives mid-flight is queued and sent once the current request settles.
 */
export function usePaneData(opts: { panes: WorkspacePane[]; replaySync: boolean; refreshKey: string; enabled: boolean }) {
  const { panes, replaySync, refreshKey, enabled } = opts;
  const [data, setData] = useState<Record<string, PaneData>>({});
  const [error, setError] = useState<string | null>(null);
  const dataRef = useRef<Record<string, PaneData>>({});
  const panesRef = useRef(panes);
  const replayRef = useRef(replaySync);
  panesRef.current = panes;
  replayRef.current = replaySync;
  const inFlight = useRef(false);
  const queued = useRef(false);

  const commit = useCallback((next: Record<string, PaneData>) => {
    dataRef.current = next;
    setData(next);
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        queued.current = false;
        const current = panesRef.current;
        if (current.length === 0) break;
        const sigs: Record<string, string> = {};
        const requests = current.map((p) => {
          const sig = paneSignature(p);
          sigs[p.id] = sig;
          const sync = effectiveReplaySync(p, replayRef.current);
          const prev = dataRef.current[p.id];
          const last = prev && prev.signature === sig && prev.candles.length > 0 ? prev.candles[prev.candles.length - 1].time : null;
          return buildPaneRequest(p, { replaySync: sync, sinceTs: last });
        });
        const res = await api.fetchChartPanes({ panes: requests, limit: PANE_LIMIT });
        const next: Record<string, PaneData> = {};
        for (const pane of current) {
          const pr = res.panes.find((x) => x.id === pane.id);
          if (!pr) {
            if (dataRef.current[pane.id]) next[pane.id] = dataRef.current[pane.id];
            continue;
          }
          const applied = applyPaneResponse(dataRef.current[pane.id], pr, sigs[pane.id]);
          if (applied === null) {
            queued.current = true; // could not merge the delta: retry as a full load
            if (dataRef.current[pane.id]) next[pane.id] = dataRef.current[pane.id];
          } else {
            next[pane.id] = applied;
          }
        }
        setError(null);
        commit(next);
      } while (queued.current);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load chart data');
    } finally {
      inFlight.current = false;
    }
  }, [commit]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    // paneKey below covers instrument, timeframe, indicators, sync and cursor changes; refreshKey covers the clock.
  }, [enabled, refreshKey, replaySync, paneKey(panes), refresh]);

  const loadOlder = useCallback(
    async (paneId: string) => {
      const cur = dataRef.current[paneId];
      const pane = panesRef.current.find((p) => p.id === paneId);
      if (!cur || !pane || !cur.hasOlder || cur.loadingOlder || cur.candles.length === 0) return;
      const first = cur.candles[0].time;
      commit({ ...dataRef.current, [paneId]: { ...cur, loadingOlder: true } });
      try {
        const sync = effectiveReplaySync(pane, replayRef.current);
        const res = await api.fetchChartPanes({
          panes: [buildPaneRequest(pane, { replaySync: sync, beforeTs: first })],
          limit: OLDER_LIMIT,
        });
        const pr = res.panes[0];
        const latest = dataRef.current[paneId];
        if (!latest || latest.candles.length === 0) return;
        if (latest.candles[0].time !== first) {
          commit({ ...dataRef.current, [paneId]: { ...latest, loadingOlder: false } });
          return; // the pane moved while the chunk was loading; the next pan asks again
        }
        commit({ ...dataRef.current, [paneId]: prependPaneChunk(latest, pr) });
      } catch {
        const latest = dataRef.current[paneId];
        if (latest) commit({ ...dataRef.current, [paneId]: { ...latest, loadingOlder: false } });
      }
    },
    [commit],
  );

  return { data, loadOlder, error };
}

/** Changes whenever something that affects the server's answer changes. Used to decide when to refetch. */
export function paneKey(panes: WorkspacePane[]): string {
  return panes
    .map((p) => `${p.id}|${p.symbol}|${p.timeframe}|${paneSignature(p)}|${p.replay_sync}|${p.cursor_ts ?? ''}`)
    .join(';');
}
