import type { ChartDrawing, ChartType, IndicatorOutput, Candle, Timeframe } from './simulator';

/** Wire shapes use snake_case so they map one-to-one onto the backend schemas. */

export type LayoutId = '1' | '2H' | '2V' | '4';

export const LAYOUT_CAPACITY: Record<LayoutId, number> = { '1': 1, '2H': 2, '2V': 2, '4': 4 };
export const LAYOUT_LABELS: Record<LayoutId, string> = { '1': 'Single', '2H': 'Two side by side', '2V': 'Two stacked', '4': 'Four charts' };

export interface WorkspaceIndicator {
  id: string;
  name: string;
  params: Record<string, number>;
  visible: boolean;
}

export interface WorkspacePane {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  chart_type: ChartType;
  indicators: WorkspaceIndicator[];
  /** Drawings belong to this pane only. They are never shared with another chart on the same instrument. */
  drawings: ChartDrawing[];
  /** Follows the replay clock (when the workspace-level replay sync is on). */
  replay_sync: boolean;
  /** Replay position used while the pane is not synchronized. Capped at the replay clock by the server. */
  cursor_ts: number | null;
}

export interface WorkspaceSync {
  crosshair: boolean;
  time_axis: boolean;
  scroll: boolean;
  replay: boolean;
}

export interface WorkspaceSplits {
  x: number;
  y: number;
}

export interface WorkspaceState {
  layout: LayoutId;
  panes: WorkspacePane[];
  splits: WorkspaceSplits;
  sync: WorkspaceSync;
  active_pane_id: string | null;
}

export interface LayoutMeta {
  layout_id: string;
  name: string;
  is_default: boolean;
  updated_at: string;
  layout: LayoutId;
  pane_count: number;
}

export interface SavedLayout {
  layout_id: string;
  name: string;
  is_default: boolean;
  updated_at: string;
  workspace: WorkspaceState;
}

export interface PaneRequest {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  indicators: { id: string; name: string; params: Record<string, number>; visible: boolean }[];
  replay_sync: boolean;
  cursor_ts: number | null;
  since_ts?: number | null;
  before_ts?: number | null;
}

export interface PaneResponse {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  status: 'ok' | 'no_data' | 'error';
  message: string | null;
  replay_ts: number | null;
  frontier_ts?: number | null;
  cursor_ts?: number | null;
  is_delta: boolean;
  prepend: boolean;
  candles: Candle[];
  candles_delta?: Candle[];
  indicators: IndicatorOutput[];
  indicators_delta?: IndicatorOutput[];
  has_older: boolean;
  current_price: number | null;
  first_ts: number | null;
  last_ts: number | null;
  available_from_ts: number | null;
  available_to_ts: number | null;
}

export interface ChartPanesResponse {
  mode: 'HISTORICAL_REPLAY' | 'LIVE_MARKET' | 'NO_REPLAY';
  frontier_ts: number | null;
  panes: PaneResponse[];
}

export interface CompareInstrument {
  symbol: string;
  bars: number;
  first_ts: number | null;
  last_ts: number | null;
  first_close: number | null;
  last_close: number | null;
  return_pct: number | null;
  annualized_vol_pct: number | null;
  max_drawdown_pct: number | null;
  best_bar_pct: number | null;
  worst_bar_pct: number | null;
}

export interface CompareResponse {
  status: 'ok' | 'no_overlap' | 'need_two_instruments';
  timeframe: Timeframe;
  window: string;
  start_ts: number;
  end_ts: number;
  replay_cursor_ts: number | null;
  instruments: CompareInstrument[];
  common: { bars: number; first_ts: number | null; last_ts: number | null };
  normalized: { times: number[]; series: Record<string, (number | null)[]> };
  relative: { base: string | null; times: number[]; series: Record<string, (number | null)[]> };
  correlation: {
    matrix: Record<string, Record<string, number | null>>;
    overlap: Record<string, Record<string, number>>;
    min_overlap: number;
  };
  excluded: { symbol: string; reason: string }[];
  warnings: string[];
}
