import { BOTTOM_AXIS_H, ChartView, PlotRect, idxToX, timeToIdx } from './chartMath';
import type { Candle } from '../../../types/simulator';

/**
 * Vertical marker for the crosshair of a synchronized chart. Drawn only when this chart's own pointer is not
 * inside the plot, so a chart never shows two crosshairs at once.
 */
export function drawExternalCrosshair(
  ctx: CanvasRenderingContext2D,
  p: PlotRect,
  v: ChartView,
  candles: Candle[],
  ts: number | null,
): void {
  if (ts === null || candles.length === 0) return;
  const x = Math.round(idxToX(timeToIdx(candles, ts), p, v)) + 0.5;
  if (x < p.left || x > p.left + p.w) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(41,98,255,0.6)';
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, p.top);
  ctx.lineTo(x, p.ch - BOTTOM_AXIS_H);
  ctx.stroke();
  ctx.restore();
}
