import type { AlertEvent } from './phase3';
export type Timeframe = '1m' | '5m' | '15m' | '30m' | '45m' | '1h' | '2h' | '4h' | '1W';
export type UpdateInterval = 'SAME_AS_TF' | '1m' | '5m' | '15m' | '30m' | '45m' | '1h' | '2h' | '4h' | '1D';
export type ChartType = 'CANDLES' | 'HOLLOW' | 'OHLC' | 'LINE' | 'AREA';
export type LayoutMode = '1' | '2' | '4';
export type SyncMode = 'SINGLE' | 'ALL_CHARTS';

export type DrawingTool =
  | 'cursor'
  | 'trendline'
  | 'hline'
  | 'vline'
  | 'ray'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'fib'
  | 'parallel_channel'
  | 'long_pos'
  | 'short_pos'
  | 'sr_zone'
  | 'order_block'
  | 'fvg'
  | 'measure'
  | 'text';

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  is_developing?: boolean;
}

export interface IndicatorConfig {
  id: string;
  name: string;
  params: Record<string, number>;
  visible: boolean;
}

export interface IndicatorOutput {
  name: string;
  params: Record<string, number>;
  visible: boolean;
  pane: 'overlay' | 'oscillator' | 'volume';
  series: Record<string, { time: number; value: number | null }[]>;
}

export interface InstrumentSpec {
  symbol: string;
  display_name: string;
  asset_category: string;
  base_currency: string;
  quote_currency: string;
  price_precision: number;
  min_price_increment: string;
  contract_size: string;
  trading_sessions: string;
  spread_assumption: string;
  commission_rate: string;
  maintenance_margin_rate: string;
  availability?: {
    available: boolean;
    bar_count: number;
    start_ts: number | null;
    end_ts: number | null;
    detected_resolution_sec: number | null;
    available_windows: string[];
    quality?: {
      status: string;
      missing_gaps_count: number;
      warnings: string[];
    } | null;
  };
}

export interface ReplayClock {
  session_id: string;
  symbol: string;
  start_ts: number;
  current_ts: number;
  end_ts: number;
  chart_timeframe: Timeframe;
  replay_update_interval: UpdateInterval;
  playback_speed: number;
  status: 'IDLE' | 'SELECTING_START' | 'READY' | 'PLAYING' | 'PAUSED' | 'COMPLETED' | 'ERROR';
  step_count: number;
}

export interface OpenPosition {
  position_id: string;
  symbol: string;
  direction: 'LONG' | 'SHORT';
  entry_price: number;
  mark_price: number;
  base_units: number;
  lots: number;
  leverage: number;
  margin_used: number;
  margin_mode: 'ISOLATED' | 'CROSS';
  entry_ts: number;
  timeframe: Timeframe;
  stop_loss: number | null;
  take_profit: number | null;
  tp_projected_pnl?: number | null;
  sl_projected_pnl?: number | null;
  risk_reward_ratio?: number | null;
  liquidation_price: number | null;
  liquidation_label?: string;
  unrealized_pnl: number;
}

export interface OrderPreviewPayload {
  symbol: string;
  direction: 'LONG' | 'SHORT';
  order_type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
  sizing_mode: string;
  margin_mode: 'ISOLATED' | 'CROSS';
  mark_price: number;
  fill_price: number;
  margin_usd: number;
  notional_usd: number;
  base_units: number;
  lots: number;
  leverage: number;
  opening_fee: number;
  spread_cost: number;
  slippage_cost: number;
  total_required: number;
  available_margin_before: number;
  available_margin_after: number;
  liquidation_price: number | null;
  liquidation_reachable: boolean;
  merges_existing: boolean;
  existing_position_id: string | null;
  resulting_entry_price: number;
  resulting_base_units: number;
  resulting_lots: number;
  resulting_margin_usd: number;
  resulting_notional_usd: number;
  resulting_leverage: number;
}

export interface PendingOrder {
  order_id: string;
  symbol: string;
  direction: 'LONG' | 'SHORT';
  order_type: 'LIMIT' | 'STOP' | 'STOP_LIMIT';
  trigger_price: number;
  limit_price: number | null;
  sizing_mode: string;
  size_value: number;
  leverage: number;
  margin_mode: 'ISOLATED' | 'CROSS';
  placed_ts: number;
  stop_loss: number | null;
  take_profit: number | null;
}

export interface TradeRecord {
  trade_id: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  order_type: string;
  entry_price: number;
  exit_price: number;
  entry_timestamp: number;
  exit_timestamp: number;
  position_size: number;
  lot_size: number;
  leverage: number;
  margin_used: number;
  gross_pnl: number;
  opening_fees: number;
  closing_fees: number;
  net_pnl: number;
  return_percentage: number;
  trade_duration: number;
  closing_reason: string;
  replay_date: string;
  chart_timeframe: string;
}

export interface AnalyticsPayload {
  account: {
    initial_capital: number;
    current_balance: number;
    current_equity: number;
    realized_pnl: number;
    unrealized_pnl: number;
    net_pnl: number;
    return_percentage: number;
    used_margin: number;
    available_margin: number;
    margin_level_pct: number | null;
    total_trading_fees: number;
  };
  profitability: Record<string, number>;
  quality: Record<string, number>;
  risk: Record<string, number>;
  visual: {
    balance_curve: { index: number; ts: number; balance: number; drawdown_usd: number; drawdown_pct: number }[];
    by_instrument: Record<string, number>;
    by_timeframe: Record<string, number>;
    by_leverage: Record<string, number>;
  };
}

export interface MultiChartPanelState {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  chart_type: ChartType;
  replay_ts: number;
  current_price: number | null;
  candle_count: number;
  warning?: string | null;
  candles: Candle[];
  indicators: IndicatorOutput[];
}

export interface LiveQuotePayload {
  symbol: string;
  price: number | null;
  bid: number | null;
  ask: number | null;
  spread?: number;
  change?: number;
  change_pct?: number;
  high_24h?: number;
  low_24h?: number;
  sparkline?: number[];
  direction?: 'up' | 'down' | 'flat';
  timestamp: number;
  provider: string;
  market_open: boolean;
  stale?: boolean;
}

export interface MarketTickerSnapshot {
  symbol: string;
  display_name: string;
  asset_category: string;
  price_precision: number;
  price: number;
  bid: number;
  ask: number;
  spread: number;
  change: number;
  change_pct: number;
  high_24h: number;
  low_24h: number;
  sparkline: number[];
  direction: 'up' | 'down' | 'flat';
  timestamp: number;
  provider: string;
  market_open: boolean;
}

export interface LiveNewsItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  category: string;
  symbol: string | null;
  published_at: string;
  published_ts?: number;
  is_today?: boolean;
}

export interface ReplayStatePayload {
  alert_events?: AlertEvent[];
  mode?: string;
  is_live?: boolean;
  live_quote?: LiveQuotePayload | null;
  is_delta?: boolean;
  clock?: ReplayClock;
  current_price?: number | null;
  timeframe_warning?: string | null;
  notice?: string | null;
  has_older?: boolean;
  history_first_ts?: number | null;
  candle_count?: number;
  candles: Candle[];
  candles_delta?: Candle[];
  indicators?: IndicatorOutput[];
  indicators_delta?: IndicatorOutput[];
  positions?: OpenPosition[];
  pending_orders?: PendingOrder[];
  trades?: TradeRecord[];
  analytics?: AnalyticsPayload;
  can_step_backward?: boolean;
  sync_mode?: SyncMode;
  multi_chart_panels?: MultiChartPanelState[];
  restored_drawings?: ChartDrawing[];
}

export interface ChartDrawing {
  id: string;
  instrument: string;
  tool_type: Exclude<DrawingTool, 'cursor'>;
  p1: { time: number; price: number };
  p2?: { time: number; price: number };
  p3?: { time: number; price: number };
  tpPrice?: number;
  slPrice?: number;
  color: string;
  lineWidth?: number;
  label?: string;
  locked?: boolean;
  hidden?: boolean;
}

export interface RiskPositionContribution {
  symbol: string;
  direction: 'LONG' | 'SHORT';
  exposure_usd: number;
  share_of_gross_exposure_pct: number;
  standalone_volatility_usd: number;
  risk_contribution_usd: number;
  risk_contribution_pct: number;
}

export interface RiskPortfolioSummary {
  gross_exposure_usd: number;
  net_exposure_usd: number;
  volatility_usd: number;
  var_95_usd: number;
  var_95_pct_equity: number | null;
  diversification_ratio: number | null;
  equity_usd: number | null;
}

export interface RiskAttributionPayload {
  status: 'ok' | 'no_replay' | 'no_positions' | 'missing_history' | 'insufficient_data';
  method: string;
  timeframe: string;
  lookback_bars?: number;
  observations: number;
  portfolio: RiskPortfolioSummary | null;
  positions: RiskPositionContribution[];
  correlation: Record<string, Record<string, number | null>>;
  missing_symbols?: string[];
  warnings: string[];
}

export type RiskAlertSeverity = 'critical' | 'warning' | 'info';

export interface RiskAlert {
  id: string;
  severity: RiskAlertSeverity;
  title: string;
  detail: string;
  value: number;
  limit: number;
  symbols: string[];
}

export interface RiskAlertsPayload {
  status: string;
  alerts: RiskAlert[];
  counts: Record<RiskAlertSeverity, number>;
  limits: Record<string, number>;
  timeframe: string;
}

export interface MonteCarloPayload {
  status: 'ok' | 'no_replay' | 'no_positions' | 'missing_history' | 'insufficient_data';
  timeframe: string;
  paths: number;
  horizon_bars?: number;
  method?: 'bootstrap' | 'normal';
  drift?: string;
  seed?: number | null;
  equity_usd?: number | null;
  terminal_pnl_percentiles?: Record<string, number>;
  mean_terminal_pnl_usd?: number;
  var_95_usd?: number;
  expected_shortfall_95_usd?: number;
  probability_of_loss?: number;
  probability_of_loss_beyond?: Record<string, number>;
  max_drawdown_usd?: { median: number; p95: number };
  histogram?: { counts: number[]; edges: number[] };
  history_observations?: number;
  symbols?: string[];
  missing_symbols?: string[];
  warnings?: string[];
}
