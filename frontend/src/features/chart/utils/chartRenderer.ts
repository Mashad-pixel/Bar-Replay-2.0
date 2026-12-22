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
  cutMode?: boolean;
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
  const { ctx, p, v, candles, indicators, chartType, precision, positions, symbol, drawings, selectedId, activeTool, activeDrag, hover, cutMode = false } = args;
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

  const visStartIdx = Math.max(0, Math.min(candles.length - 1, Math.floor(v.startIdx)));
  const visEndIdx = Math.max(0, Math.min(candles.length - 1, Math.ceil(v.endIdx)));
  const visSpanSec = candles.length > 1 ? Math.abs(candles[visEndIdx].time - candles[visStartIdx].time) : 0;

  // Time-axis labels: only as many as fit without touching each other, and a shorter format on narrow charts.
  const LABEL_GAP = 22;
  const fullFmt = (iso: string) => (visSpanSec > 45 * 86400 ? iso.slice(0, 10) : iso.slice(2, 16).replace('T', ' '));
  const shortFmt = (iso: string) => (visSpanSec > 45 * 86400 ? iso.slice(5, 10) : iso.slice(5, 16).replace('T', ' '));
  const sampleIso = candles.length > 0 ? new Date(candles[Math.max(0, Math.min(candles.length - 1, visEndIdx))].time * 1000).toISOString() : '';
  const fitTicks = (fmt: (iso: string) => string) => {
    if (!sampleIso) return 0;
    const w = ctx.measureText(fmt(sampleIso)).width;
    return Math.max(0, Math.min(5, Math.floor(p.w / (w + LABEL_GAP)) - 1));
  };
  let fmtLabel = fullFmt;
  let tickCount = fitTicks(fullFmt);
  if (tickCount < 3) {
    const shortTicks = fitTicks(shortFmt);
    if (shortTicks > tickCount) { fmtLabel = shortFmt; tickCount = shortTicks; }
  }

  for (let i = 1; i <= tickCount; i++) {
    const px = Math.round(p.left + (p.w * i) / (tickCount + 1)) + 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.beginPath(); ctx.moveTo(px, p.top); ctx.lineTo(px, p.ch - BOTTOM_AXIS_H); ctx.stroke();
    const idx = Math.round(xToIdx(px, p, v));
    if (idx >= 0 && idx < candles.length) {
      ctx.fillStyle = '#7d8590'; ctx.textAlign = 'center';
      const iso = new Date(candles[idx].time * 1000).toISOString();
      ctx.fillText(fmtLabel(iso), px, p.ch - BOTTOM_AXIS_H / 2);
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(p.left, p.top, p.w, p.h);
  ctx.clip();

  if (candles.length > 0) {
    const span = Math.max(1, v.endIdx - v.startIdx);
    const bw = Math.max(1, Math.min(20, (p.w / span) * 0.72));
    const i0 = Math.max(0, Math.floor(v.startIdx) - 1);
    const i1 = Math.min(candles.length - 1, Math.ceil(v.endIdx) + 1);
    const countVis = i1 - i0 + 1;
    const stepStride = countVis > p.w * 2 ? Math.max(1, Math.floor(countVis / Math.max(200, Math.floor(p.w * 1.2)))) : 1;

    // Shaded TP/SL zones
    positions.filter((pos) => pos.symbol === symbol).forEach((pos) => {
      const yE = pxToY(pos.entry_price, p, v);
      const lTp = activeDrag.mode === 'drag_tp' && activeDrag.positionId === pos.position_id ? activeDrag.price : pos.take_profit;
      const lSl = activeDrag.mode === 'drag_sl' && activeDrag.positionId === pos.position_id ? activeDrag.price : pos.stop_loss;
      if (lTp) { ctx.fillStyle = 'rgba(8,153,129,0.09)'; ctx.fillRect(p.left, Math.min(yE, pxToY(lTp, p, v)), p.w, Math.abs(pxToY(lTp, p, v) - yE)); }
      if (lSl) { ctx.fillStyle = 'rgba(242,54,69,0.09)'; ctx.fillRect(p.left, Math.min(yE, pxToY(lSl, p, v)), p.w, Math.abs(pxToY(lSl, p, v) - yE)); }
    });

    // Volume bars (decimated smoothly when zoomed out across thousands of bars)
    let maxV = 0;
    for (let i = i0; i <= i1; i += stepStride) {
      let vSum = 0;
      const bEnd = Math.min(i1, i + stepStride - 1);
      for (let k = i; k <= bEnd; k++) vSum += candles[k].volume || 0;
      maxV = Math.max(maxV, vSum);
    }
    if (maxV > 0) {
      const vbw = Math.max(1, bw * stepStride);
      for (let i = i0; i <= i1; i += stepStride) {
        const bEnd = Math.min(i1, i + stepStride - 1);
        let vol = 0;
        for (let k = i; k <= bEnd; k++) vol += candles[k].volume || 0;
        if (vol <= 0) continue;
        const vh = (vol / maxV) * (p.h * 0.22);
        const cx = Math.round(idxToX(Math.floor((i + bEnd) / 2), p, v));
        ctx.fillStyle = candles[bEnd].close >= candles[i].open ? 'rgba(8,153,129,0.28)' : 'rgba(242,54,69,0.28)';
        ctx.fillRect(cx - vbw / 2, p.top + p.h - vh, vbw, vh);
      }
    }

    // Price series (exact per-candle when zoomed in; envelope-decimated at 60 FPS when zoomed across 3 years)
    if (chartType === 'LINE' || chartType === 'AREA') {
      ctx.beginPath();
      let firstPt = true;
      for (let i = i0; i <= i1; i += stepStride) {
        const bEnd = Math.min(i1, i + stepStride - 1);
        const cx = idxToX(bEnd, p, v), cy = pxToY(candles[bEnd].close, p, v);
        if (firstPt) { ctx.moveTo(cx, cy); firstPt = false; } else ctx.lineTo(cx, cy);
      }
      ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 1.8; ctx.stroke();
      if (chartType === 'AREA') {
        ctx.lineTo(idxToX(i1, p, v), p.top + p.h); ctx.lineTo(idxToX(i0, p, v), p.top + p.h);
        ctx.closePath(); ctx.fillStyle = 'rgba(41,98,255,0.16)'; ctx.fill();
      }
    } else {
      const cbw = Math.max(1, Math.min(20, bw * stepStride));
      for (let i = i0; i <= i1; i += stepStride) {
        const bEnd = Math.min(i1, i + stepStride - 1);
        const oVal = candles[i].open;
        const cVal = candles[bEnd].close;
        let hVal = candles[i].high;
        let lVal = candles[i].low;
        for (let k = i + 1; k <= bEnd; k++) {
          if (candles[k].high > hVal) hVal = candles[k].high;
          if (candles[k].low < lVal) lVal = candles[k].low;
        }
        const cx = Math.round(idxToX(Math.floor((i + bEnd) / 2), p, v)) + 0.5;
        const up = cVal >= oVal;
        const col = up ? '#089981' : '#f23645';
        const yH = pxToY(hVal, p, v), yL = pxToY(lVal, p, v), yO = pxToY(oVal, p, v), yC = pxToY(cVal, p, v);
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
        if (chartType === 'OHLC') {
          ctx.beginPath(); ctx.moveTo(cx, yH); ctx.lineTo(cx, yL); ctx.moveTo(cx - cbw / 2, yO); ctx.lineTo(cx, yO); ctx.moveTo(cx, yC); ctx.lineTo(cx + cbw / 2, yC); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.moveTo(cx, yH); ctx.lineTo(cx, yL); ctx.stroke();
          const ty = Math.min(yO, yC), bh = Math.max(1.2, Math.abs(yC - yO));
          if (chartType === 'HOLLOW' && up) ctx.strokeRect(cx - cbw / 2, ty, cbw, bh); else ctx.fillRect(cx - cbw / 2, ty, cbw, bh);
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
        for (let i = i0; i <= i1; i += stepStride) {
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
      const r = 5, top = y - pillH / 2;
      ctx.beginPath(); ctx.moveTo(x + r, top); ctx.arcTo(x + w, top, x + w, top + pillH, r); ctx.arcTo(x + w, top + pillH, x, top + pillH, r); ctx.arcTo(x, top + pillH, x, top, r); ctx.arcTo(x, top, x + w, top, r); ctx.closePath();
      ctx.fillStyle = bg; ctx.fill();
      ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke();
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

      if (liveTp) {
        const yT = pxToY(liveTp, p, v), usd = calcProjectedUsd(pos, symbol, liveTp);
        ctx.save(); ctx.strokeStyle = '#089981'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(p.left, yT); ctx.lineTo(p.left + p.w, yT); ctx.stroke(); ctx.restore();
        const lbl = `TP ${usd >= 0 ? '+' : ''}$${usd.toFixed(2)}`;
        const tw = Math.max(112, lbl.length * 6.5 + 14), tx = Math.max(p.left + 8, p.left + p.w - tw - 34);
        drawSeg(tx, yT, tw, '#089981', '#089981', lbl, '#fff');
        hitBoxes.push({ x: tx, y: yT - pillH / 2, w: tw, h: pillH, kind: 'drag_tp', positionId: pos.position_id });
        drawSeg(tx + tw, yT, 22, '#131722', '#089981', 'X', '#089981');
        hitBoxes.push({ x: tx + tw, y: yT - pillH / 2, w: 22, h: pillH, kind: 'clear_tp', positionId: pos.position_id });
      }
      if (liveSl) {
        const yS = pxToY(liveSl, p, v), usd = calcProjectedUsd(pos, symbol, liveSl);
        ctx.save(); ctx.strokeStyle = '#f23645'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(p.left, yS); ctx.lineTo(p.left + p.w, yS); ctx.stroke(); ctx.restore();
        const lbl = `SL ${usd >= 0 ? '+' : ''}$${usd.toFixed(2)}`;
        const sw = Math.max(112, lbl.length * 6.5 + 14), sx = Math.max(p.left + 8, p.left + p.w - sw - 34);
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

    // Per-indicator vertical range normalization when multiple oscillators with different units
    // (e.g. RSI 0-100, ADX 0-60, ATR 0.0008 or 12.5) are active together so none flattens the others.
    const perIndBounds = visibleOsc.map((ind) => {
      let imin = Infinity;
      let imax = -Infinity;
      let latestVal: number | null = null;
      Object.values(ind.series).forEach((pts) => {
        for (let i = i0; i <= i1; i++) {
          const val = pts[i]?.value;
          if (val !== null && val !== undefined && isFinite(val)) {
            if (val < imin) imin = val;
            if (val > imax) imax = val;
            latestVal = Number(val);
          }
        }
      });
      if (!isFinite(imin) || !isFinite(imax)) {
        imin = 0;
        imax = 100;
      } else if (imax === imin) {
        imin -= 1;
        imax += 1;
      } else {
        const pad = (imax - imin) * 0.12;
        imin -= pad;
        imax += pad;
      }
      return { imin, imax, latestVal: latestVal as number | null };
    });

    const primaryMin = perIndBounds[0].imin;
    const primaryMax = perIndBounds[0].imax;

    ctx.beginPath();
    ctx.rect(p.left, p.oscTop, p.w, p.oscH);
    ctx.clip();

    const oscCountVis = i1 - i0 + 1;
    const oscStride = oscCountVis > p.w * 2 ? Math.max(1, Math.floor(oscCountVis / Math.max(200, Math.floor(p.w * 1.2)))) : 1;
    const span = Math.max(1, v.endIdx - v.startIdx);
    const bw = Math.max(1, Math.min(18, (p.w / span) * 0.65 * oscStride));
    let oscColorIdx = 0;
    const legendParts: { text: string; color: string }[] = [];

    visibleOsc.forEach((ind, indIdx) => {
      const { imin, imax, latestVal } = perIndBounds[indIdx];
      const oscY = (val: number) => p.oscTop + ((imax - val) / Math.max(1e-9, imax - imin)) * p.oscH;
      let firstColor = OVERLAY_COLORS[oscColorIdx % OVERLAY_COLORS.length];

      Object.entries(ind.series).forEach(([sKey, pts]) => {
        if (sKey === 'histogram') {
          const yZero = oscY(0);
          for (let i = i0; i <= i1; i += oscStride) {
            const val = pts[i]?.value;
            if (val === null || val === undefined) continue;
            const cx = Math.round(idxToX(i, p, v));
            const yVal = oscY(val);
            ctx.fillStyle = val >= 0 ? 'rgba(8,153,129,0.55)' : 'rgba(242,54,69,0.55)';
            ctx.fillRect(cx - bw / 2, Math.min(yZero, yVal), bw, Math.max(1, Math.abs(yVal - yZero)));
          }
        } else {
          const col = OVERLAY_COLORS[oscColorIdx++ % OVERLAY_COLORS.length];
          if (!legendParts.some((l) => l.text.startsWith(ind.name))) firstColor = col;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.35;
          ctx.beginPath();
          let started = false;
          for (let i = i0; i <= i1; i += oscStride) {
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

      const pLabel = ind.params?.period ? `(${ind.params.period})` : '';
      const vLabel = latestVal !== null ? ` ${Math.abs(latestVal) < 1 ? latestVal.toFixed(4) : latestVal.toFixed(2)}` : '';
      legendParts.push({ text: `${ind.name}${pLabel}${vLabel}`, color: firstColor });
    });

    ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    let lx = p.left + 8;
    legendParts.forEach((lp) => {
      ctx.fillStyle = lp.color;
      ctx.fillText(lp.text, lx, p.oscTop + 11);
      lx += ctx.measureText(lp.text).width + 12;
    });
    ctx.restore();

    ctx.fillStyle = '#7d8590';
    ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(Math.abs(primaryMax) < 1 ? primaryMax.toFixed(4) : primaryMax.toFixed(1), p.left + p.w + 7, p.oscTop + 10);
    ctx.fillText(Math.abs(primaryMin) < 1 ? primaryMin.toFixed(4) : primaryMin.toFixed(1), p.left + p.w + 7, p.oscTop + p.oscH - 8);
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

  // Bar Replay cut preview: blue cut line snapped to the candle under the cursor, scissors marker,
  // dimmed future candles, and a blue timestamp on the time axis. Clicking here starts the replay.
  if (cutMode && hover.inside && hover.zone === 'plot' && candles.length > 0) {
    const cIdx = Math.max(0, Math.min(candles.length - 1, Math.round(xToIdx(hover.x, p, v))));
    const cx = Math.round(idxToX(cIdx, p, v)) + 0.5;
    const plotRight = p.left + p.w;
    ctx.save();
    ctx.fillStyle = 'rgba(12,15,20,0.55)';
    ctx.fillRect(cx, p.top, Math.max(0, plotRight - cx), p.h);
    ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 1.5; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(cx, p.top); ctx.lineTo(cx, p.ch - BOTTOM_AXIS_H); ctx.stroke();
    const sy = p.top + 12;
    ctx.beginPath(); ctx.arc(cx, sy, 9, 0, Math.PI * 2); ctx.fillStyle = '#2962ff'; ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(cx - 4, sy - 4); ctx.lineTo(cx + 4, sy + 4); ctx.moveTo(cx + 4, sy - 4); ctx.lineTo(cx - 4, sy + 4); ctx.stroke();
    ctx.restore();

    const tStr = new Date(candles[cIdx].time * 1000).toISOString().slice(0, 16).replace('T', ' ');
    const tw = 114, bx = Math.max(p.left, Math.min(p.left + p.w - tw, cx - tw / 2));
    ctx.fillStyle = '#2962ff'; ctx.fillRect(bx, p.ch - BOTTOM_AXIS_H + 2, tw, BOTTOM_AXIS_H - 4);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(tStr, bx + tw / 2, p.ch - BOTTOM_AXIS_H / 2);
  }

  // Exact pixel-accurate crosshair + center mark dot + right price & bottom timestamp badges
  if (!cutMode && hover.inside && hover.zone === 'plot' && candles.length > 0) {
    const cx = Math.round(hover.x) + 0.5;
    const cy = Math.round(hover.y) + 0.5;
    const clampedIdx = Math.max(0, Math.min(candles.length - 1, hover.barIdx));
    ctx.save(); ctx.strokeStyle = 'rgba(203,213,225,0.42)'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(cx, p.top); ctx.lineTo(cx, p.ch - BOTTOM_AXIS_H); ctx.moveTo(p.left, cy); ctx.lineTo(p.left + p.w, cy); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#2962ff'; ctx.fillRect(p.left + p.w + 2, cy - 10, RIGHT_AXIS_W - 4, 20);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(yToPx(cy, p, v).toFixed(precision), p.left + p.w + 7, cy);

    const tStr = new Date(candles[clampedIdx].time * 1000).toISOString().slice(0, 16).replace('T', ' ');
    const tw = 114, bx = Math.max(p.left, Math.min(p.left + p.w - tw, cx - tw / 2));
    ctx.fillStyle = '#2962ff'; ctx.fillRect(bx, p.ch - BOTTOM_AXIS_H + 2, tw, BOTTOM_AXIS_H - 4);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(tStr, bx + tw / 2, p.ch - BOTTOM_AXIS_H / 2);
  }

  return hitBoxes;
}
