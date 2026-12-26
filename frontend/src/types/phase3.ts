// Phase 3 payload types. Mirrors the JSON returned by /api/alerts, /api/analysis, /api/calendar and /api/custom-indicators.

export type ConditionType =
  | 'PRICE_CROSS_ABOVE'
  | 'PRICE_CROSS_BELOW'
  | 'PRICE_REACH'
  | 'PCT_MOVE'
  | 'RSI_CROSS'
  | 'EMA_CROSS'
  | 'SMA_CROSS'
  | 'MACD_CROSS'
  | 'BOLLINGER_BREAK';

export type AlertCondition = { type: ConditionType } & Record<string, string | number>;

export type AlertStatus = 'ACTIVE' | 'PAUSED' | 'TRIGGERED' | 'EXPIRED';

export type MonitoringState =
  | 'LIVE'
  | 'REPLAY'
  | 'NOT_MONITORED'
  | 'NO_DATA'
  | 'PAUSED'
  | 'EXPIRED'
  | 'TRIGGERED';

export interface AlertMonitoring {
  state: MonitoringState;
  label: string;
  detail: string;
}

export interface PriceAlert {
  id: string;
  name: string;
  symbol: string;
  timeframe: string;
  condition: AlertCondition;
  status: AlertStatus;
  expires_at: number | null;
  cooldown_sec: number;
  repeat_alert: boolean;
  reference_price: number | null;
  last_fired_at: number | null;
  fired_count: number;
  created_at: number;
  updated_at: number;
  monitoring: AlertMonitoring;
}

export interface AlertEvent {
  event_id: string;
  alert_id: string;
  alert_name: string;
  symbol: string;
  timeframe: string;
  condition_type: ConditionType;
  bar_time: number;
  price: number;
  description: string;
  mode: 'LIVE' | 'REPLAY';
  created_at: number;
  read: boolean;
}

export interface AlertWriteBody {
  name: string;
  symbol: string;
  timeframe: string;
  condition: AlertCondition;
  cooldown_sec?: number;
  repeat_alert?: boolean;
  expires_in_hours?: number | null;
  clear_expiry?: boolean;
}

export type CustomIndicatorName = 'EMA' | 'SMA' | 'RSI' | 'MACD' | 'BOLLINGER' | 'ATR';

export type CustomOperand =
  | { kind: 'price' }
  | { kind: 'value'; value: number }
  | { kind: 'indicator'; indicator: CustomIndicatorName; params: Record<string, number>; output: string };

export type CustomOp = 'above' | 'below' | 'crosses_above' | 'crosses_below';

export interface CustomCondition {
  lhs: CustomOperand;
  op: CustomOp;
  rhs: CustomOperand;
}

export interface CustomSignalConfig {
  name: string;
  logic: 'AND' | 'OR';
  conditions: CustomCondition[];
}

export interface SavedCustomIndicator {
  id: string;
  name: string;
  config: CustomSignalConfig;
  created_at: number;
  updated_at: number;
}

export interface CustomPreview {
  symbol: string;
  timeframe: string;
  config: CustomSignalConfig;
  bars: number;
  warmup_bars: number;
  signal_count: number;
  last_signal_time: number | null;
  current_state: 'HOLDS' | 'NOT_HOLDING' | null;
}

export interface VolumeBin {
  low: number;
  high: number;
  mid: number;
  volume: number;
  share_pct: number;
  in_value_area: boolean;
}

export interface VolumeProfile {
  rows: number;
  value_area_target: number;
  total_volume: number;
  poc: number;
  poc_volume: number;
  vah: number;
  val: number;
  value_area_volume_pct: number;
  bins: VolumeBin[];
}

export interface VolumeSpike {
  time: number;
  volume: number;
  relative_volume: number;
  direction: 'UP' | 'DOWN' | 'FLAT';
}

export interface VolumeAnalysis {
  status: 'OK' | 'UNAVAILABLE';
  message: string | null;
  volume_type: string;
  volume_label: string;
  bars: number;
  bars_with_volume: number;
  window?: { from: number; to: number };
  profile: VolumeProfile | null;
  relative_volume: { last: number | null; last_volume: number | null; average_prior: number | null; window: number } | null;
  spikes: VolumeSpike[];
  spike_multiplier?: number;
  sessions: { date: string; volume: number; bars: number }[];
  bull_bear: { method: string; bullish_volume: number; bearish_volume: number; bullish_share_pct: number | null } | null;
  symbol: string;
  timeframe: string;
  mode: 'VISIBLE' | 'FIXED';
  replay_ts: number;
  data_mode: 'LIVE' | 'REPLAY';
}

export interface VolumeAnalysisRequest {
  symbol: string;
  timeframe: string;
  mode: 'VISIBLE' | 'FIXED';
  bars?: number;
  from_ts?: number;
  to_ts?: number;
  rows?: number;
  value_area?: number;
}

export interface CalendarDayStats {
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  win_rate_pct: number | null;
  net_pnl: number;
  gross_profit: number;
  gross_loss: number;
  start_equity: number;
  return_pct: number | null;
  drawdown_amount: number;
  drawdown_pct: number | null;
}

export interface CalendarTrade {
  trade_id: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  order_type: string;
  entry_price: number;
  exit_price: number;
  entry_timestamp: number;
  exit_timestamp: number;
  net_pnl: number;
  return_percentage: number;
  closing_reason: string;
  strategy: string;
  day: string;
}

export interface CalendarMonth {
  timezone: 'UTC';
  year: number;
  month: number;
  days_in_month: number;
  days: Record<string, CalendarDayStats>;
  summary: {
    trades: number;
    wins: number;
    losses: number;
    breakeven: number;
    win_rate_pct: number | null;
    net_pnl: number;
    gross_profit: number;
    gross_loss: number;
    return_pct: number | null;
    start_equity: number;
    trading_days: number;
    days_in_month: number;
    best_day: { date: string; net_pnl: number } | null;
    worst_day: { date: string; net_pnl: number } | null;
    max_daily_drawdown_pct: number | null;
  };
}

export interface CalendarDay {
  timezone: 'UTC';
  date: string;
  stats: CalendarDayStats;
  trades: CalendarTrade[];
}

export interface CalendarFilters {
  instruments: string[];
  strategies: string[];
}
