/**
 * Publish/subscribe bus for chart synchronization. Messages go straight to the chart canvases, so a pointer
 * move never re-renders React. Publishers check their own sync flags before they publish; subscribers ignore
 * messages they sent themselves.
 */
export interface CrosshairMessage {
  source: string;
  ts: number | null;
}

export interface RangeMessage {
  source: string;
  fromTs: number;
  toTs: number;
  /** Adopt the source's time span (zoom of the time axis). */
  zoom: boolean;
  /** Adopt the source's position (scrolling). */
  pan: boolean;
}

export interface SyncBus {
  publishCrosshair(msg: CrosshairMessage): void;
  subscribeCrosshair(fn: (msg: CrosshairMessage) => void): () => void;
  publishRange(msg: RangeMessage): void;
  subscribeRange(fn: (msg: RangeMessage) => void): () => void;
}

export function createSyncBus(): SyncBus {
  const crosshair = new Set<(msg: CrosshairMessage) => void>();
  const range = new Set<(msg: RangeMessage) => void>();
  return {
    publishCrosshair(msg) {
      crosshair.forEach((fn) => fn(msg));
    },
    subscribeCrosshair(fn) {
      crosshair.add(fn);
      return () => {
        crosshair.delete(fn);
      };
    },
    publishRange(msg) {
      range.forEach((fn) => fn(msg));
    },
    subscribeRange(fn) {
      range.add(fn);
      return () => {
        range.delete(fn);
      };
    },
  };
}
