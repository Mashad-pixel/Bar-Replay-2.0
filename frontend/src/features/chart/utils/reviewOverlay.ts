import { Candle } from '../../../types/simulator';
import { ChartView, PlotRect, idxToX, pxToY, timeToIdx } from './chartMath';

/** A completed backtest trade, shown in Bar Replay. Only the part already reached is drawn. */
export interface ReviewOverlay {
  cursorTs: number;
  direction: 'LONG' | 'SHORT';
  entryTs: number;
  entryPrice: number;
  exitTs: number;
  exitPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  netPnl: number;
  closingReason: string;
}

export type OverlayPhase = 'before' | 'open' | 'closed';

export function overlayPhase(o: ReviewOverlay): OverlayPhase {
  if (o.cursorTs < o.entryTs) return 'before';
  if (o.cursorTs < o.exitTs) return 'open';
  return 'closed';
}

/** Prices the trade needs on screen, so the y-axis never hides the stop or target. */
export function overlayPrices(o: ReviewOverlay): number[] {
  if (overlayPhase(o) === 'before') return [];
  const prices = [o.entryPrice];
  if (o.stopLoss !== null) prices.push(o.stopLoss);
  if (o.takeProfit !== null) prices.push(o.takeProfit);
  if (overlayPhase(o) === 'closed') prices.push(o.exitPrice);
  return prices.filter((x) => Number.isFinite(x));
}

const REASON_LABEL: Record<string, string> = {
  STOP_LOSS: 'Stop-loss',
  TAKE_PROFIT: 'Take-profit',
  SIGNAL_EXIT: 'Exit signal',
  END_OF_BACKTEST: 'End of test',
  SIMULATED_LIQUIDATION: 'Liquidated',
};

export function drawReviewOverlay(
  ctx: CanvasRenderingContext2D,
  p: PlotRect,
  v: ChartView,
  candles: Candle[],
  o: ReviewOverlay,
  precision: number,
): void {
  const phase = overlayPhase(o);
  if (phase === 'before' || candles.length === 0) return;

  const xEntry = idxToX(timeToIdx(candles, o.entryTs), p, v);
  const endTs = phase === 'closed' ? o.exitTs : o.cursorTs;
  const xEnd = idxToX(timeToIdx(candles, endTs), p, v);
  const yPx = (price: number) => pxToY(price, p, v);
  const right = p.left + p.w;
  const isLong = o.direction === 'LONG';

  ctx.save();
  ctx.beginPath();
  ctx.rect(p.left, p.top, p.w, p.h);
  ctx.clip();

  const hline = (price: number, color: string, label: string, dash: number[]) => {
    const y = yPx(price);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(Math.max(p.left, xEntry), y);
    ctx.lineTo(Math.min(right, Math.max(xEnd, xEntry + 2)), y);
    ctx.stroke();
    ctx.restore();
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
    ctx.fillStyle = color;
    ctx.textAlign = 'right';
    ctx.fillText(`${label} ${price.toFixed(precision)}`, Math.min(right - 4, Math.max(xEnd, xEntry + 2)), y - 4);
  };

  if (o.takeProfit !== null) hline(o.takeProfit, '#089981', 'TP', [5, 4]);
  if (o.stopLoss !== null) hline(o.stopLoss, '#f23645', 'SL', [5, 4]);

  // Entry price line and marker.
  const yEntry = yPx(o.entryPrice);
  ctx.strokeStyle = '#2962ff';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(xEntry, yEntry);
  ctx.lineTo(xEnd, yEntry);
  ctx.stroke();
  ctx.fillStyle = '#2962ff';
  ctx.beginPath();
  if (isLong) {
    ctx.moveTo(xEntry, yEntry + 2);
    ctx.lineTo(xEntry - 6, yEntry + 14);
    ctx.lineTo(xEntry + 6, yEntry + 14);
  } else {
    ctx.moveTo(xEntry, yEntry - 2);
    ctx.lineTo(xEntry - 6, yEntry - 14);
    ctx.lineTo(xEntry + 6, yEntry - 14);
  }
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${isLong ? 'Buy' : 'Sell'} ${o.entryPrice.toFixed(precision)}`, xEntry + 8, yEntry - 6);

  // Exit marker and outcome, once the trade has closed.
  if (phase === 'closed') {
    const yExit = yPx(o.exitPrice);
    const win = o.netPnl >= 0;
    const color = win ? '#089981' : '#f23645';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(xEnd, yExit, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0c1018';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const label = `${REASON_LABEL[o.closingReason] ?? o.closingReason} ${o.exitPrice.toFixed(precision)}  ${win ? '+' : '-'}$${Math.abs(o.netPnl).toFixed(2)}`;
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
    const w = ctx.measureText(label).width + 12;
    const bx = Math.min(right - w - 4, xEnd + 8);
    const by = yExit + (win ? -22 : 10);
    ctx.fillStyle = '#131722';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(bx, by, w, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.fillText(label, bx + 6, by + 11.5);
  }
  ctx.restore();
}
