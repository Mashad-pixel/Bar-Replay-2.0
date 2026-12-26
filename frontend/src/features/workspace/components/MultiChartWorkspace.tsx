import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DrawingTool, InstrumentSpec, OpenPosition, Timeframe, ChartDrawing } from '../../../types/simulator';
import type { WorkspaceState } from '../../../types/workspace';
import { NARROW_BREAKPOINT_PX, layoutGeometry } from '../utils/layoutGeometry';
import { effectiveReplaySync } from '../utils/paneData';
import { usePaneData } from '../hooks/usePaneData';
import { createSyncBus } from '../sync/syncBus';
import type { WorkspaceAction } from '../state/workspaceState';
import { WorkspacePane } from './WorkspacePane';

export interface MultiChartWorkspaceProps {
  workspace: WorkspaceState;
  dispatch: (a: WorkspaceAction) => void;
  instruments: InstrumentSpec[];
  supportedIndicators: string[];
  indicatorDefaults: Record<string, Record<string, number>>;
  frontierTs: number | null;
  refreshKey: string;
  enabled: boolean;
  cutMode: boolean;
  activeTool: DrawingTool;
  accountBalance: number;
  positions: OpenPosition[];
  onSelectStartBar: (symbol: string, timeframe: Timeframe, ts: number) => void;
  onDrawingAdded: () => void;
  onExecuteFromTool: (dir: 'LONG' | 'SHORT', sl: number, tp: number) => void;
  onModifyPosition: (posId: string, body: { stop_loss?: number; take_profit?: number; clear_stop_loss?: boolean; clear_take_profit?: boolean }) => void;
  onClosePosition: (posId: string) => void;
}

const DIVIDER_CURSOR = { x: 'col-resize', y: 'row-resize' } as const;

/**
 * The multi-chart grid. Charts are independent by default. Crosshair, time-axis zoom, scrolling and replay
 * position are linked only when the matching switch is on. Dividers resize the panes.
 */
export const MultiChartWorkspace: React.FC<MultiChartWorkspaceProps> = (props) => {
  const { workspace: ws, dispatch, frontierTs, refreshKey, enabled } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  const dragRef = useRef<{ axis: 'x' | 'y' } | null>(null);
  const bus = useMemo(() => createSyncBus(), []);
  const syncRef = useRef(ws.sync);
  syncRef.current = ws.sync;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Turning crosshair sync off clears any crosshair other charts are still showing.
  useEffect(() => {
    if (!ws.sync.crosshair) bus.publishCrosshair({ source: '__sync_off__', ts: null });
  }, [ws.sync.crosshair, bus]);

  // A chart that is not following the replay clock must not move with it. Freeze any that have no position yet.
  useEffect(() => {
    if (frontierTs === null) return;
    ws.panes.forEach((p) => {
      if (!effectiveReplaySync(p, ws.sync.replay) && p.cursor_ts === null) {
        dispatch({ type: 'update_pane', paneId: p.id, patch: { cursor_ts: frontierTs } });
      }
    });
  }, [frontierTs, ws.panes, ws.sync.replay, dispatch]);

  const { data, loadOlder } = usePaneData({
    panes: ws.panes,
    replaySync: ws.sync.replay,
    refreshKey,
    enabled,
  });

  const narrow = width < NARROW_BREAKPOINT_PX;
  const geo = layoutGeometry(ws.layout, ws.splits, narrow);
  const compact = ws.layout === '4' || narrow;

  const onDividerDown = (axis: 'x' | 'y') => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { axis };
  };
  const onDividerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = containerRef.current;
    if (!drag || !el) return;
    const r = el.getBoundingClientRect();
    if (drag.axis === 'x') {
      dispatch({ type: 'set_splits', splits: { x: (e.clientX - r.left) / r.width, y: ws.splits.y } });
    } else {
      dispatch({ type: 'set_splits', splits: { x: ws.splits.x, y: (e.clientY - r.top) / r.height } });
    }
  };
  const onDividerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 min-h-0 min-w-0 bg-[#0c0f14] grid ${geo.stacked ? 'overflow-y-auto' : 'overflow-hidden'}`}
      style={{ gridTemplateColumns: geo.columns, gridTemplateRows: geo.rows }}
      data-testid="multi-chart-workspace"
      data-layout={ws.layout}
    >
      {geo.placements.map((place) => {
        const pane = ws.panes[place.paneIndex];
        if (!pane) return null;
        return (
          <WorkspacePane
            key={pane.id}
            pane={pane}
            data={data[pane.id]}
            instruments={props.instruments}
            supportedIndicators={props.supportedIndicators}
            indicatorDefaults={props.indicatorDefaults}
            style={{
              gridColumn: place.column,
              gridRow: place.row,
              minWidth: 0,
              minHeight: geo.stacked ? 260 : 0,
            }}
            compact={compact}
            focused={ws.active_pane_id === pane.id}
            frontierTs={frontierTs}
            sync={ws.sync}
            bus={bus}
            cutMode={props.cutMode}
            activeTool={props.activeTool}
            accountBalance={props.accountBalance}
            positions={props.positions}
            onFocus={() => {
              if (ws.active_pane_id !== pane.id) dispatch({ type: 'set_active', paneId: pane.id });
            }}
            onPatch={(patch) => dispatch({ type: 'update_pane', paneId: pane.id, patch })}
            onAddDrawing={(d: ChartDrawing) => dispatch({ type: 'add_drawing', paneId: pane.id, drawing: d })}
            onUpdateDrawing={(d: ChartDrawing) => dispatch({ type: 'update_drawing', paneId: pane.id, drawing: d })}
            onDeleteDrawing={(id: string) => dispatch({ type: 'delete_drawing', paneId: pane.id, drawingId: id })}
            onDrawingAdded={props.onDrawingAdded}
            onLoadOlder={() => void loadOlder(pane.id)}
            onSelectStartBar={(ts) => props.onSelectStartBar(pane.symbol, pane.timeframe, ts)}
            onExecuteFromTool={props.onExecuteFromTool}
            onModifyPosition={props.onModifyPosition}
            onClosePosition={props.onClosePosition}
          />
        );
      })}

      {!geo.stacked &&
        geo.dividers.map((d, i) => (
          <div
            key={`div-${d.axis}-${i}`}
            role="separator"
            aria-orientation={d.axis === 'x' ? 'vertical' : 'horizontal'}
            aria-label={d.axis === 'x' ? 'Resize charts horizontally' : 'Resize charts vertically'}
            onPointerDown={onDividerDown(d.axis)}
            onPointerMove={onDividerMove}
            onPointerUp={onDividerUp}
            onPointerCancel={onDividerUp}
            className="bg-[#1a2130] hover:bg-[#2962ff]/60 transition-colors touch-none"
            style={{ gridColumn: d.column, gridRow: d.row, cursor: DIVIDER_CURSOR[d.axis] }}
          />
        ))}
    </div>
  );
};
