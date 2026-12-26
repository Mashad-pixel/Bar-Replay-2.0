import { describe, it, expect } from 'vitest';
import {
  ALERT_CONDITION_SPECS,
  buildAlertCondition,
  buildMonthGrid,
  alertValuesFrom,
  barWidthPct,
  configKey,
  defaultAlertValues,
  describeAlertCondition,
  describeCustomConfig,
  fmtMoney,
  fmtPct,
  fmtUtc,
  newCustomConfig,
  operandOfKind,
  indicatorOperand,
  parseUtcInput,
  pnlTone,
  shiftMonth,
  validateCustomDraft,
} from '../logic';

describe('alert condition forms', () => {
  it('builds a valid price condition', () => {
    const r = buildAlertCondition('PRICE_CROSS_ABOVE', { level: '3500.5' });
    expect(r).toEqual({ ok: true, condition: { type: 'PRICE_CROSS_ABOVE', level: 3500.5 } });
  });

  it('rejects non-numeric, out-of-range and fractional-integer values with a clear message', () => {
    expect(buildAlertCondition('PRICE_REACH', { level: 'abc' })).toEqual({ ok: false, error: 'Level must be a number' });
    expect(buildAlertCondition('PRICE_REACH', { level: '' })).toEqual({ ok: false, error: 'Level must be a number' });
    expect(buildAlertCondition('PCT_MOVE', { percent: '0', direction: 'UP' })).toEqual({ ok: false, error: 'Move (%) must be between 0.01 and 100' });
    expect(buildAlertCondition('RSI_CROSS', { period: '14.5', level: '70', direction: 'ABOVE' })).toEqual({ ok: false, error: 'Period must be a whole number' });
  });

  it('rejects an invalid choice', () => {
    const r = buildAlertCondition('PCT_MOVE', { percent: '2', direction: 'SIDEWAYS' });
    expect(r.ok).toBe(false);
  });

  it('requires fast period shorter than slow for crossovers', () => {
    expect(buildAlertCondition('EMA_CROSS', { fast: '21', slow: '9', direction: 'ABOVE' })).toEqual({
      ok: false,
      error: 'Fast period must be shorter than slow',
    });
  });

  it('every condition type has defaults that pass its own validation', () => {
    for (const type of Object.keys(ALERT_CONDITION_SPECS) as (keyof typeof ALERT_CONDITION_SPECS)[]) {
      const values = defaultAlertValues(type);
      // Price levels default to 0, which is below the minimum, so the form asks for a real level first.
      if (type.startsWith('PRICE_')) values.level = '3000';
      const r = buildAlertCondition(type, values);
      expect(r.ok).toBe(true);
    }
  });

  it('round-trips an existing alert back into form values', () => {
    const built = buildAlertCondition('BOLLINGER_BREAK', { period: '20', std: '2.5', band: 'LOWER' });
    if (!built.ok) throw new Error('setup failed');
    const values = alertValuesFrom(built.condition);
    expect(values).toMatchObject({ period: '20', std: '2.5', band: 'LOWER' });
    expect(buildAlertCondition('BOLLINGER_BREAK', values)).toEqual(built);
  });

  it('describes conditions in plain language', () => {
    expect(describeAlertCondition({ type: 'EMA_CROSS', fast: 9, slow: 21, direction: 'ABOVE' })).toBe('EMA(9) crosses above EMA(21)');
    expect(describeAlertCondition({ type: 'PCT_MOVE', percent: 2, direction: 'DOWN' })).toBe('Moves 2% down from reference');
  });
});

describe('custom indicator builder helpers', () => {
  it('a new configuration is valid once it has a name', () => {
    const cfg = { ...newCustomConfig(), name: 'Trend' };
    expect(validateCustomDraft(cfg)).toEqual([]);
  });

  it('flags a missing name, constant on the left and out-of-range period', () => {
    const cfg = newCustomConfig();
    cfg.conditions[0].lhs = { kind: 'value', value: 5 };
    cfg.conditions[0].rhs = { kind: 'indicator', indicator: 'RSI', params: { period: 500 }, output: 'rsi' };
    const errors = validateCustomDraft(cfg);
    expect(errors).toContain('Name must be 1 to 60 characters');
    expect(errors).toContain('Condition 1: the left side cannot be a constant');
    expect(errors.some((e) => e.includes('RSI period must be between 2 and 100'))).toBe(true);
  });

  it('switching an operand to an indicator resets its parameters to defaults', () => {
    const op = operandOfKind('indicator', { kind: 'value', value: 1 });
    expect(op).toEqual(indicatorOperand('EMA'));
  });

  it('config identity is stable for the same configuration', () => {
    const a = { ...newCustomConfig(), name: 'A' };
    const b = JSON.parse(JSON.stringify(a));
    expect(configKey(a)).toBe(configKey(b));
    expect(configKey({ ...a, name: 'B' })).not.toBe(configKey(a));
  });

  it('describes the rule in words', () => {
    const cfg = { ...newCustomConfig(), name: 'x' };
    expect(describeCustomConfig(cfg)).toBe('EMA(20).ema crosses above EMA(21).ema');
  });
});

describe('trading calendar helpers', () => {
  it('builds a Monday-first grid for February 2026 (starts on a Sunday)', () => {
    const weeks = buildMonthGrid(2026, 2);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    // Sunday 1 Feb 2026 falls in the last Monday-first column, so six leading blanks.
    expect(weeks[0].slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(weeks[0][6]).toBe('2026-02-01');
    const days = weeks.flat().filter((d): d is string => d !== null);
    expect(days.length).toBe(28);
    expect(days[days.length - 1]).toBe('2026-02-28');
  });

  it('builds a 31-day month with no gaps', () => {
    const days = buildMonthGrid(2026, 1).flat().filter((d) => d !== null);
    expect(days.length).toBe(31);
  });

  it('shifts months across year boundaries', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('classifies P&L tone', () => {
    expect(pnlTone(12)).toBe('pos');
    expect(pnlTone(-0.01)).toBe('neg');
    expect(pnlTone(0)).toBe('flat');
    expect(pnlTone(null)).toBe('none');
  });
});

describe('formatting and input parsing', () => {
  it('formats money with explicit sign and dash for missing values', () => {
    expect(fmtMoney(1234.5)).toBe('+1,234.50');
    expect(fmtMoney(-40)).toBe('−40.00');
    expect(fmtMoney(null)).toBe('—');
  });

  it('formats percentages and UTC timestamps', () => {
    expect(fmtPct(0.6)).toBe('+0.60%');
    expect(fmtPct(-1.4)).toBe('-1.40%');
    expect(fmtUtc(1767571200)).toBe('2026-01-05 00:00 UTC');
  });

  it('parses datetime-local input as UTC', () => {
    expect(parseUtcInput('2026-01-05T00:00')).toBe(1767571200);
    expect(parseUtcInput('')).toBeNull();
    expect(parseUtcInput('not a date')).toBeNull();
  });

  it('scales volume bars and never exceeds 100 percent', () => {
    expect(barWidthPct(50, 100)).toBe(50);
    expect(barWidthPct(200, 100)).toBe(100);
    expect(barWidthPct(0, 100)).toBe(0);
    expect(barWidthPct(10, 0)).toBe(0);
  });
});
