import { Candle, ChartDrawing, ChartType, DrawingTool, IndicatorOutput, OpenPosition } from '../../../types/simulator';
import { BOTTOM_AXIS_H, ChartView, PlotRect, RIGHT_AXIS_W, calcProjectedUsd, idxToX, pxToY, xToIdx, yToPx } from './chartMath';
import { renderSingleDrawing } from './drawingsRenderer';

const OVERLAY_COLORS = ['#2962ff', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#10b981'];

export interface PillHitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'drag_tp' | 'drag_sl' | 'clear_tp' | 'clear_sl' | 'close_pos';
  positionId: string;
}

export interface RenderChartParams {
  ctx: CanvasRenderingContext2D;
  p: PlotRect;
  v: ChartView;
  candles: Candle[];
  indicators: IndicatorOutput[];
  chartType: ChartType;
  precision: number;
  positions: OpenPosition[];
  symbol: string;
  accountBalance: number;
  drawings: ChartDrawing[];
  selectedId: string | null;
  activeTool: DrawingTool;
  activeDrag: any;
  hover: { x: number; y: number; inside: boolean; zone: 'plot' | 'priceAxis' | 'timeAxis'; barIdx: number };
}

export function renderChartCanvas(args: RenderChartParams): PillHitBox[] {
  const { ctx, p, v, candles, indicators, chartType, precision, positions, symbol, accountBalance, drawings, selectedId, activeTool, activeDrag, hover } = args;
  const hitBoxes: PillHitBox[] = [];

  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(0, 0, p.cw, p.ch);

  if (hover.inside && hover.zone === 'priceAxis') {
    ctx.fillStyle = 'rgba(41,98,255,0.08)';
    ctx.fillRect(p.left + p.w, 0, RIGHT_AXIS_W, p.ch);
  }

  const reservedY: number[] = [];
  const lastBar = candles.length > 0 ? candles[candles.length - 1] : null;
  if (lastBar) reservedY.push(pxToY(lastBar.close, p, v));
  if (hover.inside && hover.zone === 'plot') reservedY.push(hover.y);
  positions.filter((pos) => pos.symbol === symbol).forEach((pos) => {
    if (pos.take_profit) reservedY.push(pxToY(pos.take_profit, p, v));
    if (pos.stop_loss) reservedY.push(pxToY(pos.stop_loss, p, v));
  });

  ctx.font = '11px -apple-system, BlinkMacSystemFont, ui-monospace, SFMono-Regular, monospace';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= 10; i++) {
    const py = Math.round(p.top + (p.h * i) / 10) + 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(p.left, py); ctx.lineTo(p.left + p.w, py); ctx.stroke();
    if (!reservedY.some((ry) => Math.abs(ry - py) < 16)) {
      ctx.fillStyle = '#8b949e'; ctx.textAlign = 'left';
      ctx.fillText(yToPx(py, p, v).toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision }), p.left + p.w + 7, py);
    }
  }

  for (let i = 1; i <= 5; i++) {
    const px = Math.round(p.left + (p.w * i) / 6) + 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.beginPath(); ctx.moveTo(px, p.top); ctx.lineTo(px, p.ch - BOTTOM_AXIS_H); ctx.stroke();
    const idx = Math.round(xToIdx(px, p, v));
    if (idx >= 0 && idx < candles.length) {
      ctx.fillStyle = '#7d8590'; ctx.textAlign = 'center';
      ctx.fillText(new Date(candles[idx].time * 1000).toISOString().slice(8, 16).replace('T', ' '), px, p.ch - BOTTOM_AXIS_H / 2);
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(p.left, p.top, p.w, p.h);
  ctx.clip();

  if (candles.length > 0) {
    const span = Math.max(1, v.endIdx - v.startIdx);
    const bw = Math.max(1.5, Math.min(20, (p.w / span) * 0.72));
    const i0 = Math.max(0, Math.floor(v.startIdx) - 1);
    const i1 = Math.min(candles.length - 1, Math.ceil(v.endIdx) + 1);

    // Shaded TP/SL zones
    positions.filter((pos) => pos.symbol === symbol).forEach((pos) => {
      const yE = pxToY(pos.entry_price, p, v);
      const lTp = activeDrag.mode === 'drag_tp' && activeDrag.positionId === pos.position_id ? activeDrag.price : pos.take_profit;
      const lSl = activeDrag.mode === 'drag_sl' && activeDrag.positionId === pos.position_id ? activeDrag.price : pos.stop_loss;
      if (lTp) { ctx.fillStyle = 'rgba(8,153,129,0.09)'; ctx.fillRect(p.left, Math.min(yE, pxToY(lTp, p, v)), p.w, Math.abs(pxToY(lTp, p, v) - yE)); }
      if (lSl) { ctx.fillStyle = 'rgba(242,54,69,0.09)'; ctx.fillRect(p.left, Math.min(yE, pxToY(lSl, p, v)), p.w, Math.abs(pxToY(lSl, p, v) - yE)); }
    });

    // Volume bars
    let maxV = 0;
    for (let i = i0; i <= i1; i++) maxV = Math.max(maxV, candles[i].volume || 0);
    if (maxV > 0) {
      for (let i = i0; i <= i1; i++) {
        const vol = candles[i].volume || 0;
        if (vol <= 0) continue;
        const vh = (vol / maxV) * (p.h * 0.22);
        const cx = Math.round(idxToX(i, p, v));
        ctx.fillStyle = candles[i].close >= candles[i].open ? 'rgba(8,153,129,0.28)' : 'rgba(242,54,69,0.28)';
        ctx.fillRect(cx - bw / 2, p.top + p.h - vh, bw, vh);
      }
    }

    // Price series
    if (chartType === 'LINE' || chartType === 'AREA') {
      ctx.beginPath();
      for (let i = i0; i <= i1; i++) {
        const cx = idxToX(i, p, v), cy = pxToY(candles[i].close, p, v);
        if (i === i0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
      }
      ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 2; ctx.stroke();
      if (chartType === 'AREA') {
        ctx.lineTo(idxToX(i1, p, v), p.top + p.h); ctx.lineTo(idxToX(i0, p, v), p.top + p.h);
        ctx.closePath(); ctx.fillStyle = 'rgba(41,98,255,0.16)'; ctx.fill();
      }
    } else {
      for (let i = i0; i <= i1; i++) {
        const c = candles[i], cx = Math.round(idxToX(i, p, v)) + 0.5, up = c.close >= c.open;
        const col = up ? '#089981' : '#f23645';
        const yH = pxToY(c.high, p, v), yL = pxToY(c.low, p, v), yO = pxToY(c.open, p, v), yC = pxToY(c.close, p, v);
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
        if (chartType === 'OHLC') {
          ctx.beginPath(); ctx.moveTo(cx, yH); ctx.lineTo(cx, yL); ctx.moveTo(cx - bw / 2, yO); ctx.lineTo(cx, yO); ctx.moveTo(cx, yC); ctx.lineTo(cx + bw / 2, yC); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.moveTo(cx, yH); ctx.lineTo(cx, yL); ctx.stroke();
          const ty = Math.min(yO, yC), bh = Math.max(1.2, Math.abs(yC - yO));
          if (chartType === 'HOLLOW' && up) ctx.strokeRect(cx - bw / 2, ty, bw, bh); else ctx.fillRect(cx - bw / 2, ty, bw, bh);
        }
      }
    }

    if (lastBar) {
      const yL = Math.round(pxToY(lastBar.close, p, v)) + 0.5;
      ctx.save(); ctx.strokeStyle = lastBar.close >= lastBar.open ? 'rgba(8,153,129,0.55)' : 'rgba(242,54,69,0.55)';
      ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(p.left, yL); ctx.lineTo(p.left + p.w, yL); ctx.stroke(); ctx.restore();
    }

    // Overlays
    let cIdx = 0;
    indicators.filter((ind) => ind.visible !== false && ind.pane === 'overlay').forEach((ind) => {
      Object.values(ind.series).forEach((pts) => {
        ctx.strokeStyle = OVERLAY_COLORS[cIdx++ % OVERLAY_COLORS.length]; ctx.lineWidth = 1.4;
        ctx.beginPath();
        let started = false;
        for (let i = i0; i <= i1; i++) {
          const pt = pts[i];
          if (!pt || pt.value === null) { started = false; continue; }
          const cx = idxToX(i, p, v), cy = pxToY(pt.value, p, v);
          if (!started) { ctx.moveTo(cx, cy); started = true; } else ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      });
    });

    // Interactive Position & TP/SL pills
    const pillH = 21;
    const drawSeg = (x: number, y: number, w: number, bg: string, border: string, txt: string, color = '#fff') => {
      ctx.fillStyle = bg; ctx.fillRect(x, y - pillH / 2, w, pillH);
      ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.strokeRect(x, y - pillH / 2, w, pillH);
      ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(txt, x + w / 2, y);
    };

    positions.filter((pos) => pos.symbol === symbol).forEach((pos) => {
      const yE = pxToY(pos.entry_price, p, v), isLong = pos.direction === 'LONG';
      const mainCol = isLong ? '#2962ff' : '#f23645', pnlCol = pos.unrealized_pnl >= 0 ? '#089981' : '#f23645';
      ctx.strokeStyle = mainCol; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(p.left, yE); ctx.lineTo(p.left + p.w, yE); ctx.stroke();

      const wQty = 48, wPnl = 74, wTp = 30, wSl = 30, wX = 22;
      let bx = Math.max(p.left + 8, p.left + p.w - (wQty + wPnl + wTp + wSl + wX) - 10);
      ctx.font = 'bold 10.5px ui-monospace, SFMono-Regular, monospace';
      drawSeg(bx, yE, wQty, mainCol, mainCol, `${isLong ? '+' : '-'}${pos.lots.toFixed(2)}`); bx += wQty;
      drawSeg(bx, yE, wPnl, '#131722', mainCol, `${pos.unrealized_pnl >= 0 ? '+' : ''}$${pos.unrealized_pnl.toFixed(2)}`, pnlCol); bx += wPnl;
      drawSeg(bx, yE, wTp, '#131722', '#089981', 'TP', '#089981');
      hitBoxes.push({ x: bx, y: yE - pillH / 2, w: wTp, h: pillH, kind: 'drag_tp', positionId: pos.position_id }); bx += wTp;
      drawSeg(bx, yE, wSl, '#131722', '#f23645', 'SL', '#f23645');
      hitBoxes.push({ x: bx, y: yE - pillH / 2, w: wSl, h: pillH, kind: 'drag_sl', positionId: pos.position_id }); bx += wSl;
      drawSeg(bx, yE, wX, '#1e222d', '#363c4e', 'X', '#d1d4dc');
      hitBoxes.push({ x: bx, y: yE - pillH / 2, w: wX, h: pillH, kind: 'close_pos', positionId: pos.position_id });

      const liveTp = activeDrag.mode === 'drag_tp' && activeDrag.positionId === pos.position_id ? activeDrag.price : pos.take_profit;
      const liveSl = activeDrag.mode === 'drag_sl' && activeDrag.positionId === pos.position_id ? activeDrag.price : pos.stop_loss;
      const rr = liveTp && liveSl && Math.abs(pos.entry_price - liveSl) > 0 ? (Math.abs(liveTp - pos.entry_price) / Math.abs(pos.entry_price - liveSl)).toFixed(2) : null;

      if (liveTp) {
        const yT = pxToY(liveTp, p, v), usd = calcProjectedUsd(pos, symbol, liveTp), pct = accountBalance > 0 ? (usd / accountBalance) * 100 : 0;
        ctx.save(); ctx.strokeStyle = '#089981'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(p.left, yT); ctx.lineTo(p.left + p.w, yT); ctx.stroke(); ctx.restore();
        const lbl = `TP ${usd >= 0 ? '+' : ''}$${usd.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)${rr ? ` R:R ${rr}` : ''}`;
        const tw = Math.max(160, lbl.length * 6.5 + 14), tx = Math.max(p.left + 8, p.left + p.w - tw - 34);
        drawSeg(tx, yT, tw, '#089981', '#089981', lbl, '#fff');
        hitBoxes.push({ x: tx, y: yT - pillH / 2, w: tw, h: pillH, kind: 'drag_tp', positionId: pos.position_id });
        drawSeg(tx + tw, yT, 22, '#131722', '#089981', 'X', '#089981');
        hitBoxes.push({ x: tx + tw, y: yT - pillH / 2, w: 22, h: pillH, kind: 'clear_tp', positionId: pos.position_id });
      }
      if (liveSl) {
        const yS = pxToY(liveSl, p, v), usd = calcProjectedUsd(pos, symbol, liveSl), pct = accountBalance > 0 ? (usd / accountBalance) * 100 : 0;
        ctx.save(); ctx.strokeStyle = '#f23645'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(p.left, yS); ctx.lineTo(p.left + p.w, yS); ctx.stroke(); ctx.restore();
        const lbl = `SL ${usd >= 0 ? '+' : ''}$${usd.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
        const sw = Math.max(150, lbl.length * 6.5 + 14), sx = Math.max(p.left + 8, p.left + p.w - sw - 34);
        drawSeg(sx, yS, sw, '#f23645', '#f23645', lbl, '#fff');
        hitBoxes.push({ x: sx, y: yS - pillH / 2, w: sw, h: pillH, kind: 'drag_sl', positionId: pos.position_id });
        drawSeg(sx + sw, yS, 22, '#131722', '#f23645', 'X', '#f23645');
        hitBoxes.push({ x: sx + sw, y: yS - pillH / 2, w: 22, h: pillH, kind: 'clear_sl', positionId: pos.position_id });
      }
    });

    drawings.forEach((d) => renderSingleDrawing(ctx, d, d.id === selectedId, candles, precision, p, v));
    if (activeDrag.mode === 'draw_new' && activeDrag.p1 && activeTool !== 'cursor') {
      renderSingleDrawing(ctx, { id: '__preview', instrument: symbol, tool_type: activeTool, p1: activeDrag.p1, p2: activeDrag.p2, color: '#60a5fa' }, false, candles, precision, p, v);
    }

    ctx.save(); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.font = '900 18px -apple-system, BlinkMacSystemFont, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('RD', p.left + 12, p.top + p.h - 18); ctx.restore();
  }
  ctx.restore();

  // Oscillator Sub-Pane (RSI, MACD, Stochastic, StochRSI, ATR, ADX, CCI, ROC, Momentum, OBV)
  const visibleOsc = indicators.filter((ind) => ind.visible !== false && ind.pane === 'oscillator');
  if (visibleOsc.length > 0 && p.oscH > 20 && candles.length > 0) {
    ctx.save();
    ctx.fillStyle = '#0e121a';
    ctx.fillRect(p.left, p.oscTop, p.w, p.oscH);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.left, p.oscTop + 0.5);
    ctx.lineTo(p.left + p.w + RIGHT_AXIS_W, p.oscTop + 0.5);
    ctx.stroke();

    const i0 = Math.max(0, Math.floor(v.startIdx) - 1);
    const i1 = Math.min(candles.length - 1, Math.ceil(v.endIdx) + 1);
    let oMin = Infinity;
    let oMax = -Infinity;
    visibleOsc.forEach((ind) => {
      Object.values(ind.series).forEach((pts) => {
        for (let i = i0; i <= i1; i++) {
          const val = pts[i]?.value;
          if (val !== null && val !== undefined && isFinite(val)) {
            if (val < oMin) oMin = val;
            if (val > oMax) oMax = val;
          }
        }
      });
    });
    if (!isFinite(oMin) || !isFinite(oMax)) {
      oMin = 0;
      oMax = 100;
    } else if (oMax === oMin) {
      oMin -= 1;
      oMax += 1;
    } else {
      const pad = (oMax - oMin) * 0.1;
      oMin -= pad;
      oMax += pad;
    }
    const oscY = (val: number) => p.oscTop + ((oMax - val) / Math.max(1e-9, oMax - oMin)) * p.oscH;

    ctx.beginPath();
    ctx.rect(p.left, p.oscTop, p.w, p.oscH);
    ctx.clip();

    const span = Math.max(1, v.endIdx - v.startIdx);
    const bw = Math.max(1.5, Math.min(18, (p.w / span) * 0.65));
    let oscColorIdx = 0;
    visibleOsc.forEach((ind) => {
      Object.entries(ind.series).forEach(([sKey, pts]) => {
        if (sKey === 'histogram') {
          const yZero = oscY(0);
          for (let i = i0; i <= i1; i++) {
            const val = pts[i]?.value;
            if (val === null || val === undefined) continue;
            const cx = Math.round(idxToX(i, p, v));
            const yVal = oscY(val);
            ctx.fillStyle = val >= 0 ? 'rgba(8,153,129,0.55)' : 'rgba(242,54,69,0.55)';
            ctx.fillRect(cx - bw / 2, Math.min(yZero, yVal), bw, Math.max(1, Math.abs(yVal - yZero)));
          }
        } else {
          ctx.strokeStyle = OVERLAY_COLORS[oscColorIdx++ % OVERLAY_COLORS.length];
          ctx.lineWidth = 1.35;
          ctx.beginPath();
          let started = false;
          for (let i = i0; i <= i1; i++) {
            const val = pts[i]?.value;
            if (val === null || val === undefined) {
              started = false;
              continue;
            }
            const cx = idxToX(i, p, v);
            const cy = oscY(val);
            if (!started) {
              ctx.moveTo(cx, cy);
              started = true;
            } else {
              ctx.lineTo(cx, cy);
            }
          }
          ctx.stroke();
        }
      });
    });

    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(visibleOsc.map((o) => o.name).join(' · '), p.left + 8, p.oscTop + 11);
    ctx.restore();

    ctx.fillStyle = '#7d8590';
    ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(oMax.toFixed(1), p.left + p.w + 7, p.oscTop + 10);
    ctx.fillText(oMin.toFixed(1), p.left + p.w + 7, p.oscTop + p.oscH - 8);
  }

  if (lastBar) {
    const yL = pxToY(lastBar.close, p, v);
    if (yL >= p.top && yL <= p.top + p.h) {
      ctx.fillStyle = lastBar.close >= lastBar.open ? '#089981' : '#f23645';
      ctx.fillRect(p.left + p.w + 2, yL - 10, RIGHT_AXIS_W - 4, 20);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = 'bold 11px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(lastBar.close.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision }), p.left + p.w + 7, yL);
    }
  }

  // Exact pixel-accurate crosshair + center mark dot + right price & bottom timestamp badges
  if (hover.inside && hover.zone === 'plot' && candles.length > 0) {
    const cx = Math.round(hover.x) + 0.5;
    const cy = Math.round(hover.y) + 0.5;
    const clampedIdx = Math.max(0, Math.min(candles.length - 1, hover.barIdx));
    ctx.save(); ctx.strokeStyle = 'rgba(203,213,225,0.42)'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(cx, p.top); ctx.lineTo(cx, p.ch - BOTTOM_AXIS_H); ctx.moveTo(p.left, cy); ctx.lineTo(p.left + p.w, cy); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#2962ff'; ctx.fillRect(p.left + p.w + 2, cy - 10, RIGHT_AXIS_W - 4, 20);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(yToPx(cy, p, v).toFixed(precision), p.left + p.w + 7, cy);

    const tStr = new Date(candles[clampedIdx].time * 1000).toISOString().slice(5, 16).replace('T', ' ');
    const tw = 86, bx = Math.max(p.left, Math.min(p.left + p.w - tw, cx - tw / 2));
    ctx.fillStyle = '#2962ff'; ctx.fillRect(bx, p.ch - BOTTOM_AXIS_H + 2, tw, BOTTOM_AXIS_H - 4);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(tStr, bx + tw / 2, p.ch - BOTTOM_AXIS_H / 2);
  }

  return hitBoxes;
}
