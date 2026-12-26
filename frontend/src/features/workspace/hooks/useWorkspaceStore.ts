import { useEffect, useReducer, useRef, useState } from 'react';
import { api } from '../../../services/api/client';
import type { Timeframe } from '../../../types/simulator';
import type { WorkspaceState } from '../../../types/workspace';
import { defaultWorkspace, sanitizeWorkspace, workspaceReducer, WorkspaceAction } from '../state/workspaceState';

const AUTOSAVE_MS = 1200;

/**
 * Workspace state with persistence. On load: the last autosaved workspace wins ("restore previous workspace"),
 * then the user's default arrangement, then the built-in single chart. Every change is autosaved to the server
 * under the signed-in user, debounced.
 */
export function useWorkspaceStore(initial: { symbol: string; timeframe: Timeframe }) {
  const [state, dispatch] = useReducer(workspaceReducer, undefined, () => defaultWorkspace(initial.symbol, initial.timeframe));
  const [hydrated, setHydrated] = useState(false);
  const lastSaved = useRef<string>('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const last = await api.getSnapshot('last');
        let ws = sanitizeWorkspace(last.workspace);
        if (!ws) ws = sanitizeWorkspace(await api.getDefaultLayout().then((d) => d?.workspace ?? null));
        if (ws && !cancelled) dispatch({ type: 'replace', state: ws });
      } catch {
        // Backend unreachable: keep the built-in workspace; autosave resumes once the server answers.
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const payload = JSON.stringify(state);
    if (payload === lastSaved.current) return;
    const id = window.setTimeout(() => {
      lastSaved.current = payload;
      api.saveSnapshot('last', state).catch(() => {
        // Keep the workspace in memory; the next change retries.
      });
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(id);
  }, [state, hydrated]);

  return { state: state as WorkspaceState, dispatch: dispatch as (a: WorkspaceAction) => void, hydrated };
}
