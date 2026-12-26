import { describe, expect, it } from 'vitest';
import type { PaneResponse, WorkspacePane } from '../../../../types/workspace';
import { applyPaneResponse, effectiveReplaySync, paneSignature, prependPaneChunk, PaneData } from '../paneData';

const pane = (over: Partial<WorkspacePane> = {}): WorkspacePane => ({
  id: 'pane-1', symbol: 'XAU/USD', timeframe: '15m', chart_type: 'CANDLES', indicators: [], drawings: [],
  replay_sync: true, cursor_ts: null, ...over,
});

const candle = (time: number, close = 1) => ({ time, open: close, high: close, low: close, close, volume: 1 });

const full = (candles: ReturnType<typeof candle>[], over: Partial<PaneResponse> = {}): PaneResponse => ({
  id: 'pane-1', symbol: 'XAU/USD', timeframe: '15m', status: 'ok', message: null, replay_ts: candles.length ? candles[candles.length - 1].time : null,
  is_delta: false, prepend: false, candles, indicators: [], has_older: false, current_price: candles.length ? candles[candles.length - 1].close : null,
  first_ts: candles[0]?.time ?? null, last_ts: candles.length ? candles[candles.length - 1].time : null, available_from_ts: null, available_to_ts: null, ...over,
});

const delta = (tail: ReturnType<typeof candle>[]): PaneResponse => ({
  ...full([]), is_delta: true, candles: [], candles_delta: tail, indicators_delta: [],
});

describe('paneSignature', () => {
  it('changes with instrument, timeframe and indicator parameters, not with visibility', () => {
    const base = pane({ indicators: [{ id: 'a', name: 'SMA', params: { period: 20 }, visible: true }] });
    expect(paneSignature(base)).not.toBe(paneSignature(pane({ symbol: 'EUR/USD' })));
    expect(paneSignature(base)).not.toBe(paneSignature(pane({ timeframe: '1h' })));
    expect(paneSignature(base)).not.toBe(paneSignature(pane({ indicators: [{ id: 'a', name: 'SMA', params: { period: 50 }, visible: true }] })));
    expect(paneSignature(base)).toBe(paneSignature({ ...base, indicators: [{ id: 'a', name: 'SMA', params: { period: 20 }, visible: false }] }));
  });
});

describe('effectiveReplaySync', () => {
  it('requires both the workspace switch and the pane switch', () => {
    expect(effectiveReplaySync(pane({ replay_sync: true }), true)).toBe(true);
    expect(effectiveReplaySync(pane({ replay_sync: true }), false)).toBe(false);
    expect(effectiveReplaySync(pane({ replay_sync: false }), true)).toBe(false);
  });
});

describe('applyPaneResponse', () => {
  it('full response replaces candles', () => {
    const r = applyPaneResponse(undefined, full([candle(1), candle(2)]), 'sig');
    expect(r?.candles.map((c) => c.time)).toEqual([1, 2]);
    expect(r?.status).toBe('ok');
  });

  it('delta appends the new tail and replaces the developing bar', () => {
    const prev: PaneData = { ...applyPaneResponse(undefined, full([candle(1, 10), candle(2, 11), candle(3, 12)]), 'sig')! };
    const next = applyPaneResponse(prev, delta([candle(3, 13), candle(4, 14)]), 'sig');
    expect(next?.candles.map((c) => [c.time, c.close])).toEqual([[1, 10], [2, 11], [3, 13], [4, 14]]);
    expect(next?.hasOlder).toBe(prev.hasOlder);
  });

  it('a delta against a different signature cannot be applied', () => {
    const prev = applyPaneResponse(undefined, full([candle(1)]), 'old')!;
    expect(applyPaneResponse(prev, delta([candle(2)]), 'new')).toBeNull();
    expect(applyPaneResponse(undefined, delta([candle(2)]), 'sig')).toBeNull();
  });

  it('no-data clears the pane and reports the message', () => {
    const r = applyPaneResponse(undefined, full([], { status: 'no_data', message: 'Outside history' }), 'sig');
    expect(r?.candles).toEqual([]);
    expect(r?.status).toBe('no_data');
    expect(r?.message).toBe('Outside history');
  });
});

describe('prependPaneChunk', () => {
  it('prepends older candles and extends indicator series on the left', () => {
    const prev: PaneData = {
      signature: 'sig', candles: [candle(10), candle(11)], hasOlder: true, loadingOlder: true, status: 'ok',
      message: null, currentPrice: 11, replayTs: 11,
      indicators: [{ name: 'SMA', params: {}, visible: true, pane: 'overlay', series: { value: [{ time: 10, value: 1 }] } }],
    };
    const res = full([candle(8), candle(9)], {
      prepend: true, has_older: false,
      indicators: [{ name: 'SMA', params: {}, visible: true, pane: 'overlay', series: { value: [{ time: 8, value: 0.5 }, { time: 9, value: 0.7 }] } }],
    });
    const out = prependPaneChunk(prev, res);
    expect(out.candles.map((c) => c.time)).toEqual([8, 9, 10, 11]);
    expect(out.indicators[0].series.value.map((p) => p.time)).toEqual([8, 9, 10]);
    expect(out.hasOlder).toBe(false);
    expect(out.loadingOlder).toBe(false);
  });

  it('an empty chunk ends paging', () => {
    const prev: PaneData = { signature: 's', candles: [candle(5)], indicators: [], hasOlder: true, loadingOlder: true, status: 'ok', message: null, currentPrice: null, replayTs: null };
    expect(prependPaneChunk(prev, full([])).hasOlder).toBe(false);
  });
});
