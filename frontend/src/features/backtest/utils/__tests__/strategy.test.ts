import { describe, expect, it } from 'vitest';
import { BacktestMeta } from '../../../../types/backtest';
import {
  precisionFor,
  defaultDraft,
  dateToTs,
  endDateToTs,
  fmtDuration,
  fmtProfitFactor,
  fmtPct,
  fmtUsd,
  newCondition,
  reviewPhase,
  toRequest,
  tsToDate,
  validateDraft,
} from '../strategy';

const META: BacktestMeta = {
  instruments: [
    {
      symbol: 'XAU/USD',
      display_name: 'Gold',
      commission_pct: 0.02,
      price_precision: 2,
      timeframes: {
        '1h': { start_ts: dateToTs('2023-11-01'), end_ts: dateToTs('2026-12-01') },
        '15m': { start_ts: dateToTs('2023-11-01'), end_ts: dateToTs('2026-12-01') },
      },
    },
    { symbol: 'EUR/USD', display_name: 'Euro', commission_pct: 0.01, price_precision: 5, timeframes: { '1h': { start_ts: dateToTs('2024-01-01'), end_ts: dateToTs('2026-06-01') } } },
  ],
  timeframes: ['1m', '15m', '1h'],
  directions: ['LONG', 'SHORT', 'BOTH'],
  sizing_modes: ['PERCENT_EQUITY', 'FIXED_MARGIN', 'FIXED_NOTIONAL'],
  max_leverage: 100,
  conditions: {
    ema_cross: {
      label: 'EMA crossover',
      params: [
        { key: 'fast', label: 'Fast EMA', default: 9, min: 1, max: 500, int: true },
        { key: 'slow', label: 'Slow EMA', default: 21, min: 2, max: 1000, int: true },
      ],
      modes: ['cross_above', 'cross_below', 'above', 'below'],
      default_mode: 'cross_above',
      mode_help: '',
    },
    rsi: {
      label: 'RSI level',
      params: [
        { key: 'period', label: 'Period', default: 14, min: 2, max: 200, int: true },
        { key: 'level', label: 'Level', default: 30, min: 0, max: 100, int: false },
      ],
      modes: ['below', 'above', 'cross_below', 'cross_above'],
      default_mode: 'below',
      mode_help: '',
    },
  },
};

describe('date helpers', () => {
  it('round-trips UTC dates and makes end dates inclusive', () => {
    expect(tsToDate(dateToTs('2025-03-14'))).toBe('2025-03-14');
    expect(endDateToTs('2025-03-14') - dateToTs('2025-03-14')).toBe(86399);
  });
});

describe('validateDraft', () => {
  it('accepts the default draft for an instrument with history', () => {
    expect(validateDraft(defaultDraft(META), META)).toEqual([]);
  });

  it('flags a missing entry condition for the chosen direction', () => {
    const d = { ...defaultDraft(META), longConditions: [] };
    expect(validateDraft(d, META)).toContain('Add at least one long entry condition');
  });

  it('requires both sides of entry conditions when direction is BOTH', () => {
    const d = { ...defaultDraft(META), direction: 'BOTH' as const, shortConditions: [] };
    expect(validateDraft(d, META)).toContain('Add at least one short entry condition');
  });

  it('rejects a date range outside stored history, with the bounds', () => {
    const d = { ...defaultDraft(META), symbol: 'EUR/USD', startDate: '2023-01-01' };
    const errs = validateDraft(d, META);
    expect(errs.some((e) => e.includes('stored history (2024-01-01 to 2026-06-01)'))).toBe(true);
  });

  it('rejects an instrument with no data at the chosen timeframe', () => {
    const d = { ...defaultDraft(META), symbol: 'EUR/USD', timeframe: '15m' };
    expect(validateDraft(d, META).some((e) => e.includes('has no 15m history'))).toBe(true);
  });

  it('checks numeric inputs and parameter ranges', () => {
    const d = {
      ...defaultDraft(META),
      initialCapital: '0',
      leverage: '500',
      commissionPct: '5',
      slippageBps: 'abc',
      sizingMode: 'PERCENT_EQUITY' as const,
      sizingValue: '150',
    };
    const errs = validateDraft(d, META);
    expect(errs).toEqual(expect.arrayContaining([
      'Starting capital must be positive',
      'Position size cannot exceed 100% of equity',
      'Leverage must be between 1x and 100x',
      'Commission must be between 0% and 1% per side',
      'Slippage must be between 0 and 100 bps',
    ]));
  });

  it('rejects fast EMA equal to slow EMA and out-of-range RSI levels', () => {
    const ema = { ...newCondition('ema_cross', META), params: { fast: '21', slow: '21' } };
    const rsi = { ...newCondition('rsi', META), params: { period: '14', level: '150' } };
    const d = { ...defaultDraft(META), longConditions: [ema, rsi] };
    const errs = validateDraft(d, META);
    expect(errs.some((e) => e.includes('fast and slow must differ'))).toBe(true);
    expect(errs.some((e) => e.includes('Level must be between 0 and 100'))).toBe(true);
  });

  it('validates exit-rule values', () => {
    const d = { ...defaultDraft(META), slKind: 'percent' as const, slValue: '120', tpKind: 'points' as const, tpValue: '-3' };
    const errs = validateDraft(d, META);
    expect(errs).toContain('Stop-loss percent must be below 100');
    expect(errs).toContain('Take-profit must be a positive number');
  });
});

describe('toRequest', () => {
  it('builds the API body with parsed numbers, inclusive end and grouped conditions', () => {
    const d = defaultDraft(META);
    const req = toRequest({ ...d, name: '  Trend test  ' }, META);
    expect(req.symbol).toBe('XAU/USD');
    expect(req.timeframe).toBe('1h');
    expect(req.start_ts).toBe(dateToTs(d.startDate));
    expect(req.end_ts).toBe(Math.min(endDateToTs(d.endDate), META.instruments[0].timeframes['1h'].end_ts));
    expect(req.name).toBe('Trend test');
    expect(req.initial_capital).toBe(100000);
    expect(req.long_entry).toEqual({ logic: 'AND', conditions: [{ type: 'ema_cross', mode: 'cross_above', params: { fast: 9, slow: 21 } }] });
    expect(req.short_entry).toBeUndefined();
    expect(req.exit).toBeUndefined();
    expect(req.stop_loss).toEqual({ kind: 'percent', value: 2 });
  });

  it('omits the name when blank', () => {
    expect(toRequest({ ...defaultDraft(META), name: '   ' }, META).name).toBeUndefined();
  });
});

describe('formatting', () => {
  it('formats money, signed percentages and profit factor', () => {
    expect(fmtUsd(-1234.5)).toBe('-$1,234.50');
    expect(fmtUsd(Number.NaN)).toBe('N/A');
    expect(fmtPct(3.456)).toBe('+3.46%');
    expect(fmtPct(-2)).toBe('-2.00%');
    expect(fmtProfitFactor(999.99)).toBe('∞');
    expect(fmtProfitFactor(1.4567)).toBe('1.46');
  });

  it('formats durations compactly', () => {
    expect(fmtDuration(90)).toBe('1m');
    expect(fmtDuration(3_900)).toBe('1h 5m');
    expect(fmtDuration(2 * 86400 + 3600 * 4)).toBe('2d 4h');
    expect(fmtDuration(0)).toBe('0m');
  });

  it('uses each instrument\'s own price precision', () => {
    expect(precisionFor(META, 'XAU/USD')).toBe(2);
    expect(precisionFor(META, 'EUR/USD')).toBe(5);
    expect(precisionFor(META, 'UNKNOWN')).toBe(2);
  });

  it('clamps an inclusive end date to the stored history', () => {
    const d = defaultDraft(META);
    expect(toRequest(d, META).end_ts).toBe(META.instruments[0].timeframes['1h'].end_ts);
  });
});

describe('reviewPhase', () => {
  const entry = 1_000, exit = 2_000;
  it('hides the trade before entry, shows it while open, and reveals the outcome after exit', () => {
    expect(reviewPhase(entry, exit, 999)).toBe('before');
    expect(reviewPhase(entry, exit, 1_000)).toBe('open');
    expect(reviewPhase(entry, exit, 1_999)).toBe('open');
    expect(reviewPhase(entry, exit, 2_000)).toBe('closed');
  });
});
