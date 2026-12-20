import { Candle, ChartDrawing } from '../../../types/simulator';
import { ChartView, PlotRect, idxToX, pxToY, timeToIdx } from './chartMath';

export type DrawingHitHandle = 'p1' | 'p2' | 'tp' | 'sl' | 'entry' | 'body' | 'tl' | 'tr' | 'bl' | 'br';

export function hitTestDrawing(
  x: number,
  y: number,
  drawings: ChartDrawing[],
  candles: Candle[],
  p: PlotRect,
  v: ChartView
): { drawing: ChartDrawing; handle: DrawingHitHandle } | null {
  const HIT_R = 20;
  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];
    if (d.hidden) continue;
    const x1 = idxToX(timeToIdx(candles, d.p1.time), p, v);
    const y1 = pxToY(d.p1.price, p, v);

    if (d.tool_type === 'long_pos' || d.tool_type === 'short_pos') {
      const x2 = d.p2 ? idxToX(timeToIdx(candles, d.p2.time), p, v) : x1 + 90;
      const isL = d.tool_type === 'long_pos';
      const tpVal = d.tpPrice ?? (d.p2 ? d.p2.price : d.p1.price * (isL ? 1.006 : 0.994));
      const slVal = d.slPrice ?? (d.p1.price + (d.p1.price - tpVal) * 0.5);
      const yTp = pxToY(tpVal, p, v);
      const ySl = pxToY(slVal, p, v);
      const midX = (x1 + x2) / 2;
      if (Math.hypot(x - midX, y - yTp) <= HIT_R || (x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && Math.abs(y - yTp) <= 12))
        return { drawing: d, handle: 'tp' };
      if (Math.hypot(x - midX, y - ySl) <= HIT_R || (x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && Math.abs(y - ySl) <= 12))
        return { drawing: d, handle: 'sl' };
      if (Math.hypot(x - x2, y - y1) <= HIT_R) return { drawing: d, handle: 'p2' };
      if (x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && Math.abs(y - y1) <= 12) return { drawing: d, handle: 'entry' };
      const minY = Math.min(yTp, ySl, y1), maxY = Math.max(yTp, ySl, y1);
      if (x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= minY && y <= maxY) return { drawing: d, handle: 'body' };
      continue;
    }

    if (d.p2) {
      const x2 = idxToX(timeToIdx(candles, d.p2.time), p, v);
      const y2 = pxToY(d.p2.price, p, v);
      if (['rect', 'sr_zone', 'order_block', 'fvg', 'fib'].includes(d.tool_type)) {
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
        const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
        if (Math.hypot(x - minX, y - minY) <= HIT_R) return { drawing: d, handle: 'tl' };
        if (Math.hypot(x - maxX, y - minY) <= HIT_R) return { drawing: d, handle: 'tr' };
        if (Math.hypot(x - minX, y - maxY) <= HIT_R) return { drawing: d, handle: 'bl' };
        if (Math.hypot(x - maxX, y - maxY) <= HIT_R) return { drawing: d, handle: 'br' };
        if (x >= minX - 5 && x <= maxX + 5 && y >= minY - 5 && y <= maxY + 5) return { drawing: d, handle: 'body' };
        continue;
      }
      if (Math.hypot(x - x1, y - y1) <= HIT_R) return { drawing: d, handle: 'p1' };
      if (Math.hypot(x - x2, y - y2) <= HIT_R) return { drawing: d, handle: 'p2' };
      const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
      if (len2 > 1) {
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
        if (Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)) <= 9) return { drawing: d, handle: 'body' };
      }
    } else {
      if (Math.hypot(x - x1, y - y1) <= HIT_R) return { drawing: d, handle: 'p1' };
      if (d.tool_type === 'hline' && Math.abs(y - y1) <= 7) return { drawing: d, handle: 'body' };
      if (d.tool_type === 'vline' && Math.abs(x - x1) <= 7) return { drawing: d, handle: 'body' };
      if (d.tool_type === 'text' && Math.hypot(x - x1, y - y1) <= 20) return { drawing: d, handle: 'body' };
    }
  }
  return null;
}

// Small label chip: measured width (no clipping), anchored left or right at x, vertically centred on y.
export function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// Label chip: rounded, with a thin border, measured so text never clips. Anchored left or right at x.
function drawLabelPill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, align: 'left' | 'right', fg = '#ffffff', border = 'rgba(255,255,255,0.14)') {
  ctx.save();
  ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
  const w = ctx.measureText(text).width + 14, h = 18;
  const left = align === 'right' ? x - w : x;
  roundRectPath(ctx, left, y - h / 2, w, h, 5);
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 7, y + 0.5);
  ctx.restore();
}

export function renderSingleDrawing(
  ctx: CanvasRenderingContext2D,
  d: ChartDrawing,
  isSelected: boolean,
  candles: Candle[],
  precision: number,
  p: PlotRect,
  v: ChartView
): void {
  if (d.hidden) return;
  const x1 = idxToX(timeToIdx(candles, d.p1.time), p, v);
  const y1 = pxToY(d.p1.price, p, v);
  const col = d.color || '#2962ff';

  const drawHandle = (hx: number, hy: number, fill = '#ffffff', stroke = '#2962ff') => {
    ctx.beginPath();
    ctx.arc(hx, hy, isSelected ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  ctx.save();
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = d.lineWidth || 1.7;

  if (d.tool_type === 'hline') {
    ctx.beginPath(); ctx.moveTo(p.left, y1); ctx.lineTo(p.left + p.w, y1); ctx.stroke();
  } else if (d.tool_type === 'vline') {
    ctx.beginPath(); ctx.moveTo(x1, p.top); ctx.lineTo(x1, p.top + p.h); ctx.stroke();
  } else if (d.tool_type === 'text') {
    ctx.beginPath(); ctx.arc(x1, y1, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left'; ctx.fillText(d.label || 'Note', x1 + 8, y1);
  } else if (d.p2) {
    const x2 = idxToX(timeToIdx(candles, d.p2.time), p, v);
    const y2 = pxToY(d.p2.price, p, v);

    if (d.tool_type === 'long_pos' || d.tool_type === 'short_pos') {
      const isL = d.tool_type === 'long_pos';
      const rx = Math.min(x1, x2), rw = Math.max(54, Math.abs(x2 - x1));
      const tpVal = d.tpPrice ?? d.p2.price;
      const slVal = d.slPrice ?? (d.p1.price + (d.p1.price - tpVal) * 0.5);
      const yTarget = pxToY(tpVal, p, v), yStop = pxToY(slVal, p, v);
      const rewardDist = Math.abs(tpVal - d.p1.price), riskDist = Math.abs(d.p1.price - slVal);
      const rrRatio = riskDist > 0 ? rewardDist / riskDist : 0;

      roundRectPath(ctx, rx, Math.min(y1, yTarget), rw, Math.abs(yTarget - y1), 3);
      ctx.fillStyle = 'rgba(8,153,129,0.14)'; ctx.fill();
      ctx.strokeStyle = 'rgba(8,153,129,0.85)'; ctx.lineWidth = 1; ctx.stroke();
      roundRectPath(ctx, rx, Math.min(y1, yStop), rw, Math.abs(yStop - y1), 3);
      ctx.fillStyle = 'rgba(242,54,69,0.14)'; ctx.fill();
      ctx.strokeStyle = 'rgba(242,54,69,0.85)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(rx, y1); ctx.lineTo(rx + rw, y1); ctx.stroke();

      const midX = rx + rw / 2;
      drawHandle(midX, yTarget, '#089981', '#ffffff');
      drawHandle(midX, yStop, '#f23645', '#ffffff');
      drawHandle(rx + rw, y1, '#2962ff', '#ffffff');

      // One label per level, placed inside the box next to its line, plus one header above the entry line.
      const yTpLbl = yTarget + (yTarget < y1 ? 10 : -10), yslLbl = yStop + (yStop > y1 ? -10 : 10);
      drawLabelPill(ctx, rx + rw - 6, yTpLbl, `TP ${tpVal.toFixed(precision)}`, '#089981', 'right');
      drawLabelPill(ctx, rx + rw - 6, yslLbl, `SL ${slVal.toFixed(precision)}`, '#f23645', 'right');
      drawLabelPill(ctx, rx + 6, y1 - 13, `${isL ? 'LONG' : 'SHORT'}  1:${rrRatio.toFixed(2)}`, '#131823', 'left', isL ? '#8ab4ff' : '#ff8a93', isL ? 'rgba(41,98,255,0.7)' : 'rgba(242,54,69,0.7)');
    } else if (d.tool_type === 'trendline' || d.tool_type === 'ray' || d.tool_type === 'arrow') {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (isSelected) { drawHandle(x1, y1); drawHandle(x2, y2); }
    } else if (d.tool_type === 'fib') {
      [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].forEach((lv) => {
        const ly = y1 + (y2 - y1) * lv;
        ctx.strokeStyle = lv === 0.5 || lv === 0.618 ? '#f59e0b' : col;
        ctx.beginPath(); ctx.moveTo(Math.min(x1, x2), ly); ctx.lineTo(Math.max(x1, x2), ly); ctx.stroke();
      });
      if (isSelected) {
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2), minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
        drawHandle(minX, minY); drawHandle(maxX, minY); drawHandle(minX, maxY); drawHandle(maxX, maxY);
      }
    } else {
      const minX = Math.min(x1, x2), minY = Math.min(y1, y2), rw = Math.abs(x2 - x1), rh = Math.abs(y2 - y1);
      roundRectPath(ctx, minX, minY, rw, rh, 4);
      ctx.fillStyle = `${col}1f`; ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 1.25; ctx.stroke();
      if (isSelected) {
        drawHandle(minX, minY); drawHandle(minX + rw, minY); drawHandle(minX, minY + rh); drawHandle(minX + rw, minY + rh);
      }
    }
  }
  ctx.restore();
}
