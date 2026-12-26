import {
  BacktestMeta,
  BacktestRequest,
  ConditionCatalogEntry,
  ConditionGroupSpec,
  ConditionSpec,
  ExitKind,
  SizingMode,
  BacktestDirection,
} from '../../../types/backtest';

export interface ConditionDraft {
  id: string;
  type: string;
  mode: string;
  params: Record<string, string>;
}

export interface StrategyDraft {
  name: string;
  symbol: string;
  timeframe: string;
  startDate: string; // YYYY-MM-DD (UTC)
  endDate: string;
  initialCapital: string;
  sizingMode: SizingMode;
  sizingValue: string;
  leverage: string;
  commissionPct: string;
  slippageBps: string;
  direction: BacktestDirection;
  longLogic: 'AND' | 'OR';
  longConditions: ConditionDraft[];
  shortLogic: 'AND' | 'OR';
  shortConditions: ConditionDraft[];
  exitLogic: 'AND' | 'OR';
  exitConditions: ConditionDraft[];
  slKind: ExitKind;
  slValue: string;
  tpKind: ExitKind;
  tpValue: string;
}

let idCounter = 0;
const nextId = () => `c${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export function newCondition(type: string, meta: BacktestMeta): ConditionDraft {
  const cat = meta.conditions[type];
  const params: Record<string, string> = {};
  for (const p of cat.params) params[p.key] = String(p.default);
  return { id: nextId(), type, mode: cat.default_mode, params };
}

export function defaultDraft(meta: BacktestMeta): StrategyDraft {
  const inst = meta.instruments.find((i) => i.symbol === 'XAU/USD') ?? meta.instruments[0];
  const tf = inst && inst.timeframes['1h'] ? '1h' : meta.timeframes[0];
  const bounds = inst?.timeframes[tf];
  const end = bounds ? tsToDate(bounds.end_ts) : tsToDate(Math.floor(Date.now() / 1000));
  const start = bounds ? tsToDate(Math.max(bounds.start_ts, bounds.end_ts - 180 * 86400)) : end;
  return {
    name: '',
    symbol: inst?.symbol ?? '',
    timeframe: tf,
    startDate: start,
    endDate: end,
    initialCapital: '100000',
    sizingMode: 'PERCENT_EQUITY',
    sizingValue: '10',
    leverage: '1',
    commissionPct: inst ? inst.commission_pct.toFixed(4) : '0.02',
    slippageBps: '1',
    direction: 'LONG',
    longLogic: 'AND',
    longConditions: [newCondition('ema_cross', meta)],
    shortLogic: 'AND',
    shortConditions: [],
    exitLogic: 'OR',
    exitConditions: [],
    slKind: 'percent',
    slValue: '2',
    tpKind: 'percent',
    tpValue: '4',
  };
}

export function dateToTs(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
}

export function tsToDate(ts: number): string {
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

/** End-of-day for an inclusive end date. */
export function endDateToTs(date: string): number {
  return dateToTs(date) + 86400 - 1;
}

function num(value: string): number {
  const trimmed = value.trim();
  return trimmed === '' ? NaN : Number(trimmed);
}

function conditionErrors(c: ConditionDraft, cat: ConditionCatalogEntry | undefined, label: string): string[] {
  if (!cat) return [`${label}: unknown condition`];
  const errs: string[] = [];
  for (const p of cat.params) {
    const v = num(c.params[p.key] ?? '');
    if (!Number.isFinite(v)) errs.push(`${label} ${cat.label}: ${p.label} must be a number`);
    else if (v < p.min || v > p.max) errs.push(`${label} ${cat.label}: ${p.label} must be between ${p.min} and ${p.max}`);
    else if (p.int && !Number.isInteger(v)) errs.push(`${label} ${cat.label}: ${p.label} must be a whole number`);
  }
  if (!cat.modes.includes(c.mode)) errs.push(`${label} ${cat.label}: choose a valid mode`);
  if ((c.type === 'ema_cross' || c.type === 'sma_cross' || c.type === 'macd_cross') && cat.params.length >= 2) {
    const fast = num(c.params.fast ?? ''), slow = num(c.params.slow ?? '');
    if (fast === slow) errs.push(`${label} ${cat.label}: fast and slow must differ`);
  }
  return errs;
}

/** Human-readable problems with the draft. Empty array means the draft can be submitted. */
export function validateDraft(d: StrategyDraft, meta: BacktestMeta): string[] {
  const errs: string[] = [];
  const inst = meta.instruments.find((i) => i.symbol === d.symbol);
  if (!inst) errs.push('Choose an instrument');
  const bounds = inst?.timeframes[d.timeframe];
  if (!bounds) errs.push(`${d.symbol || 'This instrument'} has no ${d.timeframe} history stored`);
  const start = dateToTs(d.startDate), end = endDateToTs(d.endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end)) errs.push('Enter valid start and end dates');
  else if (start >= end) errs.push('Start date must be before end date');
  else if (bounds && (start < bounds.start_ts || Math.min(end, bounds.end_ts) > bounds.end_ts)) {
    errs.push(`Date range must sit inside the stored history (${tsToDate(bounds.start_ts)} to ${tsToDate(bounds.end_ts)})`);
  }
  const capital = num(d.initialCapital);
  if (!(capital > 0)) errs.push('Starting capital must be positive');
  const size = num(d.sizingValue);
  if (!(size > 0)) errs.push('Position size must be positive');
  if (d.sizingMode === 'PERCENT_EQUITY' && size > 100) errs.push('Position size cannot exceed 100% of equity');
  const lev = num(d.leverage);
  if (!(lev >= 1 && lev <= meta.max_leverage)) errs.push(`Leverage must be between 1x and ${meta.max_leverage}x`);
  const comm = num(d.commissionPct);
  if (!(comm >= 0 && comm <= 1)) errs.push('Commission must be between 0% and 1% per side');
  const slip = num(d.slippageBps);
  if (!(slip >= 0 && slip <= 100)) errs.push('Slippage must be between 0 and 100 bps');

  const needLong = d.direction === 'LONG' || d.direction === 'BOTH';
  const needShort = d.direction === 'SHORT' || d.direction === 'BOTH';
  if (needLong && d.longConditions.length === 0) errs.push('Add at least one long entry condition');
  if (needShort && d.shortConditions.length === 0) errs.push('Add at least one short entry condition');
  for (const c of d.longConditions) errs.push(...conditionErrors(c, meta.conditions[c.type], 'Long entry:'));
  for (const c of d.shortConditions) errs.push(...conditionErrors(c, meta.conditions[c.type], 'Short entry:'));
  for (const c of d.exitConditions) errs.push(...conditionErrors(c, meta.conditions[c.type], 'Exit:'));

  for (const [label, kind, value] of [['Stop-loss', d.slKind, d.slValue], ['Take-profit', d.tpKind, d.tpValue]] as const) {
    if (kind === 'none') continue;
    const v = num(value);
    if (!Number.isFinite(v) || v <= 0) errs.push(`${label} must be a positive number`);
    if (kind === 'percent' && v >= 100) errs.push(`${label} percent must be below 100`);
  }
  return errs;
}

function toSpec(c: ConditionDraft, cat: ConditionCatalogEntry): ConditionSpec {
  const params: Record<string, number> = {};
  for (const p of cat.params) params[p.key] = Number(c.params[p.key]);
  return { type: c.type, mode: c.mode, params };
}

function toGroup(logic: 'AND' | 'OR', conds: ConditionDraft[], meta: BacktestMeta): ConditionGroupSpec | undefined {
  if (conds.length === 0) return undefined;
  return { logic, conditions: conds.map((c) => toSpec(c, meta.conditions[c.type])) };
}

/** Inclusive end of the date range, clamped to the stored history. */
export function clampedEnd(d: StrategyDraft, meta: BacktestMeta): number {
  const inst = meta.instruments.find((i) => i.symbol === d.symbol);
  const bounds = inst?.timeframes[d.timeframe];
  const end = endDateToTs(d.endDate);
  return bounds ? Math.min(end, bounds.end_ts) : end;
}

/** Builds the API request from a valid draft. Call validateDraft first. */
export function toRequest(d: StrategyDraft, meta: BacktestMeta): BacktestRequest {
  return {
    symbol: d.symbol,
    timeframe: d.timeframe,
    start_ts: dateToTs(d.startDate),
    end_ts: clampedEnd(d, meta),
    name: d.name.trim() || undefined,
    initial_capital: num(d.initialCapital),
    sizing_mode: d.sizingMode,
    sizing_value: num(d.sizingValue),
    leverage: num(d.leverage),
    commission_pct: num(d.commissionPct),
    slippage_bps: num(d.slippageBps),
    direction: d.direction,
    long_entry: toGroup(d.longLogic, d.longConditions, meta),
    short_entry: toGroup(d.shortLogic, d.shortConditions, meta),
    exit: toGroup(d.exitLogic, d.exitConditions, meta),
    stop_loss: { kind: d.slKind, value: d.slKind === 'none' ? 0 : num(d.slValue) },
    take_profit: { kind: d.tpKind, value: d.tpKind === 'none' ? 0 : num(d.tpValue) },
  };
}

export function fmtUsd(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  const sign = v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

export function fmtProfitFactor(v: number): string {
  if (!Number.isFinite(v)) return 'N/A';
  return v >= 999 ? '∞' : v.toFixed(2);
}

export function fmtDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0m';
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** Price decimals for an instrument, from the backend's instrument spec (defaults to 2). */
export function precisionFor(meta: BacktestMeta, symbol: string): number {
  return meta.instruments.find((i) => i.symbol === symbol)?.price_precision ?? 2;
}

export type ReviewPhase = 'before' | 'open' | 'closed';

/** Which part of a reviewed trade is visible at the replay cursor. Nothing is shown before its time. */
export function reviewPhase(entryTs: number, exitTs: number, cursorTs: number): ReviewPhase {
  if (cursorTs < entryTs) return 'before';
  if (cursorTs < exitTs) return 'open';
  return 'closed';
}
