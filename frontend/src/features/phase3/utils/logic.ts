// Pure helpers for the Phase 3 panels. No React and no runtime imports, so they can be unit-tested directly.
// Validation here is a friendly first pass only. The backend validates every request again.
import type {
  AlertCondition,
  ConditionType,
  CustomCondition,
  CustomIndicatorName,
  CustomOperand,
  CustomOp,
  CustomSignalConfig,
  MonitoringState,
} from '../../../types/phase3';

export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '45m', '1h', '2h', '4h', '1W'] as const;

// ---------- Price alert conditions ----------

export type FieldSpec =
  | { key: string; label: string; kind: 'number'; def: number; min: number; max: number; integer?: boolean }
  | { key: string; label: string; kind: 'choice'; def: string; options: string[] };

export const ALERT_CONDITION_SPECS: Record<ConditionType, { label: string; fields: FieldSpec[] }> = {
  PRICE_CROSS_ABOVE: {
    label: 'Price crosses above level',
    fields: [{ key: 'level', label: 'Level', kind: 'number', def: 0, min: 0.000001, max: 1e9 }],
  },
  PRICE_CROSS_BELOW: {
    label: 'Price crosses below level',
    fields: [{ key: 'level', label: 'Level', kind: 'number', def: 0, min: 0.000001, max: 1e9 }],
  },
  PRICE_REACH: {
    label: 'Price reaches level',
    fields: [{ key: 'level', label: 'Level', kind: 'number', def: 0, min: 0.000001, max: 1e9 }],
  },
  PCT_MOVE: {
    label: 'Percentage move from reference',
    fields: [
      { key: 'percent', label: 'Move (%)', kind: 'number', def: 1, min: 0.01, max: 100 },
      { key: 'direction', label: 'Direction', kind: 'choice', def: 'ANY', options: ['UP', 'DOWN', 'ANY'] },
    ],
  },
  RSI_CROSS: {
    label: 'RSI crosses level',
    fields: [
      { key: 'period', label: 'Period', kind: 'number', def: 14, min: 2, max: 100, integer: true },
      { key: 'level', label: 'Level', kind: 'number', def: 70, min: 0, max: 100 },
      { key: 'direction', label: 'Direction', kind: 'choice', def: 'ABOVE', options: ['ABOVE', 'BELOW'] },
    ],
  },
  EMA_CROSS: {
    label: 'EMA crossover',
    fields: [
      { key: 'fast', label: 'Fast EMA', kind: 'number', def: 9, min: 1, max: 500, integer: true },
      { key: 'slow', label: 'Slow EMA', kind: 'number', def: 21, min: 2, max: 500, integer: true },
      { key: 'direction', label: 'Fast crosses', kind: 'choice', def: 'ABOVE', options: ['ABOVE', 'BELOW'] },
    ],
  },
  SMA_CROSS: {
    label: 'SMA crossover',
    fields: [
      { key: 'fast', label: 'Fast SMA', kind: 'number', def: 20, min: 1, max: 500, integer: true },
      { key: 'slow', label: 'Slow SMA', kind: 'number', def: 50, min: 2, max: 500, integer: true },
      { key: 'direction', label: 'Fast crosses', kind: 'choice', def: 'ABOVE', options: ['ABOVE', 'BELOW'] },
    ],
  },
  MACD_CROSS: {
    label: 'MACD crosses signal line',
    fields: [
      { key: 'fast', label: 'Fast', kind: 'number', def: 12, min: 2, max: 100, integer: true },
      { key: 'slow', label: 'Slow', kind: 'number', def: 26, min: 3, max: 200, integer: true },
      { key: 'signal', label: 'Signal', kind: 'number', def: 9, min: 2, max: 100, integer: true },
      { key: 'direction', label: 'MACD crosses', kind: 'choice', def: 'ABOVE', options: ['ABOVE', 'BELOW'] },
    ],
  },
  BOLLINGER_BREAK: {
    label: 'Price closes outside Bollinger band',
    fields: [
      { key: 'period', label: 'Period', kind: 'number', def: 20, min: 2, max: 500, integer: true },
      { key: 'std', label: 'Std dev', kind: 'number', def: 2, min: 0.5, max: 5 },
      { key: 'band', label: 'Band', kind: 'choice', def: 'UPPER', options: ['UPPER', 'LOWER'] },
    ],
  },
};

export function defaultAlertValues(type: ConditionType): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of ALERT_CONDITION_SPECS[type].fields) out[f.key] = String(f.def);
  return out;
}

export type ConditionResult = { ok: true; condition: AlertCondition } | { ok: false; error: string };

export function buildAlertCondition(type: ConditionType, values: Record<string, string>): ConditionResult {
  const condition: Record<string, string | number> = { type };
  for (const field of ALERT_CONDITION_SPECS[type].fields) {
    const raw = (values[field.key] ?? '').trim();
    if (field.kind === 'choice') {
      if (!field.options.includes(raw)) return { ok: false, error: `${field.label} must be one of ${field.options.join(', ')}` };
      condition[field.key] = raw;
      continue;
    }
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) return { ok: false, error: `${field.label} must be a number` };
    if (n < field.min || n > field.max) return { ok: false, error: `${field.label} must be between ${field.min} and ${field.max}` };
    if (field.integer && !Number.isInteger(n)) return { ok: false, error: `${field.label} must be a whole number` };
    condition[field.key] = n;
  }
  if (condition.type === 'EMA_CROSS' || condition.type === 'SMA_CROSS' || condition.type === 'MACD_CROSS') {
    if ((condition.fast as number) >= (condition.slow as number)) return { ok: false, error: 'Fast period must be shorter than slow' };
  }
  return { ok: true, condition: condition as AlertCondition };
}

export function describeAlertCondition(c: AlertCondition): string {
  const n = (k: string) => Number(c[k]);
  switch (c.type) {
    case 'PRICE_CROSS_ABOVE':
      return `Price crosses above ${n('level')}`;
    case 'PRICE_CROSS_BELOW':
      return `Price crosses below ${n('level')}`;
    case 'PRICE_REACH':
      return `Price reaches ${n('level')}`;
    case 'PCT_MOVE':
      return `Moves ${n('percent')}% ${String(c.direction).toLowerCase()} from reference`;
    case 'RSI_CROSS':
      return `RSI(${n('period')}) crosses ${String(c.direction).toLowerCase()} ${n('level')}`;
    case 'EMA_CROSS':
      return `EMA(${n('fast')}) crosses ${String(c.direction).toLowerCase()} EMA(${n('slow')})`;
    case 'SMA_CROSS':
      return `SMA(${n('fast')}) crosses ${String(c.direction).toLowerCase()} SMA(${n('slow')})`;
    case 'MACD_CROSS':
      return `MACD(${n('fast')},${n('slow')},${n('signal')}) crosses ${String(c.direction).toLowerCase()} signal`;
    case 'BOLLINGER_BREAK':
      return `Closes ${String(c.band).toLowerCase()} Bollinger(${n('period')}, ${n('std')})`;
    default:
      return String(c.type);
  }
}

// Reverse of buildAlertCondition: pre-fills the form when editing an existing alert.
export function alertValuesFrom(c: AlertCondition): Record<string, string> {
  const out = defaultAlertValues(c.type);
  for (const field of ALERT_CONDITION_SPECS[c.type].fields) {
    const v = c[field.key];
    if (v !== undefined) out[field.key] = String(v);
  }
  return out;
}

export function monitoringTone(state: MonitoringState): 'ok' | 'warn' | 'muted' | 'bad' {
  switch (state) {
    case 'LIVE':
    case 'REPLAY':
      return 'ok';
    case 'NOT_MONITORED':
    case 'NO_DATA':
      return 'warn';
    case 'EXPIRED':
      return 'bad';
    default:
      return 'muted';
  }
}

// ---------- Custom indicator builder ----------

export const CUSTOM_OUTPUTS: Record<CustomIndicatorName, string[]> = {
  EMA: ['ema'],
  SMA: ['sma'],
  RSI: ['rsi'],
  ATR: ['atr'],
  MACD: ['macd', 'signal', 'histogram'],
  BOLLINGER: ['upper', 'middle', 'lower'],
};

export const CUSTOM_PARAM_SPECS: Record<CustomIndicatorName, { key: string; label: string; def: number; min: number; max: number; integer: boolean }[]> = {
  EMA: [{ key: 'period', label: 'Period', def: 20, min: 1, max: 500, integer: true }],
  SMA: [{ key: 'period', label: 'Period', def: 20, min: 1, max: 500, integer: true }],
  RSI: [{ key: 'period', label: 'Period', def: 14, min: 2, max: 100, integer: true }],
  ATR: [{ key: 'period', label: 'Period', def: 14, min: 1, max: 100, integer: true }],
  MACD: [
    { key: 'fast', label: 'Fast', def: 12, min: 2, max: 100, integer: true },
    { key: 'slow', label: 'Slow', def: 26, min: 3, max: 200, integer: true },
    { key: 'signal', label: 'Signal', def: 9, min: 2, max: 100, integer: true },
  ],
  BOLLINGER: [
    { key: 'period', label: 'Period', def: 20, min: 2, max: 500, integer: true },
    { key: 'std', label: 'Std dev', def: 2, min: 0.5, max: 5, integer: false },
  ],
};

export const CUSTOM_OPS: { value: CustomOp; label: string }[] = [
  { value: 'above', label: 'is above' },
  { value: 'below', label: 'is below' },
  { value: 'crosses_above', label: 'crosses above' },
  { value: 'crosses_below', label: 'crosses below' },
];

export const MAX_CUSTOM_CONDITIONS = 6;
export const MAX_CUSTOM_NAME = 60;

export function defaultIndicatorParams(ind: CustomIndicatorName): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of CUSTOM_PARAM_SPECS[ind]) out[p.key] = p.def;
  return out;
}

export function indicatorOperand(ind: CustomIndicatorName, output?: string): CustomOperand {
  return {
    kind: 'indicator',
    indicator: ind,
    params: defaultIndicatorParams(ind),
    output: output && CUSTOM_OUTPUTS[ind].includes(output) ? output : CUSTOM_OUTPUTS[ind][0],
  };
}

export function operandOfKind(kind: CustomOperand['kind'], current?: CustomOperand): CustomOperand {
  if (kind === 'price') return { kind: 'price' };
  if (kind === 'value') return { kind: 'value', value: current && current.kind === 'value' ? current.value : 0 };
  if (current && current.kind === 'indicator') return indicatorOperand(current.indicator, current.output);
  return indicatorOperand('EMA');
}

export function newCustomCondition(): CustomCondition {
  return {
    lhs: indicatorOperand('EMA'),
    op: 'crosses_above',
    rhs: { kind: 'indicator', indicator: 'EMA', params: { period: 21 }, output: 'ema' },
  };
}

export function newCustomConfig(): CustomSignalConfig {
  return { name: '', logic: 'AND', conditions: [newCustomCondition()] };
}

export function operandLabel(o: CustomOperand): string {
  if (o.kind === 'price') return 'Price';
  if (o.kind === 'value') return String(o.value);
  const params = Object.values(o.params).join(',');
  return `${o.indicator}(${params}).${o.output}`;
}

export function describeCustomConfig(cfg: CustomSignalConfig): string {
  const op = (o: CustomOp) => CUSTOM_OPS.find((x) => x.value === o)?.label ?? o;
  const parts = cfg.conditions.map((c) => `${operandLabel(c.lhs)} ${op(c.op)} ${operandLabel(c.rhs)}`);
  return parts.join(` ${cfg.logic} `);
}

// Stable identity of a signal configuration. Used to match saved entries with chart-applied ones.
export function configKey(cfg: CustomSignalConfig): string {
  return JSON.stringify(cfg);
}

export function validateCustomDraft(cfg: CustomSignalConfig): string[] {
  const errors: string[] = [];
  const name = cfg.name.trim();
  if (name.length < 1 || name.length > MAX_CUSTOM_NAME) errors.push(`Name must be 1 to ${MAX_CUSTOM_NAME} characters`);
  if (cfg.conditions.length < 1 || cfg.conditions.length > MAX_CUSTOM_CONDITIONS) {
    errors.push(`Use between 1 and ${MAX_CUSTOM_CONDITIONS} conditions`);
  }
  cfg.conditions.forEach((c, i) => {
    if (c.lhs.kind === 'value') errors.push(`Condition ${i + 1}: the left side cannot be a constant`);
    for (const side of [c.lhs, c.rhs]) {
      if (side.kind !== 'indicator') continue;
      for (const spec of CUSTOM_PARAM_SPECS[side.indicator]) {
        const v = side.params[spec.key];
        if (!Number.isFinite(v) || v < spec.min || v > spec.max) {
          errors.push(`Condition ${i + 1}: ${side.indicator} ${spec.label.toLowerCase()} must be between ${spec.min} and ${spec.max}`);
        }
      }
    }
  });
  return errors;
}

// ---------- Trading calendar ----------

export function buildMonthGrid(year: number, month: number): (string | null)[][] {
  // Monday-first weeks. Cells outside the month are null.
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const leading = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [];
  for (let i = 0; i < leading; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

export function pnlTone(value: number | null | undefined): 'pos' | 'neg' | 'flat' | 'none' {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'none';
  if (value > 0) return 'pos';
  if (value < 0) return 'neg';
  return 'flat';
}

// ---------- Formatting ----------

export function fmtMoney(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function fmtPct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}%`;
}

export function fmtUnsignedPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function fmtUtc(ts: number): string {
  return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export function fmtPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

// ---------- Volume ----------

export function barWidthPct(volume: number, maxVolume: number): number {
  if (!(maxVolume > 0) || !(volume > 0)) return 0;
  return Math.min(100, (volume / maxVolume) * 100);
}

// Parses a datetime-local value that the user means as UTC. Returns epoch seconds or null.
export function parseUtcInput(value: string): number | null {
  // Strict shape first: the lenient Date parser would otherwise accept arbitrary text.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}:00Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}
