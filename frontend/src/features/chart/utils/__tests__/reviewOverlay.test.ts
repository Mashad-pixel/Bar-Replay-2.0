import { describe, expect, it } from 'vitest';
import { ReviewOverlay, overlayPhase, overlayPrices } from '../reviewOverlay';

const base: ReviewOverlay = {
  cursorTs: 0,
  direction: 'LONG',
  entryTs: 1_000,
  entryPrice: 100,
  exitTs: 2_000,
  exitPrice: 104,
  stopLoss: 98,
  takeProfit: 106,
  netPnl: 40,
  closingReason: 'TAKE_PROFIT',
};

describe('review overlay phases', () => {
  it('shows nothing before entry, the open trade between entry and exit, and the outcome after exit', () => {
    expect(overlayPhase({ ...base, cursorTs: 500 })).toBe('before');
    expect(overlayPhase({ ...base, cursorTs: 1_500 })).toBe('open');
    expect(overlayPhase({ ...base, cursorTs: 2_500 })).toBe('closed');
  });

  it('only exposes prices the trader could already see', () => {
    expect(overlayPrices({ ...base, cursorTs: 500 })).toEqual([]);
    expect(overlayPrices({ ...base, cursorTs: 1_500 })).toEqual([100, 98, 106]);
    expect(overlayPrices({ ...base, cursorTs: 2_500 })).toEqual([100, 98, 106, 104]);
  });

  it('ignores missing stop or target levels', () => {
    expect(overlayPrices({ ...base, cursorTs: 1_500, stopLoss: null, takeProfit: null })).toEqual([100]);
  });
});
