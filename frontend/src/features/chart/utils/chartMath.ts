import { Candle, OpenPosition } from '../../../types/simulator';

export const PAD_TOP = 16;
export const PAD_LEFT = 4;
export const RIGHT_AXIS_W = 82;
export const BOTTOM_AXIS_H = 24;

export interface ChartView {
  startIdx: number;
  endIdx: number;
  priceMin: number;
  priceMax: number;
  autoY: boolean;
  sym: string;
}

export interface PlotRect {
  cw: number;
  ch: number;
  left: number;
  top: number;
  w: number;
  h: number;
  oscTop: number;
  oscH: number;
}

export function idxToX(i: number, p: PlotRect, v: ChartView): number {
  return p.left + ((i - v.startIdx) / Math.max(1, v.endIdx - v.startIdx)) * p.w;
}

export function xToIdx(x: number, p: PlotRect, v: ChartView): number {
  return v.startIdx + ((x - p.left) / p.w) * Math.max(1, v.endIdx - v.startIdx);
}

export function pxToY(px: number, p: PlotRect, v: ChartView): number {
  return p.top + ((v.priceMax - px) / Math.max(1e-9, v.priceMax - v.priceMin)) * p.h;
}

export function yToPx(y: number, p: PlotRect, v: ChartView): number {
  return v.priceMax - ((y - p.top) / p.h) * Math.max(1e-9, v.priceMax - v.priceMin);
}

export function timeToIdx(candles: Candle[], ts: number): number {
  if (!candles.length) return 0;
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function idxToTime(candles: Candle[], idx: number): number {
  if (!candles.length) return 0;
  return candles[Math.max(0, Math.min(candles.length - 1, Math.round(idx)))].time;
}

export function computeAutoYRange(candles: Candle[], positions: OpenPosition[], symbol: string, v: ChartView): void {
  if (!candles.length) return;
  const i0 = Math.max(0, Math.floor(v.startIdx));
  const i1 = Math.min(candles.length - 1, Math.ceil(v.endIdx));
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = i0; i <= i1; i++) {
    if (candles[i].low < mn) mn = candles[i].low;
    if (candles[i].high > mx) mx = candles[i].high;
  }
  positions
    .filter((pos) => pos.symbol === symbol)
    .forEach((pos) => {
      if (pos.take_profit) {
        mn = Math.min(mn, pos.take_profit);
        mx = Math.max(mx, pos.take_profit);
      }
      if (pos.stop_loss) {
        mn = Math.min(mn, pos.stop_loss);
        mx = Math.max(mx, pos.stop_loss);
      }
    });
  if (!isFinite(mn) || !isFinite(mx)) return;
  const pad = Math.max((mx - mn) * 0.16, Math.abs(mx) * 0.001 || 1);
  v.priceMin = mn - pad;
  v.priceMax = mx + pad;
}

export function calcProjectedUsd(pos: OpenPosition, symbol: string, targetPrice: number): number {
  const diff = pos.direction === 'LONG' ? targetPrice - pos.entry_price : pos.entry_price - targetPrice;
  const isUsdQuote = symbol.endsWith('/USD') || symbol === 'USOIL';
  const raw = diff * pos.base_units;
  return isUsdQuote ? raw : targetPrice > 0 ? raw / targetPrice : 0;
}
