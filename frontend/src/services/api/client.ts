import {
  BacktestMeta,
  BacktestRequest,
  BacktestResult,
  BacktestSummary,
  ReviewPayload,
} from '../../types/backtest';
import {
  ChartDrawing,
  ChartType,
  InstrumentSpec,
  LiveNewsItem,
  MarketTickerSnapshot,
  MultiChartPanelState,
  OrderPreviewPayload,
  ReplayStatePayload,
  MonteCarloPayload,
  RiskAlertsPayload,
  RiskAttributionPayload,
  SyncMode,
  Timeframe,
  UpdateInterval,
} from '../../types/simulator';
import type {
  AlertEvent,
  AlertWriteBody,
  CalendarDay,
  CalendarFilters,
  CalendarMonth,
  CustomPreview,
  CustomSignalConfig,
  PriceAlert,
  SavedCustomIndicator,
  VolumeAnalysis,
  VolumeAnalysisRequest,
} from '../../types/phase3';
import type {
  ChartPanesResponse,
  CompareResponse,
  LayoutMeta,
  PaneRequest,
  SavedLayout,
  WorkspaceState,
} from '../../types/workspace';

const API_BASE = import.meta.env.VITE_API_BASE || '';
const TOKEN_KEY = 'replaydesk_auth_token';

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || {});
  const tok = getAuthToken();
  if (tok) headers.set('x-auth-token', tok);
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(body.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

function calendarQuery(f: { instrument?: string; strategy?: string }): string {
  const parts: string[] = [];
  if (f.instrument) parts.push(`instrument=${encodeURIComponent(f.instrument)}`);
  if (f.strategy) parts.push(`strategy=${encodeURIComponent(f.strategy)}`);
  return parts.length ? `&${parts.join('&')}` : '';
}

export function mergeReplayState(prev: ReplayStatePayload, incoming: ReplayStatePayload): ReplayStatePayload {
  if (!incoming.is_delta) {
    return incoming;
  }
  let mergedCandles = prev.candles;
  if (incoming.candles_delta && incoming.candles_delta.length > 0) {
    if (prev.candles.length === 0) {
      mergedCandles = incoming.candles_delta;
    } else {
      const firstDeltaTs = incoming.candles_delta[0].time;
      let cutIdx = prev.candles.length;
      while (cutIdx > 0 && prev.candles[cutIdx - 1].time >= firstDeltaTs) {
        cutIdx--;
      }
      mergedCandles = [...prev.candles.slice(0, cutIdx), ...incoming.candles_delta];
    }
  }

  let mergedIndicators = prev.indicators;
  if (incoming.indicators_delta && incoming.indicators_delta.length > 0 && prev.indicators && prev.indicators.length > 0) {
    mergedIndicators = prev.indicators.map((prevInd, idx) => {
      const dInd = incoming.indicators_delta?.[idx];
      if (!dInd || dInd.name !== prevInd.name) return prevInd;
      const nextSeries: Record<string, { time: number; value: number | null }[]> = {};
      for (const [sKey, prevPts] of Object.entries(prevInd.series)) {
        const dPts = dInd.series[sKey];
        if (!dPts || dPts.length === 0) {
          nextSeries[sKey] = prevPts;
          continue;
        }
        const firstTs = dPts[0].time;
        let cIdx = prevPts.length;
        while (cIdx > 0 && prevPts[cIdx - 1].time >= firstTs) {
          cIdx--;
        }
        nextSeries[sKey] = [...prevPts.slice(0, cIdx), ...dPts];
      }
      return { ...prevInd, visible: dInd.visible, series: nextSeries };
    });
  }

  return {
    ...prev,
    ...incoming,
    is_delta: false,
    candles: mergedCandles,
    candle_count: mergedCandles.length,
    indicators: mergedIndicators,
  };
}

export const api = {
  health: () => req<{ status: string; version: string }>('/api/health'),
  authMe: () => req<{ authenticated: boolean; require_auth: boolean; user: { user_id: string; username: string } | null }>('/api/auth/me'),
  authRegister: async (username: string, password: string) => {
    const res = await req<{ user_id: string; username: string; token: string }>('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    setAuthToken(res.token);
    return res;
  },
  authLogin: async (username: string, password: string) => {
    const res = await req<{ user_id: string; username: string; token: string }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    setAuthToken(res.token);
    return res;
  },
  authLogout: async () => {
    await req('/api/auth/logout', { method: 'POST' });
    setAuthToken(null);
  },
  listInstruments: () => req<InstrumentSpec[]>('/api/instruments'),
  listLiveMarkets: () => req<{ tickers: MarketTickerSnapshot[] }>('/api/markets/live'),
  listLiveNews: (limit = 24, symbol?: string, todayOnly = false, force = false) =>
    req<{ items: LiveNewsItem[] }>(
      `/api/news/live?limit=${limit}${symbol ? `&symbol=${encodeURIComponent(symbol)}` : ''}${todayOnly ? '&today_only=true' : ''}${force ? '&force=true' : ''}`
    ),
  getRiskAttribution: (lookback = 200) => req<RiskAttributionPayload>(`/api/risk/attribution?lookback=${lookback}`),
  getRiskAlerts: (lookback = 200) => req<RiskAlertsPayload>(`/api/risk/alerts?lookback=${lookback}`),
  backtestMeta: () => req<BacktestMeta>('/api/backtests/meta'),
  runBacktest: (body: BacktestRequest) =>
    req<BacktestResult>('/api/backtests/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  listBacktests: () => req<BacktestSummary[]>('/api/backtests'),
  getBacktest: (id: string) => req<BacktestResult>(`/api/backtests/${encodeURIComponent(id)}`),
  deleteBacktest: (id: string) => req<{ status: string }>(`/api/backtests/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  openTradeReview: (resultId: string, tradeIndex: number) =>
    req<ReviewPayload>('/api/backtests/review/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ result_id: resultId, trade_index: tradeIndex }),
    }),
  reviewState: () => req<ReviewPayload>('/api/backtests/review/state'),
  reviewStep: (direction: 'forward' | 'backward') => req<ReviewPayload>(`/api/backtests/review/step?direction=${direction}`, { method: 'POST' }),
  closeReview: () => req<{ closed: boolean }>('/api/backtests/review/close', { method: 'POST' }),
  getMonteCarlo: (opts: { horizon: number; paths: number; method: 'bootstrap' | 'normal'; lookback?: number }) =>
    req<MonteCarloPayload>(
      `/api/risk/monte-carlo?horizon=${opts.horizon}&paths=${opts.paths}&method=${opts.method}&lookback=${opts.lookback ?? 200}`
    ),
  listSupportedIndicators: () => req<{ indicators: string[] }>('/api/indicators/supported'),
  syncReal3Y: (mode: 'fast' | 'full_1m' = 'fast', symbol?: string) => req<any>(`/api/data/sync-real?mode=${mode}${symbol ? `&symbol=${encodeURIComponent(symbol)}` : ''}`, { method: 'POST' }),

  importFile: async (symbol: string, file: File, incremental = false) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<{ status: string; quality_report: any }>(
      `/api/data/import-file?symbol=${encodeURIComponent(symbol)}&incremental=${incremental}`,
      { method: 'POST', body: fd }
    );
  },

  startReplay: (body: {
    symbol: string;
    mode?: 'SELECT_BAR' | 'DATE_TIME' | 'FIRST_DAY' | 'RANDOM_BAR' | 'LATEST';
    start_ts?: number;
    range_window?: string;
    range_start_ts?: number;
    range_end_ts?: number;
    timeframe?: Timeframe;
    update_interval?: UpdateInterval;
    speed?: number;
    reset_account?: boolean;
  }) => req<ReplayStatePayload>('/api/replay/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),

  startLive: (body: { symbol: string; timeframe?: Timeframe; reset_account?: boolean }) =>
    req<ReplayStatePayload>('/api/replay/live/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),

  pollLive: () => req<ReplayStatePayload>('/api/replay/live/poll?delta=true', { method: 'POST' }),

  getState: () => req<ReplayStatePayload>('/api/replay/state'),
  play: () => req<ReplayStatePayload>('/api/replay/play?delta=true', { method: 'POST' }),
  pause: () => req<ReplayStatePayload>('/api/replay/pause?delta=true', { method: 'POST' }),
  stepForward: () => req<ReplayStatePayload>('/api/replay/step-forward?delta=true', { method: 'POST' }),
  stepBackward: () => req<ReplayStatePayload>('/api/replay/step-backward', { method: 'POST' }),
  restart: () => req<ReplayStatePayload>('/api/replay/restart', { method: 'POST' }),

  switchTimeframe: (tf: Timeframe) => req<ReplayStatePayload>(`/api/replay/timeframe?timeframe=${encodeURIComponent(tf)}`, { method: 'POST' }),
  setUpdateInterval: (iv: UpdateInterval) => req<ReplayStatePayload>(`/api/replay/update-interval?interval=${encodeURIComponent(iv)}&delta=true`, { method: 'POST' }),
  setSpeed: (s: number) => req<ReplayStatePayload>(`/api/replay/speed?speed=${s}&delta=true`, { method: 'POST' }),
  setIndicators: (configs: { name: string; params?: Record<string, unknown>; visible?: boolean }[]) =>
    req<ReplayStatePayload>('/api/replay/indicators', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(configs) }),

  configureMultiChart: (sync_mode: SyncMode, charts: { id: string; symbol: string; timeframe: Timeframe; chart_type: ChartType }[]) =>
    req<{ sync_mode: SyncMode; panels: MultiChartPanelState[] }>('/api/replay/multi-chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sync_mode, charts }),
    }),

  createAccount: (initial_capital: number, name: string) =>
    req<ReplayStatePayload>('/api/account/new', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initial_capital, name }) }),

  previewOrder: (
    payload: {
      symbol: string;
      direction: 'LONG' | 'SHORT';
      order_type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
      sizing_mode: 'MARGIN' | 'LOTS' | 'UNITS' | 'NOTIONAL';
      size_value: number;
      leverage: number;
      margin_mode: 'ISOLATED' | 'CROSS';
      trigger_price?: number;
      limit_price?: number;
      stop_loss?: number | null;
      take_profit?: number | null;
      trailing_stop_distance?: number | null;
    },
    signal?: AbortSignal
  ) =>
    req<OrderPreviewPayload>('/api/orders/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    }),

  placeOrder: (payload: {
    symbol: string;
    direction: 'LONG' | 'SHORT';
    order_type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
    sizing_mode: 'MARGIN' | 'LOTS' | 'UNITS' | 'NOTIONAL';
    size_value: number;
    leverage: number;
    margin_mode: 'ISOLATED' | 'CROSS';
    trigger_price?: number;
    limit_price?: number;
    stop_loss?: number | null;
    take_profit?: number | null;
    trailing_stop_distance?: number | null;
  }) => req<{ state: ReplayStatePayload }>('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),

  modifyOrder: (orderId: string, body: { trigger_price?: number; limit_price?: number; stop_loss?: number; take_profit?: number }) =>
    req<ReplayStatePayload>(`/api/orders/${orderId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  cancelOrder: (orderId: string) => req<ReplayStatePayload>(`/api/orders/${orderId}`, { method: 'DELETE' }),

  modifyPosition: (
    posId: string,
    body: { stop_loss?: number; take_profit?: number; clear_stop_loss?: boolean; clear_take_profit?: boolean; trailing_stop_distance?: number; breakeven?: boolean }
  ) => req<ReplayStatePayload>(`/api/positions/${posId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  reversePosition: (posId: string) => req<{ state: ReplayStatePayload }>(`/api/positions/${posId}/reverse`, { method: 'POST' }),
  closePosition: (posId: string, fraction = 1.0) =>
    req<{ state: ReplayStatePayload }>(`/api/positions/${posId}/close`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fraction }) }),

  saveSession: (name: string, drawings?: ChartDrawing[]) =>
    req('/api/sessions/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, drawings }) }),
  listSessions: () => req<{ session_id: string; name: string; symbol: string; current_ts: number; updated_at: string }[]>('/api/sessions'),
  restoreSession: (id: string) => req<ReplayStatePayload>(`/api/sessions/${id}/restore`, { method: 'POST' }),
  deleteSession: (id: string) => req(`/api/sessions/${id}`, { method: 'DELETE' }),

  replayHistory: (before: number, limit = 5000) =>
    req<{ candles: { time: number; open: number; high: number; low: number; close: number; volume: number }[]; indicators: { series: Record<string, { time: number; value: number | null }[]> }[]; has_older: boolean }>(
      `/api/replay/history?before=${before}&limit=${limit}`,
    ),
  listDrawings: (instrument: string) => req<ChartDrawing[]>(`/api/drawings?instrument=${encodeURIComponent(instrument)}`),
  saveDrawing: (d: ChartDrawing) =>
    req('/api/drawings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: d.id, instrument: d.instrument, tool_type: d.tool_type, data: d }) }),
  deleteDrawing: (id: string) => req(`/api/drawings/${id}`, { method: 'DELETE' }),

  exportTradesCsv: async () => {
    const headers = new Headers();
    const tok = getAuthToken();
    if (tok) headers.set('x-auth-token', tok);
    const res = await fetch(`${API_BASE}/api/trades/export-csv`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'replaydesk_trade_journal.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  saveNote: (note: { session_id?: string; instrument: string; strategy_name: string; replay_ts?: number; market_conditions?: string; observations: string; mistakes: string; lessons: string }) =>
    req('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note) }),
  // Multi-chart workspace: batch pane data, saved layouts, autosave snapshots and instrument comparison.
  fetchChartPanes: (body: { panes: PaneRequest[]; limit?: number }) =>
    req<ChartPanesResponse>('/api/charts/panes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  listLayouts: () => req<LayoutMeta[]>('/api/workspaces/layouts'),
  getDefaultLayout: () => req<SavedLayout | null>('/api/workspaces/layouts/default'),
  getLayout: (layoutId: string) => req<SavedLayout>(`/api/workspaces/layouts/${encodeURIComponent(layoutId)}`),
  createLayout: (name: string, workspace: WorkspaceState) =>
    req<SavedLayout>('/api/workspaces/layouts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, workspace }) }),
  updateLayout: (layoutId: string, body: { name?: string; workspace?: WorkspaceState; is_default?: boolean }) =>
    req<SavedLayout>(`/api/workspaces/layouts/${encodeURIComponent(layoutId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  deleteLayout: (layoutId: string) => req<{ status: string }>(`/api/workspaces/layouts/${encodeURIComponent(layoutId)}`, { method: 'DELETE' }),
  getSnapshot: (kind: 'last' | 'previous') => req<{ kind: string; workspace: WorkspaceState | null }>(`/api/workspaces/snapshots/${kind}`),
  saveSnapshot: (kind: 'last' | 'previous', workspace: WorkspaceState) =>
    req<{ status: string }>(`/api/workspaces/snapshots/${kind}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace }) }),
  compareInstruments: (body: { symbols: string[]; timeframe: string; window: string; start_ts?: number; end_ts?: number }) =>
    req<CompareResponse>('/api/compare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  listNotes: (session_id?: string) => req<any[]>(`/api/notes${session_id ? `?session_id=${encodeURIComponent(session_id)}` : ''}`),

  // Price alerts. Evaluation runs inside the replay step and live poll responses (`alert_events`).
  listAlerts: () => req<{ alerts: PriceAlert[]; unread: number }>('/api/alerts'),
  createAlert: (body: AlertWriteBody) => req<PriceAlert>('/api/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  updateAlert: (id: string, body: Partial<AlertWriteBody>) =>
    req<PriceAlert>(`/api/alerts/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  pauseAlert: (id: string) => req<PriceAlert>(`/api/alerts/${encodeURIComponent(id)}/pause`, { method: 'POST' }),
  resumeAlert: (id: string) => req<PriceAlert>(`/api/alerts/${encodeURIComponent(id)}/resume`, { method: 'POST' }),
  deleteAlert: (id: string) => req(`/api/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listAlertEvents: (limit = 100) => req<{ events: AlertEvent[]; unread: number }>(`/api/alerts/events/list?limit=${limit}`),
  markAlertEventsRead: (event_ids?: string[]) =>
    req<{ marked: number }>('/api/alerts/events/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event_ids: event_ids ?? null }) }),

  // Volume analysis over closed bars up to the replay cursor.
  volumeAnalysis: (body: VolumeAnalysisRequest) =>
    req<VolumeAnalysis>('/api/analysis/volume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),

  // Trading calendar: realized P&L from closed trades of the current paper account.
  calendarFilters: () => req<CalendarFilters>('/api/calendar/filters'),
  calendarMonth: (year: number, month: number, f: { instrument?: string; strategy?: string } = {}) =>
    req<CalendarMonth>(`/api/calendar/month?year=${year}&month=${month}${calendarQuery(f)}`),
  calendarDay: (date: string, f: { instrument?: string; strategy?: string } = {}) =>
    req<CalendarDay>(`/api/calendar/day?date=${encodeURIComponent(date)}${calendarQuery(f)}`),

  // Custom indicator builder. Configurations are validated by the server.
  listCustomIndicators: () => req<{ indicators: SavedCustomIndicator[] }>('/api/custom-indicators'),
  saveCustomIndicator: (config: CustomSignalConfig) =>
    req<SavedCustomIndicator>('/api/custom-indicators', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config }) }),
  updateCustomIndicator: (id: string, config: CustomSignalConfig) =>
    req<SavedCustomIndicator>(`/api/custom-indicators/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config }) }),
  deleteCustomIndicator: (id: string) => req(`/api/custom-indicators/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  previewCustomIndicator: (config: CustomSignalConfig) =>
    req<CustomPreview>('/api/custom-indicators/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config }) }),
};
