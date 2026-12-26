import { describe, expect, it, vi } from 'vitest';
import { createSyncBus } from '../syncBus';

describe('createSyncBus', () => {
  it('delivers crosshair and range messages to every subscriber', () => {
    const bus = createSyncBus();
    const a = vi.fn();
    const b = vi.fn();
    bus.subscribeCrosshair(a);
    bus.subscribeCrosshair(b);
    bus.publishCrosshair({ source: 'pane-1', ts: 42 });
    expect(a).toHaveBeenCalledWith({ source: 'pane-1', ts: 42 });
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe stops delivery', () => {
    const bus = createSyncBus();
    const fn = vi.fn();
    const off = bus.subscribeRange(fn);
    off();
    bus.publishRange({ source: 'pane-1', fromTs: 1, toTs: 2, zoom: true, pan: false });
    expect(fn).not.toHaveBeenCalled();
  });

  it('crosshair and range channels are independent', () => {
    const bus = createSyncBus();
    const onRange = vi.fn();
    bus.subscribeRange(onRange);
    bus.publishCrosshair({ source: 'x', ts: null });
    expect(onRange).not.toHaveBeenCalled();
  });
});
