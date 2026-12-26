import type { ChartDrawing, ChartType, Timeframe } from '../../../types/simulator';
import {
  LAYOUT_CAPACITY, LayoutId, WorkspaceIndicator, WorkspacePane, WorkspaceSplits, WorkspaceState, WorkspaceSync,
} from '../../../types/workspace';
import { clampSplit } from '../utils/layoutGeometry';

export const DEFAULT_SYMBOLS = ['XAU/USD', 'EUR/USD', 'USD/JPY', 'XAG/USD'];
const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '45m', '1h', '2h', '4h', '1W'];
const CHART_TYPES: ChartType[] = ['CANDLES', 'HOLLOW', 'OHLC', 'LINE', 'AREA'];
const LAYOUTS: LayoutId[] = ['1', '2H', '2V', '4'];

export function makePane(id: string, symbol: string, timeframe: Timeframe = '15m'): WorkspacePane {
  return { id, symbol, timeframe, chart_type: 'CANDLES', indicators: [], drawings: [], replay_sync: true, cursor_ts: null };
}

export function defaultWorkspace(symbol = 'XAU/USD', timeframe: Timeframe = '15m'): WorkspaceState {
  return {
    layout: '1',
    panes: [makePane('pane-1', symbol, timeframe)],
    splits: { x: 0.5, y: 0.5 },
    sync: { crosshair: true, time_axis: false, scroll: false, replay: true },
    active_pane_id: 'pane-1',
  };
}

function nextPaneId(panes: WorkspacePane[]): string {
  const used = new Set(panes.map((p) => p.id));
  let k = 1;
  while (used.has(`pane-${k}`)) k += 1;
  return `pane-${k}`;
}

/** First default instrument that no pane shows yet, so a new chart opens on something different. */
function pickSymbol(panes: WorkspacePane[]): string {
  const used = new Set(panes.map((p) => p.symbol));
  return DEFAULT_SYMBOLS.find((s) => !used.has(s)) ?? DEFAULT_SYMBOLS[panes.length % DEFAULT_SYMBOLS.length];
}

export type WorkspaceAction =
  | { type: 'replace'; state: WorkspaceState }
  | { type: 'set_layout'; layout: LayoutId }
  | { type: 'update_pane'; paneId: string; patch: Partial<WorkspacePane> }
  | { type: 'add_drawing'; paneId: string; drawing: ChartDrawing }
  | { type: 'update_drawing'; paneId: string; drawing: ChartDrawing }
  | { type: 'delete_drawing'; paneId: string; drawingId: string }
  | { type: 'set_sync'; key: keyof WorkspaceSync; value: boolean; frontierTs: number | null }
  | { type: 'set_splits'; splits: WorkspaceSplits }
  | { type: 'set_active'; paneId: string };

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'replace':
      return action.state;

    case 'set_layout': {
      const cap = LAYOUT_CAPACITY[action.layout];
      const panes = state.panes.slice(0, cap);
      while (panes.length < cap) {
        panes.push(makePane(nextPaneId(panes), pickSymbol(panes)));
      }
      const active = panes.some((p) => p.id === state.active_pane_id) ? state.active_pane_id : panes[0].id;
      return { ...state, layout: action.layout, panes, active_pane_id: active };
    }

    case 'update_pane':
      return { ...state, panes: state.panes.map((p) => (p.id === action.paneId ? { ...p, ...action.patch } : p)) };

    case 'add_drawing':
      return mapPane(state, action.paneId, (p) => ({ ...p, drawings: [...p.drawings, action.drawing] }));

    case 'update_drawing':
      return mapPane(state, action.paneId, (p) => ({
        ...p,
        drawings: p.drawings.map((d) => (d.id === action.drawing.id ? action.drawing : d)),
      }));

    case 'delete_drawing':
      return mapPane(state, action.paneId, (p) => ({ ...p, drawings: p.drawings.filter((d) => d.id !== action.drawingId) }));

    case 'set_sync': {
      const sync = { ...state.sync, [action.key]: action.value };
      let panes = state.panes;
      // Turning replay sync off freezes every chart where it stands, so none keeps moving with the clock.
      if (action.key === 'replay' && !action.value && action.frontierTs !== null) {
        panes = state.panes.map((p) => (p.replay_sync || p.cursor_ts === null ? { ...p, cursor_ts: action.frontierTs } : p));
      }
      return { ...state, sync, panes };
    }

    case 'set_splits':
      return { ...state, splits: { x: clampSplit(action.splits.x), y: clampSplit(action.splits.y) } };

    case 'set_active':
      return state.panes.some((p) => p.id === action.paneId) ? { ...state, active_pane_id: action.paneId } : state;

    default:
      return state;
  }
}

function mapPane(state: WorkspaceState, paneId: string, fn: (p: WorkspacePane) => WorkspacePane): WorkspaceState {
  return { ...state, panes: state.panes.map((p) => (p.id === paneId ? fn(p) : p)) };
}

function sanitizeIndicator(raw: any, index: number): WorkspaceIndicator | null {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string') return null;
  const params: Record<string, number> = {};
  if (raw.params && typeof raw.params === 'object') {
    for (const [k, v] of Object.entries(raw.params)) {
      if (typeof v === 'number' && Number.isFinite(v)) params[k] = v;
    }
  }
  return { id: typeof raw.id === 'string' && raw.id ? raw.id : `IND-${index}-${raw.name}`, name: raw.name, params, visible: raw.visible !== false };
}

/** Validates a workspace read from storage. Anything malformed falls back to safe values instead of breaking the view. */
export function sanitizeWorkspace(raw: unknown): WorkspaceState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as any;
  if (!LAYOUTS.includes(r.layout)) return null;
  const layout: LayoutId = r.layout;
  const cap = LAYOUT_CAPACITY[layout];

  const panes: WorkspacePane[] = [];
  const usedIds = new Set<string>();
  const inputPanes = Array.isArray(r.panes) ? r.panes.slice(0, cap) : [];
  inputPanes.forEach((p: any, i: number) => {
    if (!p || typeof p !== 'object') return;
    let id = typeof p.id === 'string' && p.id ? p.id : `pane-${i + 1}`;
    if (usedIds.has(id)) id = nextPaneId(panes);
    usedIds.add(id);
    panes.push({
      id,
      symbol: typeof p.symbol === 'string' && p.symbol ? p.symbol : DEFAULT_SYMBOLS[i % DEFAULT_SYMBOLS.length],
      timeframe: TIMEFRAMES.includes(p.timeframe) ? p.timeframe : '15m',
      chart_type: CHART_TYPES.includes(p.chart_type) ? p.chart_type : 'CANDLES',
      indicators: Array.isArray(p.indicators) ? p.indicators.map(sanitizeIndicator).filter((x: WorkspaceIndicator | null): x is WorkspaceIndicator => x !== null) : [],
      drawings: Array.isArray(p.drawings) ? p.drawings.filter((d: any) => d && typeof d.id === 'string') : [],
      replay_sync: p.replay_sync !== false,
      cursor_ts: Number.isFinite(p.cursor_ts) ? Number(p.cursor_ts) : null,
    });
  });
  while (panes.length < cap) panes.push(makePane(nextPaneId(panes), pickSymbol(panes)));
  if (panes.length === 0) panes.push(makePane('pane-1', 'XAU/USD'));

  const sync = r.sync && typeof r.sync === 'object' ? r.sync : {};
  const splits = r.splits && typeof r.splits === 'object' ? r.splits : {};
  return {
    layout,
    panes,
    splits: { x: clampSplit(Number(splits.x)), y: clampSplit(Number(splits.y)) },
    sync: {
      crosshair: sync.crosshair !== false,
      time_axis: sync.time_axis === true,
      scroll: sync.scroll === true,
      replay: sync.replay !== false,
    },
    active_pane_id: panes.some((p) => p.id === r.active_pane_id) ? r.active_pane_id : panes[0].id,
  };
}
