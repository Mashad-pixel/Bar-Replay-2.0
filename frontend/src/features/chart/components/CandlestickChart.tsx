import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ChevronsRight, Eye, EyeOff, Lock, Trash2, Unlock } from 'lucide-react';
import { Candle, ChartDrawing, ChartType, DrawingTool, IndicatorOutput, OpenPosition } from '../../../types/simulator';
import {
  BOTTOM_AXIS_H, ChartView, PAD_LEFT, PAD_TOP, PlotRect, RIGHT_AXIS_W,
  computeAutoYRange, idxToTime, timeToIdx, xToIdx, yToPx,
} from '../utils/chartMath';
import { hitTestDrawing } from '../utils/drawingsRenderer';
import { PillHitBox, renderChartCanvas } from '../utils/chartRenderer';
import { ReviewOverlay, drawReviewOverlay, overlayPrices } from '../utils/reviewOverlay';
import { drawExternalCrosshair } from '../utils/syncOverlay';

interface Props {
  candles: Candle[];
  indicators: IndicatorOutput[];
  chartType: ChartType;
  precision: number;
  positions: OpenPosition[];
  symbol: string;
  timeframeLabel: string;
  accountBalance: number;
  cutMode: boolean;
  activeTool: DrawingTool;
  drawings: ChartDrawing[];
  compact?: boolean;
  onSelectStartBar: (ts: number) => void;
  onAddDrawing: (d: ChartDrawing) => void;
  onUpdateDrawing: (d: ChartDrawing) => void;
  hasOlder?: boolean;
  onNeedOlder?: () => void;
  onDeleteDrawing: (id: string) => void;
  onModifyPosition?: (posId: string, body: { stop_loss?: number; take_profit?: number; clear_stop_loss?: boolean; clear_take_profit?: boolean }) => void;
  onClosePosition?: (posId: string) => void;
  onExecuteFromTool?: (direction: 'LONG' | 'SHORT', stopLoss: number, takeProfit: number) => void;
  /** Read-only trade review (Bar Replay of a backtest trade). Draws entry, exit, stop and target. */
  reviewOverlay?: ReviewOverlay | null;
  /** Synchronization hooks used by the multi-chart workspace. Single-chart mode leaves them unset. */
  onHoverTime?: (ts: number | null) => void;
  onViewRange?: (range: { fromTs: number; toTs: number }) => void;
}

/** Imperative controls a workspace uses to keep several charts in step. */
export interface CandlestickChartHandle {
  setExternalCrosshair(ts: number | null): void;
  applyTimeRange(range: { fromTs: number; toTs: number }, mode: { zoom: boolean; pan: boolean }): void;
  resetView(): void;
}

const DRAW_PALETTE = ['#2962ff', '#089981', '#f23645', '#f59e0b', '#a855f7', '#d1d4dc'];

export const CandlestickChart = forwardRef<CandlestickChartHandle, Props>(({
  candles, indicators, chartType, precision, positions, symbol, timeframeLabel, accountBalance,
  cutMode, activeTool, drawings, compact = false,
  onSelectStartBar, hasOlder = false, onNeedOlder, onAddDrawing, onUpdateDrawing, onDeleteDrawing, onModifyPosition, onClosePosition, onExecuteFromTool,
  reviewOverlay = null, onHoverTime, onViewRange,
}, forwardedRef) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<ChartView>({ startIdx: 0, endIdx: 90, priceMin: 0, priceMax: 100, autoY: true, sym: '' });
  const olderRef = useRef({ hasOlder, onNeedOlder });
  olderRef.current = { hasOlder, onNeedOlder };
  const dragRef = useRef<any>({ mode: 'none' });
  const hitBoxesRef = useRef<PillHitBox[]>([]);
  const hoverRef = useRef({ x: 0, y: 0, inside: false, zone: 'plot' as 'plot' | 'priceAxis' | 'timeAxis', barIdx: -1 });
  const [cursor, setCursor] = useState('grab');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showSnapBtn, setShowSnapBtn] = useState(false);
  const externalTsRef = useRef<number | null>(null);
  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const lastRangeRef = useRef('');
  const lastHoverRef = useRef<number | null>(null);
  const hoverCbRef = useRef({ onHoverTime, onViewRange });
  hoverCbRef.current = { onHoverTime, onViewRange };

  const visibleOsc = indicators.filter((ind) => ind.visible !== false && ind.pane === 'oscillator');
  const oscHeight = visibleOsc.length > 0 ? (compact ? 68 : 98) : 0;

  const getPlot = useCallback((): PlotRect => {
    const el = wrapRef.current;
    const cw = Math.max(el?.clientWidth || 420, 260);
    const ch = Math.max(el?.clientHeight || 420, 220);
    const mainH = Math.max(110, ch - PAD_TOP - BOTTOM_AXIS_H - oscHeight);
    return { cw, ch, left: PAD_LEFT, top: PAD_TOP, w: Math.max(120, cw - PAD_LEFT - RIGHT_AXIS_W), h: mainH, oscTop: PAD_TOP + mainH + 2, oscH: Math.max(0, oscHeight - 4) };
  }, [oscHeight]);

  const drawNow = useCallback(() => {
    // Near the start of the loaded candles: ask for the next older chunk (App guards against repeats).
    if (olderRef.current.hasOlder && viewRef.current.startIdx < 40) setTimeout(() => olderRef.current.onNeedOlder?.(), 0);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const p = getPlot();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(p.cw * dpr) || canvas.height !== Math.round(p.ch * dpr)) {
      canvas.width = Math.round(p.cw * dpr);
      canvas.height = Math.round(p.ch * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const v = viewRef.current;
    const liveDrawings = (dragRef.current.mode === 'move_drw' || dragRef.current.mode === 'resize_drw') && dragRef.current.current
      ? drawings.map((x) => (x.id === dragRef.current.current.id ? dragRef.current.current : x))
      : drawings;
    if (v.autoY) computeAutoYRange(candles, positions, symbol, v);
    if (v.autoY && reviewOverlay) {
      const extra = overlayPrices(reviewOverlay);
      if (extra.length) {
        const pad = (Math.max(...extra) - Math.min(...extra)) * 0.08 || 1;
        v.priceMin = Math.min(v.priceMin, Math.min(...extra) - pad);
        v.priceMax = Math.max(v.priceMax, Math.max(...extra) + pad);
      }
    }
    setShowSnapBtn(candles.length > 0 && v.endIdx < candles.length - 4);
    hitBoxesRef.current = renderChartCanvas({
      cutMode, ctx, p, v, candles, indicators, chartType, precision, positions, symbol,
      accountBalance, drawings: liveDrawings, selectedId, activeTool, activeDrag: dragRef.current, hover: hoverRef.current,
    });
    if (!(hoverRef.current.inside && hoverRef.current.zone === 'plot')) drawExternalCrosshair(ctx, p, v, candles, externalTsRef.current);
    if (reviewOverlay) drawReviewOverlay(ctx, p, v, candles, reviewOverlay, precision);
  }, [candles, indicators, chartType, precision, positions, symbol, accountBalance, drawings, selectedId, activeTool, getPlot, cutMode, reviewOverlay]);
  const rafRef = useRef(0);
  const draw = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => { rafRef.current = 0; drawNow(); });
  }, [drawNow]);

  // Reports the visible time span to the workspace. Called only after a user gesture, never from a redraw,
  // so a chart that adopted another chart's range does not echo it back.
  const emitViewRange = useCallback(() => {
    const c = candlesRef.current;
    const cb = hoverCbRef.current.onViewRange;
    if (!cb || c.length === 0) return;
    const v = viewRef.current;
    const fromTs = idxToTime(c, v.startIdx);
    const toTs = idxToTime(c, v.endIdx);
    const key = `${fromTs}:${toTs}`;
    if (key === lastRangeRef.current) return;
    lastRangeRef.current = key;
    cb({ fromTs, toTs });
  }, []);

  useEffect(() => {
    if (!candles.length) return;
    const v = viewRef.current;
    const prevLen = (v as any).prevLen || 0;
    const prevTf = (v as any).tf || '';
    if (v.sym !== symbol || prevTf !== timeframeLabel) {
      v.sym = symbol;
      (v as any).tf = timeframeLabel;
      const show = Math.min(candles.length, 100);
      const rightPad = Math.max(28, Math.round(show * 0.35));
      v.startIdx = Math.max(0, candles.length - show);
      v.endIdx = candles.length + rightPad;
      v.autoY = true;
    } else if (prevLen > 0 && candles.length > prevLen && candles[0].time < ((v as any).firstTime ?? Infinity)) {
      // Older candles were prepended on the left: shift indices by +k so the visible candles do not move a single pixel.
      const k = candles.length - prevLen;
      v.startIdx += k;
      v.endIdx += k;
    } else if (prevLen > 0 && candles.length < prevLen && candles.length - 1 < v.startIdx) {
      // User cut/jumped replay back before the left edge of the current screen: bring the cut candle into view
      // while keeping their zoom span and leaving open room on the right for new candles to move into.
      const span = Math.max(20, v.endIdx - v.startIdx);
      const rightPad = Math.max(15, Math.round(span * 0.35));
      v.endIdx = candles.length + rightPad;
      v.startIdx = v.endIdx - span;
    }
    // IMPORTANT: When new candles load during Play / Step Forward, do NOT jump or reset v.startIdx / v.endIdx!
    // The camera stays stationary so the candles move naturally across the chart and the user pans only when they want.
    (v as any).prevLen = candles.length;
    (v as any).firstTime = candles[0]?.time;
    draw();
  }, [candles, symbol, timeframeLabel, draw]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!candles.length) return;
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const p = getPlot(), v = viewRef.current;
      if (mx >= p.left + p.w) {
        v.autoY = false;
        const f = e.deltaY < 0 ? 0.85 : 1.18, mid = (v.priceMin + v.priceMax) / 2, half = ((v.priceMax - v.priceMin) / 2) * f;
        v.priceMin = mid - half; v.priceMax = mid + half;
      } else {
        const span = v.endIdx - v.startIdx, f = e.deltaY < 0 ? 0.82 : 1.22;
        const next = Math.max(8, Math.min(Math.max(candles.length * 1.4, 200), span * f));
        const ratio = Math.max(0.05, Math.min(0.95, (mx - p.left) / p.w)), anchor = v.startIdx + span * ratio;
        v.startIdx = anchor - next * ratio; v.endIdx = anchor + next * (1 - ratio);
      }
      draw();
      emitViewRange();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', onWheel); };
  }, [candles.length, getPlot, draw, emitViewRange]);

  const findPillHit = (x: number, y: number) => hitBoxesRef.current.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const p = getPlot(), v = viewRef.current;

    const pill = findPillHit(x, y);
    if (pill) {
      if (pill.kind === 'clear_tp') { onModifyPosition?.(pill.positionId, { clear_take_profit: true }); return; }
      if (pill.kind === 'clear_sl') { onModifyPosition?.(pill.positionId, { clear_stop_loss: true }); return; }
      if (pill.kind === 'close_pos') { onClosePosition?.(pill.positionId); return; }
      dragRef.current = { mode: pill.kind, positionId: pill.positionId, price: yToPx(y, p, v) };
      setCursor('ns-resize'); draw(); return;
    }

    if (x >= p.left + p.w) { v.autoY = false; dragRef.current = { mode: 'priceAxis', sy: y, pMin: v.priceMin, pMax: v.priceMax }; return; }
    if (y >= p.ch - BOTTOM_AXIS_H) { dragRef.current = { mode: 'timeAxis', sx: x, sIdx: v.startIdx, eIdx: v.endIdx }; return; }
    if (cutMode && candles.length) { onSelectStartBar(candles[Math.max(0, Math.min(candles.length - 1, Math.round(xToIdx(x, p, v))))].time); return; }

    if (activeTool !== 'cursor' && candles.length) {
      const p1 = { time: idxToTime(candles, xToIdx(x, p, v)), price: Number(yToPx(y, p, v).toFixed(precision)) };
      if (activeTool === 'hline' || activeTool === 'vline' || activeTool === 'text') {
        const label = activeTool === 'text' ? window.prompt('Annotation text:', 'Key Level') || 'Note' : undefined;
        const created: ChartDrawing = { id: `DRW-${Date.now()}`, instrument: symbol, tool_type: activeTool, p1, color: '#2962ff', lineWidth: 1.7, label };
        onAddDrawing(created); setSelectedId(created.id); return;
      }
      dragRef.current = { mode: 'draw_new', p1, p2: p1 }; draw(); return;
    }

    const hitDrw = hitTestDrawing(x, y, drawings, candles, p, v);
    if (hitDrw) {
      setSelectedId(hitDrw.drawing.id);
      if (!hitDrw.drawing.locked) {
        dragRef.current = {
          mode: hitDrw.handle === 'body' ? 'move_drw' : 'resize_drw',
          handle: hitDrw.handle, orig: JSON.parse(JSON.stringify(hitDrw.drawing)),
          startIdx: xToIdx(x, p, v), startPrice: yToPx(y, p, v), current: JSON.parse(JSON.stringify(hitDrw.drawing)),
        };
        setCursor('move');
      }
      draw(); return;
    }

    setSelectedId(null);
    dragRef.current = { mode: 'pan2d', sx: x, sy: y, sIdx: v.startIdx, eIdx: v.endIdx, pMin: v.priceMin, pMax: v.priceMax };
    setCursor('grabbing');
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const p = getPlot(), v = viewRef.current;
    const zone = x >= p.left + p.w ? 'priceAxis' : y >= p.ch - BOTTOM_AXIS_H ? 'timeAxis' : 'plot';
    hoverRef.current = { x, y, inside: true, zone, barIdx: Math.round(xToIdx(x, p, v)) };
    const hoverTs = zone === 'plot' && candles.length ? candles[Math.max(0, Math.min(candles.length - 1, hoverRef.current.barIdx))].time : null;
    if (hoverTs !== lastHoverRef.current) {
      lastHoverRef.current = hoverTs;
      hoverCbRef.current.onHoverTime?.(hoverTs);
    }
    const d = dragRef.current;

    if (d.mode === 'none') {
      const pill = findPillHit(x, y);
      if (pill) setCursor(pill.kind.startsWith('drag_') ? 'ns-resize' : 'pointer');
      else if (zone === 'priceAxis') setCursor('ns-resize');
      else if (zone === 'timeAxis') setCursor('ew-resize');
      else if (cutMode || activeTool !== 'cursor') setCursor('crosshair');
      else setCursor(hitTestDrawing(x, y, drawings, candles, p, v) ? 'move' : 'grab');
      draw(); return;
    }

    if (d.mode === 'drag_tp' || d.mode === 'drag_sl') d.price = Number(yToPx(y, p, v).toFixed(precision));
    else if (d.mode === 'priceAxis') {
      const f = Math.exp((y - d.sy) * 0.008), mid = (d.pMin + d.pMax) / 2, half = Math.max(1e-6, ((d.pMax - d.pMin) / 2) * f);
      v.priceMin = mid - half; v.priceMax = mid + half;
    } else if (d.mode === 'timeAxis') {
      const f = Math.exp(-(x - d.sx) * 0.008), next = Math.max(8, Math.min(Math.max(candles.length * 1.4, 200), (d.eIdx - d.sIdx) * f)), mid = (d.sIdx + d.eIdx) / 2;
      v.startIdx = mid - next / 2; v.endIdx = mid + next / 2;
    } else if (d.mode === 'draw_new' && candles.length) {
      if (x > p.left + p.w - 24) { v.startIdx += 1; v.endIdx += 1; }  // edge scroll: keep the box end visible
      d.p2 = { time: idxToTime(candles, xToIdx(x, p, v)), price: Number(yToPx(y, p, v).toFixed(precision)) };
    } else if (d.mode === 'move_drw' && candles.length) {
      const dIdx = Math.round(xToIdx(x, p, v) - d.startIdx), dPx = yToPx(y, p, v) - d.startPrice;
      const next: ChartDrawing = JSON.parse(JSON.stringify(d.orig));
      next.p1 = { time: idxToTime(candles, timeToIdx(candles, d.orig.p1.time) + dIdx), price: Number((d.orig.p1.price + dPx).toFixed(precision)) };
      if (d.orig.p2) next.p2 = { time: idxToTime(candles, timeToIdx(candles, d.orig.p2.time) + dIdx), price: Number((d.orig.p2.price + dPx).toFixed(precision)) };
      if (d.orig.tpPrice !== undefined) next.tpPrice = Number((d.orig.tpPrice + dPx).toFixed(precision));
      if (d.orig.slPrice !== undefined) next.slPrice = Number((d.orig.slPrice + dPx).toFixed(precision));
      d.current = next;
    } else if (d.mode === 'resize_drw' && candles.length) {
      if (x > p.left + p.w - 24) { v.startIdx += 1; v.endIdx += 1; }  // edge scroll while stretching a box
      const next: ChartDrawing = JSON.parse(JSON.stringify(d.current));
      const pt = { time: idxToTime(candles, xToIdx(x, p, v)), price: Number(yToPx(y, p, v).toFixed(precision)) };
      if (d.handle === 'tp') next.tpPrice = pt.price;
      else if (d.handle === 'sl') next.slPrice = pt.price;
      else if (d.handle === 'entry') next.p1 = { ...next.p1, price: pt.price };
      else if (d.handle === 'tl' && next.p2) { next.p1 = { time: pt.time, price: Math.max(pt.price, next.p2.price) }; next.p2 = { time: next.p2.time, price: Math.min(pt.price, next.p2.price) }; }
      else if (d.handle === 'tr' && next.p2) { next.p2 = { time: pt.time, price: next.p2.price }; next.p1 = { time: next.p1.time, price: pt.price }; }
      else if (d.handle === 'bl' && next.p2) { next.p1 = { time: pt.time, price: next.p1.price }; next.p2 = { time: next.p2.time, price: pt.price }; }
      else if (d.handle === 'br' || d.handle === 'p2') next.p2 = pt;
      else next.p1 = pt;
      d.current = next;
    } else if (d.mode === 'pan2d') {
      const dx = x - d.sx, dy = y - d.sy, dBars = (dx / p.w) * (d.eIdx - d.sIdx);
      v.startIdx = d.sIdx - dBars; v.endIdx = d.eIdx - dBars;
      if (Math.abs(dy) > 3) {
        v.autoY = false;
        const dPx = (dy / p.h) * (d.pMax - d.pMin);
        v.priceMin = d.pMin + dPx; v.priceMax = d.pMax + dPx;
      }
    }
    if (d.mode === 'pan2d' || d.mode === 'timeAxis') emitViewRange();
    draw();
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    if (d.mode === 'drag_tp' && d.positionId && d.price > 0) onModifyPosition?.(d.positionId, { take_profit: d.price });
    else if (d.mode === 'drag_sl' && d.positionId && d.price > 0) onModifyPosition?.(d.positionId, { stop_loss: d.price });
    else if ((d.mode === 'move_drw' || d.mode === 'resize_drw') && d.current) onUpdateDrawing(d.current);
    else if (d.mode === 'draw_new' && d.p1 && d.p2 && activeTool !== 'cursor') {
      const isPos = activeTool === 'long_pos' || activeTool === 'short_pos', isL = activeTool === 'long_pos';
      const dist = Math.max(Math.abs(d.p2.price - d.p1.price), d.p1.price * 0.004);
      const created: ChartDrawing = {
        id: `DRW-${Date.now()}`, instrument: symbol, tool_type: activeTool, p1: d.p1, p2: d.p2,
        tpPrice: isPos ? Number((isL ? d.p1.price + dist : d.p1.price - dist).toFixed(precision)) : undefined,
        slPrice: isPos ? Number((isL ? d.p1.price - dist * 0.5 : d.p1.price + dist * 0.5).toFixed(precision)) : undefined,
        color: '#2962ff', lineWidth: 1.7,
      };
      onAddDrawing(created); setSelectedId(created.id);
    }
    dragRef.current = { mode: 'none' };
    setCursor(activeTool !== 'cursor' ? 'crosshair' : 'grab');
    draw();
    emitViewRange();
  };

  const selectedDrawing = drawings.find((d) => d.id === selectedId) || null;
  const isShortTf = timeframeLabel === '1m' || timeframeLabel === '5m';
  const zoomRanges: [string, number][] = isShortTf
    ? [['Recent', 0], ['1W', 7 * 86400], ['1M', 30 * 86400], ['3M', 90 * 86400], ['6M', 183 * 86400]]
    : [['Recent', 0], ['1M', 30 * 86400], ['6M', 183 * 86400], ['1Y', 365 * 86400], ['3Y', 1095 * 86400]];

  const applyRangeZoom = (sec: number) => {
    if (!candles.length) return;
    const v = viewRef.current;
    if (sec <= 0) {
      const show = Math.min(candles.length, 100);
      const rightPad = Math.max(28, Math.round(show * 0.35));
      v.startIdx = Math.max(0, candles.length - show);
      v.endIdx = candles.length + rightPad;
    } else {
      const lastTs = candles[candles.length - 1].time;
      const targetTs = lastTs - sec;
      const sIdx = Math.max(0, timeToIdx(candles, targetTs));
      const span = Math.max(10, candles.length - sIdx);
      v.startIdx = sIdx;
      v.endIdx = candles.length + Math.max(4, Math.round(span * 0.03));
    }
    v.autoY = true;
    draw();
    emitViewRange();
  };

  useImperativeHandle(forwardedRef, () => ({
    setExternalCrosshair(ts: number | null) {
      externalTsRef.current = ts;
      draw();
    },
    resetView() {
      applyRangeZoom(0);
    },
    applyTimeRange({ fromTs, toTs }, { zoom, pan }) {
      const c = candlesRef.current;
      if (c.length === 0) return;
      const v = viewRef.current;
      const from = timeToIdx(c, fromTs);
      const to = timeToIdx(c, toTs);
      const span = zoom ? Math.max(8, to - from) : Math.max(8, v.endIdx - v.startIdx);
      const center = pan ? (from + to) / 2 : (v.startIdx + v.endIdx) / 2;
      v.startIdx = center - span / 2;
      v.endIdx = center + span / 2;
      v.autoY = true;
      draw();
    },
  }), [draw]);

  return (
    <div ref={wrapRef} className="relative flex-1 min-w-0 min-h-0 bg-[#0c0f14] select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        style={{ cursor, width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerLeave={() => {
          hoverRef.current.inside = false;
          if (lastHoverRef.current !== null) { lastHoverRef.current = null; hoverCbRef.current.onHoverTime?.(null); }
          draw();
        }}
        onDoubleClick={() => { viewRef.current.autoY = true; draw(); emitViewRange(); }}
      />

      {selectedDrawing && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 bg-[#131823] border border-[#2c3548] rounded-xl px-2 py-1 text-[11px] text-[#cbd5e1] shadow-2xl whitespace-nowrap">
          {(selectedDrawing.tool_type === 'long_pos' || selectedDrawing.tool_type === 'short_pos') && (
            <>
              <span className="text-[#738299]">R:R</span>
              <input
                type="number" step="0.1" min="0.1"
                value={(() => {
                  const tp = selectedDrawing.tpPrice ?? selectedDrawing.p1.price, sl = selectedDrawing.slPrice ?? selectedDrawing.p1.price;
                  const r = Math.abs(selectedDrawing.p1.price - sl);
                  return r > 0 ? Number((Math.abs(tp - selectedDrawing.p1.price) / r).toFixed(2)) : 2;
                })()}
                onChange={(e) => {
                  const ratio = Number(e.target.value);
                  if (!isNaN(ratio) && ratio > 0) {
                    const isL = selectedDrawing.tool_type === 'long_pos';
                    const sl = selectedDrawing.slPrice ?? selectedDrawing.p1.price * (isL ? 0.996 : 1.004);
                    const risk = Math.max(Math.abs(selectedDrawing.p1.price - sl), selectedDrawing.p1.price * 0.001);
                    onUpdateDrawing({ ...selectedDrawing, tpPrice: Number((isL ? selectedDrawing.p1.price + risk * ratio : selectedDrawing.p1.price - risk * ratio).toFixed(precision)), slPrice: sl });
                  }
                }}
                className="w-12 bg-[#0c0f14] border border-[#2c3548] rounded-md px-1.5 py-0.5 font-mono text-white outline-none"
              />
              {onExecuteFromTool && selectedDrawing.slPrice && selectedDrawing.tpPrice && (
                <button
                  onClick={() => onExecuteFromTool(selectedDrawing.tool_type === 'long_pos' ? 'LONG' : 'SHORT', selectedDrawing.slPrice!, selectedDrawing.tpPrice!)}
                  className="ml-1 px-2.5 py-1 rounded-md bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold"
                >
                  Place Order
                </button>
              )}
              <div className="mx-1 h-4 w-px bg-[#2c3548]" />
            </>
          )}
          {!(selectedDrawing.tool_type === 'long_pos' || selectedDrawing.tool_type === 'short_pos') && DRAW_PALETTE.map((col) => (
            <button key={col} onClick={() => onUpdateDrawing({ ...selectedDrawing, color: col })} style={{ background: col }} className="w-3 h-3 rounded-full ring-1 ring-white/10 mx-0.5" />
          ))}
          <button onClick={() => onUpdateDrawing({ ...selectedDrawing, locked: !selectedDrawing.locked })} className="p-1 rounded-md hover:bg-[#1e2636]" title={selectedDrawing.locked ? 'Unlock' : 'Lock'}>
            {selectedDrawing.locked ? <Lock size={12} /> : <Unlock size={12} />}
          </button>
          <button onClick={() => onUpdateDrawing({ ...selectedDrawing, hidden: !selectedDrawing.hidden })} className="p-1 rounded-md hover:bg-[#1e2636]" title={selectedDrawing.hidden ? 'Show' : 'Hide'}>
            {selectedDrawing.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
          </button>
          <button onClick={() => onDeleteDrawing(selectedDrawing.id)} className="p-1 rounded-md hover:bg-[#1e2636] text-[#f23645]" title="Delete drawing">
            <Trash2 size={12} />
          </button>
        </div>
      )}

      {candles.length > 0 && (
        <div className="absolute bottom-7 left-2 z-20 flex items-center gap-0.5 bg-[#0f131c]/80 border border-white/10 rounded-md px-1 py-0.5 text-[9.5px] font-medium opacity-80 hover:opacity-100 transition">
          {zoomRanges.map(([lbl, sec]) => (
            <button
              key={lbl}
              onClick={() => applyRangeZoom(sec)}
              className="px-1 py-0.5 rounded hover:bg-[#2962ff] text-[#94a3b8] hover:text-white transition"
              title={lbl === 'Recent' ? 'Zoom to latest 100 candles' : `View ${lbl} of previous candles`}
            >
              {lbl}
            </button>
          ))}
        </div>
      )}

      {showSnapBtn && (
        <button
          onClick={() => {
            const v = viewRef.current, span = Math.max(20, v.endIdx - v.startIdx);
            const rightPad = Math.max(18, Math.round(span * 0.3));
            v.endIdx = candles.length + rightPad;
            v.startIdx = v.endIdx - span;
            v.autoY = true;
            draw();
            emitViewRange();
          }}
          title="Jump to latest candle"
          className="absolute bottom-7 right-[90px] z-20 w-6 h-6 rounded-md bg-[#131823]/90 border border-[#2c3548] text-[#cbd5e1] shadow-lg flex items-center justify-center hover:bg-[#2962ff] hover:text-white transition"
        >
          <ChevronsRight size={13} />
        </button>
      )}
    </div>
  );
});

CandlestickChart.displayName = 'CandlestickChart';
