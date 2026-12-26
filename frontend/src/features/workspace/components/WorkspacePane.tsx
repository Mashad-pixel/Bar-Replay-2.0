import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Crosshair, RotateCcw } from 'lucide-react';
import { CandlestickChart, CandlestickChartHandle } from '../../chart/components/CandlestickChart';
import type { Candle, ChartDrawing, ChartType, DrawingTool, IndicatorOutput, InstrumentSpec, OpenPosition, Timeframe } from '../../../types/simulator';
import type { WorkspacePane as PaneState, WorkspaceSync, WorkspaceIndicator } from '../../../types/workspace';
import type { SyncBus } from '../sync/syncBus';
import type { PaneData } from '../utils/paneData';
import { effectiveReplaySync } from '../utils/paneData';
import { FloatingPanel } from './FloatingPanel';

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '45m', '1h', '2h', '4h', '1W'];
const CHART_TYPES: ChartType[] = ['CANDLES', 'HOLLOW', 'OHLC', 'LINE', 'AREA'];
const EMPTY_CANDLES: Candle[] = [];
const EMPTY_INDICATORS: IndicatorOutput[] = [];

export interface WorkspacePaneProps {
  pane: PaneState;
  data: PaneData | undefined;
  instruments: InstrumentSpec[];
  supportedIndicators: string[];
  indicatorDefaults: Record<string, Record<string, number>>;
  style: React.CSSProperties;
  compact: boolean;
  focused: boolean;
  frontierTs: number | null;
  sync: WorkspaceSync;
  bus: SyncBus;
  cutMode: boolean;
  activeTool: DrawingTool;
  accountBalance: number;
  positions: OpenPosition[];
  onFocus: () => void;
  onPatch: (patch: Partial<PaneState>) => void;
  onAddDrawing: (d: ChartDrawing) => void;
  onUpdateDrawing: (d: ChartDrawing) => void;
  onDeleteDrawing: (id: string) => void;
  onDrawingAdded: () => void;
  onLoadOlder: () => void;
  onSelectStartBar: (ts: number) => void;
  onExecuteFromTool: (dir: 'LONG' | 'SHORT', sl: number, tp: number) => void;
  onModifyPosition: (posId: string, body: { stop_loss?: number; take_profit?: number; clear_stop_loss?: boolean; clear_take_profit?: boolean }) => void;
  onClosePosition: (posId: string) => void;
}

const selectCls = 'h-5 px-1 rounded bg-[#171d2a] border border-[#242e42] text-[10px] font-semibold text-[#e2e8f0] outline-none cursor-pointer';
const btnCls = 'h-5 px-1.5 rounded text-[10px] font-semibold transition';

function utcInput(ts: number | null): string {
  return ts === null ? '' : new Date(ts * 1000).toISOString().slice(0, 16);
}

/** One chart in the workspace: its own instrument, timeframe, chart type, indicators, drawings and replay position. */
export const WorkspacePane: React.FC<WorkspacePaneProps> = (props) => {
  const {
    pane, data, instruments, supportedIndicators, indicatorDefaults, style, compact, focused, frontierTs, sync, bus,
    cutMode, activeTool, accountBalance, positions, onFocus, onPatch, onAddDrawing, onUpdateDrawing, onDeleteDrawing,
    onDrawingAdded, onLoadOlder, onSelectStartBar, onExecuteFromTool, onModifyPosition, onClosePosition,
  } = props;
  const chartRef = useRef<CandlestickChartHandle>(null);
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const [indMenu, setIndMenu] = useState(false);
  const indBtnRef = useRef<HTMLButtonElement>(null);
  const closeInd = useCallback(() => setIndMenu(false), []);

  // Subscribe to the bus. Messages from this pane are ignored, and each channel respects the sync switches.
  useEffect(() => {
    const offCross = bus.subscribeCrosshair((m) => {
      if (m.source === pane.id) return;
      chartRef.current?.setExternalCrosshair(syncRef.current.crosshair ? m.ts : null);
    });
    const offRange = bus.subscribeRange((m) => {
      if (m.source === pane.id) return;
      const s = syncRef.current;
      if (!(s.time_axis || s.scroll)) return;
      chartRef.current?.applyTimeRange({ fromTs: m.fromTs, toTs: m.toTs }, { zoom: m.zoom, pan: m.pan });
    });
    return () => {
      offCross();
      offRange();
    };
  }, [bus, pane.id]);

  const precision = instruments.find((i) => i.symbol === pane.symbol)?.price_precision ?? (pane.symbol === 'XAU/USD' ? 2 : 5);
  const followsReplay = effectiveReplaySync(pane, sync.replay);
  const activeInds = new Set(pane.indicators.map((i) => i.name));

  const toggleIndicator = (name: string) => {
    const next: WorkspaceIndicator[] = activeInds.has(name)
      ? pane.indicators.filter((i) => i.name !== name)
      : [...pane.indicators, { id: `IND-${Date.now()}-${name}`, name, params: { ...(indicatorDefaults[name] || {}) }, visible: true }];
    onPatch({ indicators: next });
  };

  const setFollowReplay = (follow: boolean) => {
    // Leaving replay sync freezes the pane where it is now. Rejoining clears the frozen cursor.
    onPatch({ replay_sync: follow, cursor_ts: follow ? null : frontierTs });
  };

  const message = data?.status === 'no_data' || data?.status === 'error' ? data.message : null;

  return (
    <div
      className={`relative flex flex-col min-w-0 min-h-0 bg-[#0c0f14] border ${focused ? 'border-[#2962ff]/70' : 'border-[#1a2130]'}`}
      style={style}
      onPointerDownCapture={onFocus}
    >
      <div className="h-7 shrink-0 flex items-center gap-1 px-1.5 bg-[#0f131c] border-b border-[#1a2130] overflow-visible">
        <select
          value={pane.symbol}
          onChange={(e) => onPatch({ symbol: e.target.value })}
          className={`${selectCls} max-w-[92px]`}
          aria-label="Instrument"
        >
          {instruments.map((i) => (
            <option key={i.symbol} value={i.symbol}>{i.symbol}</option>
          ))}
        </select>
        <select
          value={pane.timeframe}
          onChange={(e) => onPatch({ timeframe: e.target.value as Timeframe })}
          className={selectCls}
          aria-label="Timeframe"
        >
          {TIMEFRAMES.map((tf) => (
            <option key={tf} value={tf}>{tf}</option>
          ))}
        </select>
        {!compact && (
          <select
            value={pane.chart_type}
            onChange={(e) => onPatch({ chart_type: e.target.value as ChartType })}
            className={selectCls}
            aria-label="Chart type"
          >
            {CHART_TYPES.map((ct) => (
              <option key={ct} value={ct}>{ct.toLowerCase()}</option>
            ))}
          </select>
        )}

        <div className="relative">
          <button
            ref={indBtnRef}
            onClick={() => setIndMenu((v) => !v)}
            className={`${btnCls} flex items-center gap-0.5 bg-[#171d2a] border border-[#242e42] text-[#cbd5e1] hover:bg-[#1f2738]`}
            title="Indicators on this chart"
          >
            Ind{pane.indicators.length > 0 ? ` ${pane.indicators.length}` : ''}
            <ChevronDown size={10} />
          </button>
          {indMenu && (
            <FloatingPanel anchor={indBtnRef.current} onClose={closeInd}>
            <div className="w-[210px] bg-[#131823] border border-[#283144] rounded-lg shadow-2xl p-1.5 grid grid-cols-2 gap-1">
              {supportedIndicators.map((name) => (
                <button
                  key={name}
                  onClick={() => toggleIndicator(name)}
                  className={`${btnCls} text-left px-1.5 py-1 ${activeInds.has(name) ? 'bg-[#2962ff] text-white' : 'bg-[#1a2130] text-[#cbd5e1] hover:bg-[#242d40]'}`}
                >
                  {name}
                </button>
              ))}
              <button onClick={() => setIndMenu(false)} className={`${btnCls} col-span-2 py-1 text-[#94a3b8] hover:text-white`}>
                Done
              </button>
            </div>
            </FloatingPanel>
          )}
        </div>

        <button
          onClick={() => setFollowReplay(!followsReplay)}
          disabled={!sync.replay && !pane.replay_sync}
          className={`${btnCls} ${followsReplay ? 'bg-[#089981] text-white' : 'bg-[#171d2a] border border-[#242e42] text-[#94a3b8] hover:text-white'}`}
          title={followsReplay ? 'Follows the replay clock. Click to freeze this chart at its current position.' : 'Frozen at its own position. Click to follow the replay clock again.'}
        >
          {followsReplay ? 'Synced' : 'Frozen'}
        </button>
        {!followsReplay && frontierTs !== null && (
          <input
            type="datetime-local"
            value={utcInput(pane.cursor_ts)}
            max={utcInput(frontierTs)}
            onChange={(e) => {
              if (!e.target.value) return;
              const ts = Math.floor(new Date(`${e.target.value}:00Z`).getTime() / 1000);
              if (Number.isFinite(ts)) onPatch({ cursor_ts: Math.min(ts, frontierTs) });
            }}
            className="h-5 px-1 rounded bg-[#0c0f14] border border-[#242e42] text-[9.5px] font-mono text-[#cbd5e1] outline-none w-[132px]"
            aria-label="Frozen cursor (UTC)"
            title="Frozen position, UTC. Cannot be later than the replay clock."
          />
        )}

        <div className="ml-auto flex items-center gap-1 min-w-0">
          {message && !compact && (
            <span className="text-[9.5px] text-[#f59e0b] truncate max-w-[220px]" title={message}>
              {message}
            </span>
          )}
          <button
            onClick={() => chartRef.current?.resetView()}
            className="h-5 w-5 rounded flex items-center justify-center text-[#94a3b8] hover:bg-[#1a2130] hover:text-white"
            title="Reset zoom and scale to the latest candles"
            aria-label="Reset view"
          >
            <RotateCcw size={11} />
          </button>
          {focused && <Crosshair size={11} className="text-[#2962ff]" aria-hidden />}
        </div>
      </div>

      <div className="relative flex-1 min-h-0 min-w-0">
        <CandlestickChart
          ref={chartRef}
          candles={data?.candles ?? EMPTY_CANDLES}
          indicators={data?.indicators ?? EMPTY_INDICATORS}
          chartType={pane.chart_type}
          precision={precision}
          positions={positions}
          symbol={pane.symbol}
          timeframeLabel={pane.timeframe}
          accountBalance={accountBalance}
          cutMode={cutMode}
          activeTool={activeTool}
          drawings={pane.drawings}
          compact={compact}
          hasOlder={!!data?.hasOlder}
          onNeedOlder={onLoadOlder}
          onSelectStartBar={onSelectStartBar}
          onAddDrawing={(d) => {
            onAddDrawing(d);
            onDrawingAdded();
          }}
          onUpdateDrawing={onUpdateDrawing}
          onDeleteDrawing={onDeleteDrawing}
          onModifyPosition={onModifyPosition}
          onClosePosition={onClosePosition}
          onExecuteFromTool={onExecuteFromTool}
          onHoverTime={(ts) => {
            if (syncRef.current.crosshair) bus.publishCrosshair({ source: pane.id, ts });
          }}
          onViewRange={(r) => {
            const s = syncRef.current;
            if (s.time_axis || s.scroll) bus.publishRange({ source: pane.id, fromTs: r.fromTs, toTs: r.toTs, zoom: s.time_axis, pan: s.scroll });
          }}
        />
        {!data && (
          <div className="absolute inset-0 flex items-center justify-center text-[11px] text-[#64748b] pointer-events-none">Loading chart</div>
        )}
        {message && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-[11px] text-[#94a3b8] pointer-events-none">
            {message}
          </div>
        )}
      </div>
    </div>
  );
};
