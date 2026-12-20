import {
  ChartDrawing,
  ChartType,
  InstrumentSpec,
  MultiChartPanelState,
  OrderPreviewPayload,
  ReplayStatePayload,
  SyncMode,
  Timeframe,
  UpdateInterval,
} from '../../types/simulator';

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
  setIndicators: (configs: { name: string; params?: Record<string, number>; visible?: boolean }[]) =>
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
  listNotes: (session_id?: string) => req<any[]>(`/api/notes${session_id ? `?session_id=${encodeURIComponent(session_id)}` : ''}`),
};
