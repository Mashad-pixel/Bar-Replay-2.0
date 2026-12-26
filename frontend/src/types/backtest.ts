import { ReplayStatePayload } from './simulator';

export type BacktestDirection = 'LONG' | 'SHORT' | 'BOTH';
export type SizingMode = 'PERCENT_EQUITY' | 'FIXED_MARGIN' | 'FIXED_NOTIONAL';
export type ExitKind = 'none' | 'percent' | 'points';

export interface ConditionParamSpec {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
  int: boolean;
}

export interface ConditionCatalogEntry {
  label: string;
  params: ConditionParamSpec[];
  modes: string[];
  default_mode: string;
  mode_help: string;
}

export interface BacktestInstrument {
  symbol: string;
  display_name: string;
  commission_pct: number;
  price_precision: number;
  timeframes: Record<string, { start_ts: number; end_ts: number }>;
}

export interface BacktestMeta {
  instruments: BacktestInstrument[];
  timeframes: string[];
  directions: BacktestDirection[];
  sizing_modes: SizingMode[];
  max_leverage: number;
  conditions: Record<string, ConditionCatalogEntry>;
}

export interface ConditionSpec {
  type: string;
  mode: string;
  params: Record<string, number>;
}

export interface ConditionGroupSpec {
  logic: 'AND' | 'OR';
  conditions: ConditionSpec[];
}

export interface ExitRuleSpec {
  kind: ExitKind;
  value: number;
}

export interface BacktestRequest {
  symbol: string;
  timeframe: string;
  start_ts: number;
  end_ts: number;
  name?: string;
  initial_capital: number;
  sizing_mode: SizingMode;
  sizing_value: number;
  leverage: number;
  commission_pct: number;
  slippage_bps: number;
  direction: BacktestDirection;
  long_entry?: ConditionGroupSpec;
  short_entry?: ConditionGroupSpec;
  exit?: ConditionGroupSpec;
  stop_loss: ExitRuleSpec;
  take_profit: ExitRuleSpec;
}

export interface BacktestTrade {
  trade_id: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  entry_price: number;
  exit_price: number;
  entry_timestamp: number;
  exit_timestamp: number;
  quantity: number;
  lot_size: number;
  fees: number;
  opening_fees: number;
  closing_fees: number;
  spread_cost: number;
  slippage_cost: number;
  gross_pnl: number;
  net_pnl: number;
  pnl: number;
  return_percentage: number;
  trade_duration: number;
  closing_reason: string;
  initial_stop_loss: number | null;
  final_stop_loss: number | null;
  take_profit: number | null;
  leverage: number;
  margin_used: number;
}

export interface BacktestMetrics {
  net_profit: number;
  total_return_pct: number;
  final_equity: number;
  win_rate_pct: number;
  profit_factor: number;
  max_drawdown_usd: number;
  max_drawdown_pct: number;
  max_drawdown_time: number | null;
  average_winning_trade: number;
  average_losing_trade: number;
  risk_reward_ratio: number;
  expectancy_usd: number;
  total_trades: number;
  winning_trades: number;
  losing_trades: number;
  average_trade_duration_sec: number;
  total_fees: number;
  gross_profit: number;
  gross_loss: number;
  largest_winning_trade: number;
  largest_losing_trade: number;
  max_consecutive_losses: number;
  liquidations: number;
  rejected_orders: number;
  buy_and_hold_return_pct: number;
}

export interface EquityPoint {
  time: number;
  equity: number;
  balance: number;
}

export interface DrawdownPoint {
  time: number;
  drawdown_pct: number;
}

export interface BacktestResult {
  id: string;
  name: string;
  created_at: string;
  symbol: string;
  timeframe: string;
  start_ts: number;
  end_ts: number;
  bars: { total: number; warmup: number; tradable: number; first_ts: number; last_ts: number };
  metrics: BacktestMetrics;
  equity_curve: EquityPoint[];
  drawdown_curve: DrawdownPoint[];
  trades: BacktestTrade[];
  rejected_orders: { time: number; reason: string }[];
  warnings: string[];
  config: Record<string, unknown>;
  session_id: string;
}

export interface BacktestSummary {
  id: string;
  name: string;
  created_at: string;
  symbol: string;
  timeframe: string;
  start_ts: number;
  end_ts: number;
  net_profit: number;
  total_return_pct: number;
  total_trades: number;
  max_drawdown_pct: number;
}

export interface ReviewMarkers {
  direction: 'LONG' | 'SHORT';
  entry_ts: number;
  entry_price: number;
  exit_ts: number;
  exit_price: number;
  stop_loss: number | null;
  take_profit: number | null;
  final_stop_loss: number | null;
  closing_reason: string;
  net_pnl: number;
  fees: number;
  quantity: number;
  return_pct: number;
}

export interface ReviewPayload {
  result_id: string;
  trade_index: number;
  trade: ReviewMarkers;
  timeframe: string;
  state: ReplayStatePayload;
}
