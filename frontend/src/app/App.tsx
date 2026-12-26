import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, BookOpen, ChevronDown, ChevronUp, Compass, Eye, EyeOff, FlaskConical,
  CalendarDays, LineChart, List, MoreHorizontal, Newspaper, PenTool, Plus, Redo2, Save, Sparkles, Undo2, User, X,
} from 'lucide-react';
import { api, mergeReplayState } from '../services/api/client';
import { CandlestickChart } from '../features/chart/components/CandlestickChart';
import { FloatingDrawingPill } from '../features/drawings/components/FloatingDrawingPill';
import { ReplayBar } from '../features/replay/components/ReplayBar';
import { OrderTicketDrawer, TicketSizingMode } from '../features/trading/components/OrderTicketDrawer';
import { WatchlistView } from '../features/watchlist/components/WatchlistView';
import { ExploreView } from '../features/explore/components/ExploreView';
import { NewsView } from '../features/news/components/NewsView';
import { JournalView } from '../features/journal/components/JournalView';
import { ProfileView } from '../features/profile/components/ProfileView';
import { HaloSuiteView, type HaloSubView } from '../features/halo/HaloSuiteView';
import { BacktestView } from '../features/backtest/components/BacktestView';
import { BottomWorkspaceDock, DockTab } from '../components/panels/BottomWorkspaceDock';
import type { AlertEvent, CustomSignalConfig, SavedCustomIndicator } from '../types/phase3';
import { AlertCenter } from '../features/alerts/components/AlertCenter';
import { TradingCalendarView } from '../features/calendar/components/TradingCalendarView';
import { VolumeAnalysisPanel } from '../features/volume/components/VolumeAnalysisPanel';
import { CustomIndicatorBuilder } from '../features/indicators/components/CustomIndicatorBuilder';
import { configKey } from '../features/phase3/utils/logic';
import { MultiChartWorkspace } from '../features/workspace/components/MultiChartWorkspace';
import { WorkspaceToolbar } from '../features/workspace/components/WorkspaceToolbar';
import { ComparePanel } from '../features/workspace/components/ComparePanel';
import { useWorkspaceStore } from '../features/workspace/hooks/useWorkspaceStore';
import { defaultWorkspace } from '../features/workspace/state/workspaceState';
import type { LayoutId, WorkspacePane, WorkspaceState } from '../types/workspace';
import { SettingsModal } from '../components/modals/SettingsModal';
import { VoiceOrbAssistant } from '../components/voice/VoiceOrbAssistant';
import { evaluateWebsiteVoiceQuery, type VoiceActionResult, type VoiceWebsiteCommand } from '../lib/voiceAssistant';
import {
  ChartDrawing, ChartType, DrawingTool, IndicatorConfig, InstrumentSpec,
  LiveNewsItem, MarketTickerSnapshot, ReplayStatePayload, Timeframe, UpdateInterval,
} from '../types/simulator';

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '45m', '1h', '2h', '4h', '1W'];
const CHART_TYPES: ChartType[] = ['CANDLES', 'HOLLOW', 'OHLC', 'LINE', 'AREA'];
const DEFAULT_PARAMS: Record<string, Record<string, number>> = {
  SMA: { period: 20 }, EMA: { period: 20 }, WMA: { period: 20 }, VWAP: {},
  BOLLINGER: { period: 20, std: 2 }, RSI: { period: 14 }, MACD: { fast: 12, slow: 26, signal: 9 },
  STOCH_RSI: { rsi_period: 14, stoch_period: 14, k_smooth: 3, d_smooth: 3 },
  STOCHASTIC: { k_period: 14, d_period: 3 }, ATR: { period: 14 }, ADX: { period: 14 },
  CCI: { period: 20 }, ROC: { period: 12 }, MOMENTUM: { period: 10 }, OBV: {}, VOLUME: {},
  PSAR: { step: 0.02, max_step: 0.2 }, ICHIMOKU: { tenkan: 9, kijun: 26, senkou_b: 52 },
  FIBONACCI: { period: 50 }, DONCHIAN: { period: 20 }, SUPERTREND: { period: 10, mult: 3 },
};

type MainView = 'halo' | 'watchlist' | 'chart' | 'explore' | 'news' | 'journal' | 'calendar' | 'backtest' | 'profile';

const SAVED_DRAWINGS_KEY = (sym: string) => `replaydesk_saved_drawings:${sym}`;

// Drawings are drafts until the user chooses Save. Only saved drawings are loaded on startup.
function loadSavedDrawings(sym: string): ChartDrawing[] {
  try {
    const raw = window.localStorage.getItem(SAVED_DRAWINGS_KEY(sym));
    return raw ? (JSON.parse(raw) as ChartDrawing[]) : [];
  } catch {
    return [];
  }
}

function writeSavedDrawings(sym: string, list: ChartDrawing[]) {
  try {
    window.localStorage.setItem(SAVED_DRAWINGS_KEY(sym), JSON.stringify(list));
  } catch {
    // storage unavailable: the drawings stay as drafts for this session
  }
}

const LAST_REPLAY_KEY = 'replaydesk_last_replay';
interface LastReplay { symbol: string; timeframe: Timeframe; updateInterval: UpdateInterval; speed: number; ts: number }

function loadLastReplay(): LastReplay | null {
  try {
    const raw = window.localStorage.getItem(LAST_REPLAY_KEY);
    return raw ? (JSON.parse(raw) as LastReplay) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<MainView>('halo');
  const [haloSubViewReq, setHaloSubViewReq] = useState<{ view: HaloSubView; authMode?: 'signup' | 'signin'; nonce: number } | null>(null);
  const [instruments, setInstruments] = useState<InstrumentSpec[]>([]);
  const [symbol, setSymbol] = useState('XAU/USD');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [updateInterval, setUpdateInterval] = useState<UpdateInterval>('SAME_AS_TF');
  const [speed, setSpeed] = useState(1);
  const [chartType, setChartType] = useState<ChartType>('CANDLES');
  const ws = useWorkspaceStore({ symbol: 'XAU/USD', timeframe: '15m' });
  const [compareOpen, setCompareOpen] = useState(false);
  const mirrorPaused = useRef(false);

  const [state, setState] = useState<ReplayStatePayload>({ candles: [] });
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const [redoStack, setRedoStack] = useState<ChartDrawing[]>([]);
  const [activeTool, setActiveTool] = useState<DrawingTool>('cursor');
  const [showFavPill, setShowFavPill] = useState(true);
  const [pillPos, setPillPos] = useState({ x: 12, y: 62 });
  const [showOhlcOverlay, setShowOhlcOverlay] = useState(false);

  const [supportedInds, setSupportedInds] = useState<string[]>([]);
  const [activeIndicators, setActiveIndicators] = useState<IndicatorConfig[]>([]);
  // Custom signal configurations applied to the chart. Sent alongside the built-in indicators.
  const [customSignals, setCustomSignals] = useState<SavedCustomIndicator[]>([]);
  const customSignalsRef = useRef<SavedCustomIndicator[]>([]);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [cutMode, setCutMode] = useState(false);
  const [rangeWindow, setRangeWindow] = useState('3Y');
  const [showReplayBar, setShowReplayBar] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [resumePrompt, setResumePrompt] = useState<LastReplay | null>(null);
  const [savePrompt, setSavePrompt] = useState<{ onYes: () => void; onNo: () => void } | null>(null);
  const [showTfMenu, setShowTfMenu] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sizeValue, setSizeValue] = useState('0.10');
  const [sizingMode, setSizingMode] = useState<TicketSizingMode>('LOTS');
  const [leverage, setLeverage] = useState('100');

  const [dockOpen, setDockOpen] = useState(false);
  const [dockTab, setDockTab] = useState<DockTab>('positions');
  const [sessions, setSessions] = useState<any[]>([]);
  const [notes, setNotes] = useState<any[]>([]);
  const [liveTickers, setLiveTickers] = useState<Record<string, MarketTickerSnapshot>>({});
  const [liveNews, setLiveNews] = useState<LiveNewsItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const isPlaying = state.clock?.status === 'PLAYING';
  const spec = instruments.find((i) => i.symbol === symbol);
  const precision = spec?.price_precision ?? (symbol === 'XAU/USD' ? 2 : 5);
  const spread = Number(spec?.spread_assumption || 0.13);
  const liveQuote = liveMode ? state.live_quote : null;
  const price = (liveQuote?.price ?? state.current_price) ?? null;
  const bid = liveQuote?.bid ?? (price !== null ? price - spread / 2 : null);
  const ask = liveQuote?.ask ?? (price !== null ? price + spread / 2 : null);

  // Date picker bounds come from the loaded data: 1m/5m are limited to 6 months, other timeframes to 3 years.
  const dataEndTs = spec?.availability?.end_ts ?? null;
  const dataStartTs = spec?.availability?.start_ts ?? null;
  const isShortTf = timeframe === '1m' || timeframe === '5m';
  const lookbackSec = isShortTf ? 183 * 86400 : 1095 * 86400;
  const isoDay = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);
  const maxDate = dataEndTs !== null ? isoDay(dataEndTs) : undefined;
  const minDate = dataEndTs !== null ? isoDay(Math.max(dataStartTs ?? 0, dataEndTs - lookbackSec)) : undefined;

  const applyState = useCallback((incoming: ReplayStatePayload) => {
    setState((prev) => mergeReplayState(prev, incoming));
  }, []);

  useEffect(() => {
    if (!errorMsg) return;
    const id = window.setTimeout(() => setErrorMsg(null), 6000);
    return () => window.clearTimeout(id);
  }, [errorMsg]);

  useEffect(() => {
    if (!infoMsg) return;
    const id = window.setTimeout(() => setInfoMsg(null), 7000);
    return () => window.clearTimeout(id);
  }, [infoMsg]);

  const initReplay = useCallback(
    async (sym: string, mode: 'DATE_TIME' | 'FIRST_DAY' | 'RANDOM_BAR' | 'SELECT_BAR' | 'LATEST' = 'DATE_TIME', startTs?: number, tfOverride?: Timeframe) => {
      try {
        setErrorMsg(null);
        setLiveMode(false);
        const tf = tfOverride ?? timeframe;
        const effWin = (tf === '1m' || tf === '5m') && ['1Y', '2Y', '3Y'].includes(rangeWindow) ? '6M' : rangeWindow;
        const res = await api.startReplay({
          symbol: sym,
          mode,
          start_ts: startTs,
          range_window: effWin,
          timeframe: tf,
          update_interval: updateInterval,
          speed,
          reset_account: false,
        });
        setState(res);
        if (res.notice) setInfoMsg(res.notice);
        setDrawings(loadSavedDrawings(sym));
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'Start Python backend: python run_backend.py');
      }
    },
    [timeframe, updateInterval, speed, rangeWindow]
  );

  const initLive = useCallback(
    async (sym: string, tf: Timeframe = timeframe) => {
      try {
        setErrorMsg(null);
        setShowReplayBar(false);
        setCutMode(false);
        const res = await api.startLive({ symbol: sym, timeframe: tf, reset_account: false });
        setState(res);
        setLiveMode(true);
        if (res.notice) setInfoMsg(res.notice);
        setDrawings(loadSavedDrawings(sym));
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : 'Failed to start live chart feed');
      }
    },
    [timeframe]
  );

  useEffect(() => {
    api.listInstruments().then(setInstruments).catch(() => setErrorMsg('Start Python backend: python run_backend.py'));
    api.listSupportedIndicators().then((r) => setSupportedInds(r.indicators)).catch(() => {});
    api.listSessions().then(setSessions).catch(() => {});
    api.listNotes().then(setNotes).catch(() => {});
    // Resume the saved workspace (account, open positions, orders, trades, replay position) instead of resetting it.
    (async () => {
      try {
        const saved = await api.getState();
        const clk = saved.clock;
        if (clk && saved.candles && saved.candles.length > 0) {
          setSymbol(clk.symbol);
          setTimeframe(clk.chart_timeframe);
          setUpdateInterval(clk.replay_update_interval);
          setSpeed(clk.playback_speed);
          setState(saved);
          const restoredCustoms = ((saved.indicators ?? []) as unknown as { name: string; params?: { config?: CustomSignalConfig } }[])
            .filter((ind) => ind.name === 'CUSTOM_SIGNAL' && ind.params?.config)
            .map((ind) => ({
              id: `restored-${configKey(ind.params!.config!)}`,
              name: ind.params!.config!.name,
              config: ind.params!.config!,
              created_at: 0,
              updated_at: 0,
            }));
          customSignalsRef.current = restoredCustoms;
          setCustomSignals(restoredCustoms);
          if (saved.indicators && saved.indicators.length > 0) {
            setActiveIndicators(
              saved.indicators.filter((ind) => ind.name !== 'CUSTOM_SIGNAL').map((ind, idx) => ({
                id: `IND-RESTORED-${idx}-${ind.name}`,
                name: ind.name,
                params: ind.params || { ...(DEFAULT_PARAMS[ind.name] || {}) },
                visible: ind.visible !== false,
              }))
            );
          }
          setDrawings(loadSavedDrawings(clk.symbol));
          if (saved.is_live) {
            setLiveMode(true);
            return;
          }
          // Only stay in historical mode on startup if user was actively mid-replay; otherwise launch Live Chart!
          if (clk.step_count > 0 && clk.current_ts < clk.end_ts && clk.status !== 'COMPLETED') {
            setShowReplayBar(true);
            return;
          }
          await initLive(clk.symbol, clk.chart_timeframe);
          return;
        }
      } catch {
        // backend not reachable yet: fall through to live start
      }
      initLive('XAU/USD', '15m');
    })();
  }, []);

  // Poll all 10 live markets continuously so Watchlist, Explore, Ticker Strip, and Voice Orb stay live
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const pullTickers = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await api.listLiveMarkets();
        if (!alive) return;
        const map: Record<string, MarketTickerSnapshot> = {};
        for (const t of res.tickers) map[t.symbol] = t;
        setLiveTickers(map);
      } catch {
        // transient hiccup
      } finally {
        inFlight = false;
      }
    };
    void pullTickers();
    const id = window.setInterval(pullTickers, 1300);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  // Poll live trading news headlines periodically (every 2 minutes)
  const refreshNews = useCallback(async (force = false) => {
    setNewsLoading(true);
    try {
      const res = await api.listLiveNews(24, undefined, false, force);
      setLiveNews(res.items || []);
    } catch {
      // transient hiccup
    } finally {
      setNewsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshNews(false);
    const id = window.setInterval(() => {
      void refreshNews(false);
    }, 120000);
    return () => window.clearInterval(id);
  }, [refreshNews]);

  useEffect(() => {
    if (!isPlaying || liveMode) return;
    const ms = Math.max(60, Math.round(1000 / Math.max(0.25, speed)));
    let inFlight = false;
    const id = window.setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await api.stepForward();
        applyState(next);
      } catch {
        await api.pause().then(applyState).catch(() => {});
      } finally {
        inFlight = false;
      }
    }, ms);
    return () => window.clearInterval(id);
  }, [isPlaying, liveMode, speed, applyState]);

  useEffect(() => {
    if (!liveMode) return;
    let inFlight = false;
    const id = window.setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await api.pollLive();
        applyState(next);
      } catch {
        // transient network hiccup; next tick retries cleanly
      } finally {
        inFlight = false;
      }
    }, 1200);
    return () => window.clearInterval(id);
  }, [liveMode, applyState]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (!liveMode && e.shiftKey && e.key === 'ArrowDown') {
        e.preventDefault();
        (isPlaying ? api.pause() : api.play()).then(applyState).catch(() => {});
      } else if (!liveMode && e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        api.stepForward().then(applyState).catch(() => {});
      } else if (!liveMode && e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        api.stepBackward().then(setState).catch(() => {});
      } else if (!liveMode && e.key === 'Home') {
        e.preventDefault();
        api.restart().then(setState).catch(() => {});
      } else if (e.key === 'Escape') {
        setActiveTool('cursor');
        setCutMode(false);
        setOrderOpen(false);
        setSettingsOpen(false);
        setShowTfMenu(false);
        setMoreMenuOpen(false);
        setCompareOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPlaying, liveMode, applyState]);

  // Single-chart layout: the legacy chart is the source of truth, and pane 1 mirrors it.
  useEffect(() => {
    if (ws.state.layout !== '1' || !ws.hydrated || mirrorPaused.current) return;
    const p = ws.state.panes[0];
    if (!p) return;
    const nextInds = activeIndicators.map((c) => ({ id: c.id, name: c.name, params: c.params, visible: c.visible }));
    const same = p.symbol === symbol && p.timeframe === timeframe && p.chart_type === chartType && JSON.stringify(p.indicators) === JSON.stringify(nextInds);
    if (!same) ws.dispatch({ type: 'update_pane', paneId: p.id, patch: { symbol, timeframe, chart_type: chartType, indicators: nextInds } });
  }, [ws.state.layout, ws.hydrated, symbol, timeframe, chartType, activeIndicators]);

  const drawingsUnsaved = () => JSON.stringify(drawings) !== JSON.stringify(loadSavedDrawings(symbol));

  // Before leaving (exit replay, switch instrument): ask Save / Don't save when there are unsaved drawings.
  const guardDrawings = (proceed: () => void) => {
    if (!drawingsUnsaved()) return proceed();
    const current = symbol, snapshot = drawings;
    setSavePrompt({
      onYes: () => { writeSavedDrawings(current, snapshot); setSavePrompt(null); proceed(); },
      onNo: () => { setDrawings(loadSavedDrawings(current)); setSavePrompt(null); proceed(); },
    });
  };

  // Closing the tab or window with unsaved drawings: the browser asks to confirm leaving.
  const drawingsRef = useRef(drawings);
  drawingsRef.current = drawings;
  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(drawingsRef.current) !== JSON.stringify(loadSavedDrawings(symbolRef.current))) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const saveLastReplay = () => {
    if (!state.clock) return;
    try {
      const snap: LastReplay = { symbol, timeframe, updateInterval, speed, ts: state.clock.current_ts };
      window.localStorage.setItem(LAST_REPLAY_KEY, JSON.stringify(snap));
    } catch {
      // storage can be unavailable; resuming is a convenience only
    }
  };

  // Positions and orders cannot continue on a different point in time, so they are settled at the replayed
  // price before leaving replay (closed positions are recorded as trades).
  const settleOpenTrading = async (): Promise<boolean> => {
    const openPos = state.positions || [];
    const pending = state.pending_orders || [];
    if (openPos.length === 0 && pending.length === 0) return true;
    const ok = window.confirm('Open positions and pending orders will be closed at the replayed price before leaving Bar Replay. Continue?');
    if (!ok) return false;
    let latest: ReplayStatePayload | null = null;
    for (const o of pending) latest = await api.cancelOrder(o.order_id);
    for (const p of openPos) latest = (await api.closePosition(p.position_id, 1.0)).state;
    if (latest) setState(latest);
    return true;
  };

  const leaveReplay = async (hideBar: boolean) => {
    if (!(await settleOpenTrading())) return;
    saveLastReplay();
    setCutMode(false);
    if (hideBar) setShowReplayBar(false);
    await initReplay(symbol, 'LATEST');
  };

  const startNewReplay = () => {
    setResumePrompt(null);
    setLiveMode(false);
    setShowReplayBar(true);
    setCutMode(true);
  };

  const enterReplay = async () => {
    if (liveMode) {
      if (!(await settleOpenTrading())) return;
      setLiveMode(false);
      await initReplay(symbol, 'LATEST');
    }
    const saved = loadLastReplay();
    if (saved) {
      setResumePrompt(saved);
      return;
    }
    startNewReplay();
  };

  const toggleLiveChart = async () => {
    if (liveMode) {
      if (!(await settleOpenTrading())) return;
      await initReplay(symbol, 'LATEST');
      return;
    }
    if (showReplayBar) {
      if (!(await settleOpenTrading())) return;
      saveLastReplay();
      setShowReplayBar(false);
      setCutMode(false);
    }
    await initLive(symbol, timeframe);
  };

  const continueLastReplay = async (saved: LastReplay) => {
    setResumePrompt(null);
    const short = saved.timeframe === '1m' || saved.timeframe === '5m';
    const win = short && ['1Y', '2Y', '3Y'].includes(rangeWindow) ? '6M' : rangeWindow;
    setSymbol(saved.symbol);
    setTimeframe(saved.timeframe);
    setUpdateInterval(saved.updateInterval);
    setSpeed(saved.speed);
    try {
      setErrorMsg(null);
      const res = await api.startReplay({
        symbol: saved.symbol, mode: 'DATE_TIME', start_ts: saved.ts, range_window: win,
        timeframe: saved.timeframe, update_interval: saved.updateInterval, speed: saved.speed, reset_account: false,
      });
      setState(res);
      setDrawings(loadSavedDrawings(saved.symbol));
      setShowReplayBar(true);
      setCutMode(false);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not resume Bar Replay');
    }
  };

  // Panning toward the start of the loaded candles fetches the next older chunk and joins it on the left.
  const loadingOlderRef = useRef(false);
  const loadOlderHistory = async () => {
    const first = state.candles?.[0];
    if (loadingOlderRef.current || !state.has_older || !first) return;
    loadingOlderRef.current = true;
    try {
      const chunk = await api.replayHistory(first.time, 5000);
      setState((prev) => {
        if (!prev.candles.length || prev.candles[0].time !== first.time) return prev;
        if (!chunk.candles.length) return { ...prev, has_older: false };
        const indicators = (prev.indicators ?? []).map((ind, i) => {
          const add = chunk.indicators[i]?.series ?? {};
          const series = Object.fromEntries(
            Object.keys(ind.series ?? {}).map((k) => [k, [...(add[k] ?? []), ...(ind.series[k] ?? [])]]),
          );
          return { ...ind, series };
        });
        return { ...prev, candles: [...chunk.candles, ...prev.candles], indicators, has_older: chunk.has_older, history_first_ts: chunk.candles[0].time };
      });
    } catch {
      // network hiccup: the next pan retries
    } finally {
      loadingOlderRef.current = false;
    }
  };

  const pushIndicators = async (next: IndicatorConfig[]) => {
    setActiveIndicators(next);
    const payload = [
      ...next.map((c) => ({ name: c.name, params: c.params, visible: c.visible })),
      ...customSignalsRef.current.map((s) => ({ name: 'CUSTOM_SIGNAL', params: { config: s.config }, visible: true })),
    ];
    setState(await api.setIndicators(payload));
  };

  const setCustomList = (list: SavedCustomIndicator[]) => {
    customSignalsRef.current = list;
    setCustomSignals(list);
  };

  const applyCustomSignal = (saved: SavedCustomIndicator) => {
    const key = configKey(saved.config);
    if (customSignalsRef.current.some((x) => configKey(x.config) === key)) return;
    setCustomList([...customSignalsRef.current, saved]);
    pushIndicators(activeIndicators).catch((e) => {
      setCustomList(customSignalsRef.current.filter((x) => configKey(x.config) !== key));
      setErrorMsg(e instanceof Error ? e.message : 'Could not apply the custom indicator');
    });
  };

  const unapplyCustomSignal = (saved: SavedCustomIndicator) => {
    const key = configKey(saved.config);
    setCustomList(customSignalsRef.current.filter((x) => configKey(x.config) !== key));
    pushIndicators(activeIndicators).catch((e) => setErrorMsg(e instanceof Error ? e.message : 'Could not update the chart'));
  };

  // Price alerts: notifications arrive inside replay step and live poll responses.
  // Count the ones that land while the Alerts tab is closed, so the tab can show a badge.
  const [alertFeed, setAlertFeed] = useState<AlertEvent[]>([]);
  const [newAlerts, setNewAlerts] = useState(0);
  const dockTabRef = useRef(dockTab);
  dockTabRef.current = dockTab;
  useEffect(() => {
    const incoming = state.alert_events;
    if (!incoming || incoming.length === 0) return;
    setAlertFeed((prev) => [...incoming, ...prev].slice(0, 100));
    setNewAlerts((n) => (dockTabRef.current === 'alerts' ? 0 : n + incoming.length));
  }, [state.alert_events]);
  useEffect(() => {
    if (dockTab === 'alerts') setNewAlerts(0);
  }, [dockTab]);

  const placeQuick = async (direction: 'LONG' | 'SHORT', sl?: number, tp?: number) => {
    try {
      setErrorMsg(null);
      const parsedSize = sizeValue.trim() === '' ? NaN : Number(sizeValue);
      if (!Number.isFinite(parsedSize) || parsedSize <= 0) {
        setErrorMsg(`Enter a valid ${sizingMode === 'LOTS' ? 'lot' : 'unit'} size greater than 0.`);
        return;
      }
      const parsedLev = leverage.trim() === '' ? NaN : Number(leverage);
      if (!Number.isFinite(parsedLev) || parsedLev < 1 || parsedLev > 1000) {
        setErrorMsg('Leverage must be between 1x and 1000x (cannot be 0 or empty).');
        return;
      }
      const res = await api.placeOrder({
        symbol,
        direction,
        order_type: 'MARKET',
        sizing_mode: sizingMode,
        size_value: parsedSize,
        leverage: parsedLev,
        margin_mode: 'ISOLATED',
        stop_loss: sl ?? null,
        take_profit: tp ?? null,
      });
      setState(res.state);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Order failed');
    }
  };

  const openInstrumentInChart = (sym: string, mode?: 'live' | 'replay') => {
    setSymbol(sym);
    setActiveView('chart');
    if (mode === 'live') {
      void initLive(sym, timeframe);
    } else if (mode === 'replay') {
      setShowReplayBar(true);
      void initReplay(sym, 'DATE_TIME');
    } else if (liveMode) {
      void initLive(sym, timeframe);
    } else {
      void initReplay(sym, 'DATE_TIME');
    }
  };

  // ---- Multi-chart workspace ----
  // The replay instrument and timeframe belong to the replay session. Panes are independent of it. Returning to
  // the single chart adopts pane 1. Entering a layout copies the single chart into pane 1 (see the mirror effect).
  const switchReplayTo = async (sym: string, tf: Timeframe) => {
    if (sym === symbol && tf === timeframe) return;
    setErrorMsg(null);
    setTimeframe(tf);
    if (liveMode) {
      setSymbol(sym);
      await initLive(sym, tf);
      return;
    }
    if (sym === symbol) {
      const switched = await api.switchTimeframe(tf);
      setState(switched);
      if (switched.notice) setInfoMsg(switched.notice);
      return;
    }
    setSymbol(sym);
    await initReplay(sym, 'DATE_TIME', undefined, tf);
  };

  const adoptPaneOne = async (p: WorkspacePane) => {
    setChartType(p.chart_type);
    await pushIndicators(p.indicators.map((i) => ({ id: i.id || `IND-${Date.now()}-${i.name}`, name: i.name, params: i.params, visible: i.visible })));
    await switchReplayTo(p.symbol, p.timeframe);
  };

  const applyWorkspace = async (next: WorkspaceState, keepPrevious: boolean) => {
    if (!keepPrevious) void api.saveSnapshot('previous', ws.state).catch(() => {});
    mirrorPaused.current = true;
    try {
      ws.dispatch({ type: 'replace', state: next });
      if (next.layout === '1') await adoptPaneOne(next.panes[0]);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not apply the workspace');
    } finally {
      mirrorPaused.current = false;
    }
  };

  const changeLayout = async (next: LayoutId) => {
    if (next === ws.state.layout) return;
    mirrorPaused.current = true;
    try {
      if (next === '1') await adoptPaneOne(ws.state.panes[0]);
      ws.dispatch({ type: 'set_layout', layout: next });
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not change the layout');
    } finally {
      mirrorPaused.current = false;
    }
  };

  const selectBarInPane = async (sym: string, tf: Timeframe, ts: number) => {
    setCutMode(false);
    setErrorMsg(null);
    setTimeframe(tf);
    setSymbol(sym);
    await initReplay(sym, 'SELECT_BAR', ts, tf);
  };

  const openDockSection = (tab: DockTab) => {
    setActiveView('chart');
    setDockTab(tab);
    setDockOpen(true);
  };

  const handleRestoreSession = async (id: string) => {
    try {
      setErrorMsg(null);
      setLiveMode(false);
      const restored = await api.restoreSession(id);
      const sym = restored.clock?.symbol || symbol;
      if (restored.clock?.symbol) setSymbol(restored.clock.symbol);
      if (restored.clock?.chart_timeframe) setTimeframe(restored.clock.chart_timeframe);
      if (restored.clock?.replay_update_interval) setUpdateInterval(restored.clock.replay_update_interval);
      if (restored.clock?.playback_speed) setSpeed(restored.clock.playback_speed);
      if (restored.restored_drawings && restored.restored_drawings.length > 0) {
        setDrawings(restored.restored_drawings);
        writeSavedDrawings(sym, restored.restored_drawings);
      } else {
        setDrawings(loadSavedDrawings(sym));
      }
      setState(restored);
      setActiveView('chart');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not restore session');
    }
  };

  const runAction = async (fn: () => Promise<void>) => {
    try {
      setErrorMsg(null);
      await fn();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Operation failed');
    }
  };

  const executeVoiceCommand = (cmd: VoiceWebsiteCommand) => {
    switch (cmd.type) {
      case 'navigate_view':
        setActiveView(cmd.view);
        break;
      case 'navigate_halo_subview':
        if (cmd.subView === 'settings') {
          setActiveView('profile');
        } else {
          setActiveView('halo');
          setHaloSubViewReq({ view: cmd.subView, authMode: cmd.authMode, nonce: Date.now() });
        }
        break;
      case 'open_dock':
        openDockSection(cmd.tab);
        break;
      case 'close_dock':
        setDockOpen(false);
        break;
      case 'open_settings':
        setSettingsOpen(true);
        break;
      case 'open_order_ticket':
        setActiveView('chart');
        setOrderOpen(true);
        break;
      case 'open_compare':
        setActiveView('chart');
        setCompareOpen(true);
        break;
      case 'switch_instrument':
        guardDrawings(() => openInstrumentInChart(cmd.symbol));
        break;
      case 'switch_timeframe':
        setActiveView('chart');
        void switchReplayTo(symbol, cmd.timeframe).catch((e) =>
          setErrorMsg(e instanceof Error ? e.message : 'Could not switch timeframe')
        );
        break;
      case 'switch_chart_type':
        setActiveView('chart');
        setChartType(cmd.chartType);
        break;
      case 'switch_layout':
        setActiveView('chart');
        void changeLayout(cmd.layout);
        break;
      case 'toggle_drawings':
        setActiveView('chart');
        setShowFavPill((v) => (cmd.show === undefined ? !v : cmd.show));
        break;
      case 'save_drawings':
        setActiveView('chart');
        writeSavedDrawings(symbol, drawings);
        setInfoMsg('Drawings saved for ' + symbol);
        break;
      case 'undo_drawing':
        if (drawings.length > 0) {
          const last = drawings[drawings.length - 1];
          setDrawings((p) => p.slice(0, -1));
          setRedoStack((r) => [...r, last]);
        }
        break;
      case 'redo_drawing':
        if (redoStack.length > 0) {
          const it = redoStack[redoStack.length - 1];
          setRedoStack((r) => r.slice(0, -1));
          setDrawings((p) => [...p, it]);
        }
        break;
      case 'toggle_ohlc':
        setActiveView('chart');
        setShowOhlcOverlay((v) => (cmd.show === undefined ? !v : cmd.show));
        break;
      case 'restart_replay':
        setActiveView('chart');
        if (!liveMode) {
          void api
            .restart()
            .then(setState)
            .catch((e) => setErrorMsg(e instanceof Error ? e.message : 'Could not restart replay'));
        }
        break;
      case 'enter_replay':
        setActiveView('chart');
        if (!showReplayBar) {
          guardDrawings(() => {
            void enterReplay();
          });
        }
        break;
      case 'leave_replay':
        setActiveView('chart');
        if (showReplayBar) {
          guardDrawings(() => {
            void leaveReplay(true);
          });
        }
        break;
      case 'play_replay':
        setActiveView('chart');
        if (!liveMode) {
          void api
            .play()
            .then(applyState)
            .catch((e) => setErrorMsg(e instanceof Error ? e.message : 'Could not play replay'));
        }
        break;
      case 'pause_replay':
        setActiveView('chart');
        if (!liveMode) {
          void api
            .pause()
            .then(applyState)
            .catch((e) => setErrorMsg(e instanceof Error ? e.message : 'Could not pause replay'));
        }
        break;
      case 'step_forward':
        setActiveView('chart');
        if (!liveMode) {
          void api
            .stepForward()
            .then(applyState)
            .catch((e) => setErrorMsg(e instanceof Error ? e.message : 'Could not step forward'));
        }
        break;
      case 'step_backward':
        setActiveView('chart');
        if (!liveMode) {
          void api
            .stepBackward()
            .then(setState)
            .catch((e) => setErrorMsg(e instanceof Error ? e.message : 'Could not step backward'));
        }
        break;
      case 'set_speed':
        setActiveView('chart');
        setSpeed(cmd.speed);
        void api
          .setSpeed(cmd.speed)
          .then(applyState)
          .catch(() => {});
        break;
      case 'toggle_live':
        setActiveView('chart');
        if (cmd.enable !== liveMode) {
          guardDrawings(() => {
            void toggleLiveChart();
          });
        }
        break;
      case 'add_indicator': {
        setActiveView('chart');
        const existing = activeIndicators.find((i) => i.name === cmd.name);
        const nextList = existing
          ? activeIndicators.map((i) => (i.id === existing.id ? { ...i, visible: true } : i))
          : [
              ...activeIndicators,
              {
                id: `IND-${Date.now()}-${cmd.name}`,
                name: cmd.name,
                params: { ...(DEFAULT_PARAMS[cmd.name] || {}) },
                visible: true,
              },
            ];
        void pushIndicators(nextList).catch((e) =>
          setErrorMsg(e instanceof Error ? e.message : 'Could not add indicator')
        );
        break;
      }
      case 'dismiss_orb':
        break;
      case 'apply_core4': {
        setActiveView('chart');
        const now = Date.now();
        const preset: IndicatorConfig[] = cmd.withVwap
          ? [
              { id: `IND-${now}-EMA50`, name: 'EMA', params: { period: 50 }, visible: true },
              { id: `IND-${now + 1}-EMA200`, name: 'EMA', params: { period: 200 }, visible: true },
              { id: `IND-${now + 2}-VWAP`, name: 'VWAP', params: {}, visible: true },
              { id: `IND-${now + 3}-ADX14`, name: 'ADX', params: { period: 14 }, visible: true },
              { id: `IND-${now + 4}-RSI14`, name: 'RSI', params: { period: 14 }, visible: true },
              { id: `IND-${now + 5}-ATR14`, name: 'ATR', params: { period: 14 }, visible: true },
            ]
          : [
              { id: `IND-${now}-EMA50`, name: 'EMA', params: { period: 50 }, visible: true },
              { id: `IND-${now + 1}-EMA200`, name: 'EMA', params: { period: 200 }, visible: true },
              { id: `IND-${now + 2}-ADX14`, name: 'ADX', params: { period: 14 }, visible: true },
              { id: `IND-${now + 3}-RSI14`, name: 'RSI', params: { period: 14 }, visible: true },
              { id: `IND-${now + 4}-ATR14`, name: 'ATR', params: { period: 14 }, visible: true },
            ];
        void pushIndicators(preset).catch((e) =>
          setErrorMsg(e instanceof Error ? e.message : 'Could not apply indicator preset')
        );
        break;
      }
      case 'clear_indicators':
        setActiveView('chart');
        void pushIndicators([]).catch((e) =>
          setErrorMsg(e instanceof Error ? e.message : 'Could not clear indicators')
        );
        break;
      case 'place_quick_order':
        setActiveView('chart');
        void placeQuick(cmd.direction);
        break;
      case 'place_order': {
        setActiveView('chart');
        openDockSection(cmd.order_type === 'MARKET' ? 'positions' : 'orders');
        void runAction(async () => {
          const res = await api.placeOrder({
            symbol: cmd.symbol,
            direction: cmd.direction,
            order_type: cmd.order_type,
            sizing_mode: cmd.margin ? 'MARGIN' : 'LOTS',
            size_value: cmd.margin ?? cmd.lots ?? 0.1,
            leverage: 10,
            margin_mode: 'ISOLATED',
            trigger_price: cmd.trigger_price,
            stop_loss: cmd.stop_loss ?? null,
            take_profit: cmd.take_profit ?? null,
          });
          setState(res.state);
          const triggerNote = cmd.trigger_price !== undefined ? ` @ ${cmd.trigger_price}` : ' @ Market';
          const slNote = cmd.stop_loss != null ? ` | SL ${cmd.stop_loss}` : '';
          const tpNote = cmd.take_profit != null ? ` | TP ${cmd.take_profit}` : '';
          setInfoMsg(`Orb placed ${cmd.direction} ${cmd.order_type} ${cmd.symbol}${triggerNote}${slNote}${tpNote}`);
        });
        break;
      }
      case 'close_all_positions':
        void runAction(async () => {
          let latest: ReplayStatePayload | null = null;
          for (const p of state.positions || []) {
            latest = (await api.closePosition(p.position_id, 1.0)).state;
          }
          if (latest) setState(latest);
        });
        break;
    }
  };

  const handleVoiceAction = (result: VoiceActionResult) => {
    const queue =
      result.commands && result.commands.length > 0
        ? result.commands
        : result.command
        ? [result.command]
        : [];
    if (queue.length === 0) {
      const p = result.path;
      if (p === '/journal') setActiveView('journal');
      else if (p === '/stats' || p === '/analytics') openDockSection('analytics');
      else if (p === '/watchlist') setActiveView('watchlist');
      else if (p === '/explore') setActiveView('explore');
      else if (p === '/news') setActiveView('news');
      else if (p === '/calendar') setActiveView('calendar');
      else if (p === '/backtest') setActiveView('backtest');
      else if (p === '/profile') setActiveView('profile');
      else if (p === '/chart') setActiveView('chart');
      return;
    }
    for (const cmd of queue) {
      executeVoiceCommand(cmd);
    }
  };

  const acc = state.analytics?.account;
  const lastBar = state.candles.length > 0 ? state.candles[state.candles.length - 1] : null;
  const prevBar = state.candles.length > 1 ? state.candles[state.candles.length - 2] : lastBar;
  const chg = lastBar && prevBar ? lastBar.close - prevBar.open : 0;
  const chgPct = prevBar && prevBar.open > 0 ? (chg / prevBar.open) * 100 : 0;

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0c0f14] text-white overflow-hidden select-none">
      {/* LIVE / LAST-SESSION ALL-MARKETS TICKER STRIP */}
      {Object.keys(liveTickers).length > 0 && (() => {
        const anyOpen = Object.values(liveTickers).some((t) => t.market_open);
        return (
        <div className="h-[24px] shrink-0 bg-[#070a10] border-b border-[#172030] px-2 flex items-center gap-3 overflow-x-auto [scrollbar-width:none] text-[10.5px]">
          <span
            className={`inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider shrink-0 ${
              anyOpen ? 'text-emerald-400' : 'text-amber-400'
            }`}
            title={anyOpen ? 'Global FX/Metals markets are open' : 'Markets are closed for the weekend — showing last session close prices'}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${anyOpen ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
            {anyOpen ? 'LIVE' : 'MKT CLOSED'}
          </span>
          {Object.values(liveTickers).map((tk) => {
            const up = tk.change_pct >= 0;
            const active = tk.symbol === symbol;
            return (
              <button
                key={tk.symbol}
                type="button"
                onClick={() => guardDrawings(() => openInstrumentInChart(tk.symbol, 'live'))}
                className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded shrink-0 transition ${
                  active ? 'bg-[#162136] text-white' : 'text-[#94a3b8] hover:text-white'
                }`}
                title={`Switch to ${tk.display_name} chart`}
              >
                <span className="font-semibold text-[#e2e8f0]">{tk.symbol}</span>
                <span className="font-mono tabular-nums text-white">
                  {tk.price.toLocaleString('en-US', {
                    minimumFractionDigits: tk.price_precision,
                    maximumFractionDigits: tk.price_precision,
                  })}
                </span>
                <span className={`font-mono font-semibold tabular-nums ${up ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {up ? '+' : ''}
                  {tk.change_pct.toFixed(2)}%
                </span>
              </button>
            );
          })}
        </div>
        );
      })()}

      {/* ACTIVE MAIN VIEW */}
      {activeView === 'halo' && (
        <HaloSuiteView
          instruments={instruments}
          liveTickers={liveTickers}
          requestedSubView={haloSubViewReq}
          onOpenChart={(sym) => {
            if (sym) {
              setSymbol(sym);
              if (liveMode) initLive(sym, timeframe);
              else initReplay(sym, 'DATE_TIME');
            }
            setActiveView('chart');
          }}
          onOpenDeskSettings={() => setSettingsOpen(true)}
          onAuthChanged={() => {
            initReplay(symbol, 'DATE_TIME');
            api.listSessions().then(setSessions).catch(() => {});
          }}
          onSubmitCommand={(query) => {
            void evaluateWebsiteVoiceQuery(query, {
              activeView,
              dockOpen,
              dockTab,
              symbol,
              displayName: spec?.display_name,
              precision,
              timeframe,
              chartType,
              layout: ws.state.layout,
              liveMode,
              replayActive: showReplayBar && !liveMode,
              isPlaying,
              speed,
              currentPrice: price,
              bid,
              ask,
              positions: state.positions || [],
              pendingOrders: state.pending_orders || [],
              trades: state.trades || [],
              analytics: state.analytics,
              instruments,
              activeIndicators,
              supportedIndicators: supportedInds,
              sessionsCount: sessions.length,
              notesCount: notes.length,
              unreadAlertsCount: newAlerts,
              liveTickers,
              liveNews,
            }).then((res) => {
              setInfoMsg(res.reply);
              handleVoiceAction(res);
            });
          }}
        />
      )}

      {activeView === 'watchlist' && (
        <WatchlistView
          instruments={instruments}
          tickers={liveTickers}
          activeSymbol={symbol}
          onSelectInstrument={openInstrumentInChart}
          onOpenDataTab={() => openDockSection('data')}
        />
      )}

      {activeView === 'explore' && (
        <ExploreView
          instruments={instruments}
          tickers={liveTickers}
          news={liveNews}
          positions={state.positions || []}
          analytics={state.analytics}
          trades={state.trades || []}
          sessions={sessions}
          onOpenInstrument={openInstrumentInChart}
          onOpenSessions={() => openDockSection('sessions')}
          onOpenData={() => openDockSection('data')}
          onOpenAnalytics={() => openDockSection('analytics')}
          onRestoreSession={handleRestoreSession}
        />
      )}

      {activeView === 'news' && (
        <NewsView
          news={liveNews}
          loading={newsLoading}
          onRefresh={() => refreshNews(true)}
          onOpenInstrument={(sym) => openInstrumentInChart(sym, 'live')}
        />
      )}

      {activeView === 'journal' && (
        <JournalView
          trades={state.trades || []}
          positions={state.positions || []}
          analytics={state.analytics}
          notes={notes}
          activeSymbol={symbol}
          activeSessionId={state.clock?.session_id}
          activeReplayTs={state.clock?.current_ts}
          onSaveNote={async (n) => {
            await api.saveNote(n);
            setNotes(await api.listNotes());
          }}
          onJumpToTimestamp={(sym, ts) => {
            setSymbol(sym);
            setActiveView('chart');
            initReplay(sym, 'DATE_TIME', ts);
          }}
        />
      )}

      {activeView === 'calendar' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <TradingCalendarView instruments={instruments} />
        </div>
      )}

      {activeView === 'backtest' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <BacktestView />
        </div>
      )}

      {activeView === 'profile' && (
        <ProfileView
          analytics={state.analytics}
          positionsCount={(state.positions || []).length}
          sessionsCount={sessions.length}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenSessions={() => openDockSection('sessions')}
          onOpenData={() => openDockSection('data')}
          onOpenAnalytics={() => openDockSection('analytics')}
          onAuthChanged={() => {
            initLive(symbol, timeframe);
            api.listSessions().then(setSessions).catch(() => {});
          }}
        />
      )}

      {activeView === 'chart' && (
        <>
          <WorkspaceToolbar
            workspace={ws.state}
            onLayout={(l) => void changeLayout(l)}
            onToggleSync={(key) => ws.dispatch({ type: 'set_sync', key, value: !ws.state.sync[key], frontierTs: state.clock?.current_ts ?? null })}
            onCompare={() => setCompareOpen(true)}
            onApply={(w, keep) => void applyWorkspace(w, keep)}
            onBuiltInDefault={() => defaultWorkspace(symbol, timeframe)}
            replayInstrument={symbol}
            modeBadge={liveMode ? { label: liveQuote?.market_open === false ? 'LIVE (MKT CLOSED)' : 'LIVE', tone: 'live' } : showReplayBar ? { label: state.clock?.status === 'COMPLETED' ? 'COMPLETED' : 'REPLAY', tone: state.clock?.status === 'COMPLETED' ? 'done' : 'replay' } : null}
          />
          <div className="relative flex-1 flex flex-col min-h-0 min-w-0 bg-[#0c0f14]">
            {/* Top-Left Transparent Header Overlay */}
            {showReplayBar && (
              <ReplayBar
                visible={showReplayBar}
                isPlaying={isPlaying}
                cutMode={cutMode}
                canStepBack={!!state.can_step_backward}
                speed={speed}
                timeframe={timeframe}
                candleCount={state.candles.length}
                rangeWindow={rangeWindow}
                updateInterval={updateInterval}
                currentTs={state.clock?.current_ts}
                minDate={minDate}
                maxDate={maxDate}
                onStartSelectBar={() => setCutMode(true)}
                onFirstDay={() => initReplay(symbol, 'FIRST_DAY')}
                onFullHistory={() => leaveReplay(false)}
                onRandomBar={() => initReplay(symbol, 'RANDOM_BAR')}
                onSelectDate={(iso) => {
                  const ts = Math.floor(new Date(`${iso}T00:00:00Z`).getTime() / 1000);
                  if (!isNaN(ts)) initReplay(symbol, 'DATE_TIME', ts);
                }}
                onChangeWindow={(w) => {
                  setRangeWindow(w);
                  initReplay(symbol, 'DATE_TIME', state.clock?.current_ts);
                }}
                onChangeInterval={async (iv) => {
                  setUpdateInterval(iv);
                  applyState(await api.setUpdateInterval(iv));
                }}
                onStepBack={async () => setState(await api.stepBackward())}
                onTogglePlay={async () => applyState(isPlaying ? await api.pause() : await api.play())}
                onStepForward={async () => applyState(await api.stepForward())}
                onRestart={async () => setState(await api.restart())}
                onChangeSpeed={async (s) => {
                  setSpeed(s);
                  applyState(await api.setSpeed(s));
                }}
                onSaveSession={async () => {
                  const n = window.prompt('Save Session:', `${symbol} ${new Date().toISOString().slice(0, 10)}`);
                  if (n) {
                    writeSavedDrawings(symbol, drawings);
                    await api.saveSession(n, drawings);
                    setSessions(await api.listSessions());
                    setInfoMsg(`Session "${n}" saved.`);
                  }
                }}
                onClose={() => guardDrawings(() => leaveReplay(true))}
              />
            )}
            {ws.state.layout === '1' && (<div className={`absolute ${showReplayBar ? 'top-9' : 'top-2'} left-2.5 z-20 pointer-events-auto`}>
              <div className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-[#e6b839] text-[#0c0f14] font-black text-[9px] flex items-center justify-center">
                  {symbol.slice(0, 2)}
                </span>
                <span className="font-semibold text-[13px] text-[#e6edf3] tracking-tight">
                  {spec?.display_name || symbol}
                </span>
                {liveMode && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wide bg-[#089981] text-white flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    {liveQuote?.market_open === false ? 'LIVE (MKT CLOSED)' : 'LIVE'}
                  </span>
                )}
                {showReplayBar && !liveMode && (
                  <span className={`px-1 py-0.5 rounded text-[9px] font-bold tracking-wide ${state.clock?.status === 'COMPLETED' ? 'bg-[#089981] text-white' : 'bg-[#2962ff] text-white'}`}>
                    {state.clock?.status === 'COMPLETED' ? 'COMPLETED' : 'REPLAY'}
                  </span>
                )}
                <span className={`text-[11px] font-mono font-medium ml-1 ${chg >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                  {price !== null ? price.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision }) : '--'}{' '}
                  {chg >= 0 ? '+' : ''}{chg.toFixed(precision)} ({chgPct >= 0 ? '+' : ''}{chgPct.toFixed(2)}%)
                </span>
                <button
                  onClick={() => setShowOhlcOverlay((v) => !v)}
                  className="w-5 h-5 rounded border border-white/15 bg-[#131722]/70 flex items-center justify-center text-[#9ca3af] hover:text-white"
                  title="Toggle OHLC & Active Indicators"
                >
                  {showOhlcOverlay ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                </button>
              </div>
              {showOhlcOverlay && lastBar && (
                <div className="mt-1 px-2 py-1 rounded bg-[#131722]/90 border border-white/10 text-[10.5px] font-mono text-[#cbd5e1] space-y-1">
                  <div>
                    O {lastBar.open.toFixed(precision)} H {lastBar.high.toFixed(precision)} L {lastBar.low.toFixed(precision)} C {lastBar.close.toFixed(precision)}
                  </div>
                  {activeIndicators.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {activeIndicators.map((ind) => (
                        <span key={ind.id} className="px-1 py-0.5 rounded bg-white/10 text-[9.5px]">
                          {ind.name}{ind.params?.period ? `(${ind.params.period})` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>)}

            {savePrompt && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60">
                <div className="relative w-[320px] rounded-2xl border border-[#2c3548] bg-[#131823] text-white p-5 shadow-2xl">
                  <button onClick={() => setSavePrompt(null)} className="absolute top-3 right-3 text-[#94a3b8] hover:text-white" aria-label="Cancel">
                    <X size={15} />
                  </button>
                  <div className="font-semibold text-[15px]">Save drawings?</div>
                  <div className="mt-1 text-[12px] text-[#94a3b8]">
                    You have drawings on {symbol} that are not saved. Yes keeps them for next time. No discards them.
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button onClick={savePrompt.onYes} className="flex-1 py-2 rounded-lg bg-[#2962ff] hover:bg-[#1e53e5] font-semibold">Yes, save</button>
                    <button onClick={savePrompt.onNo} className="flex-1 py-2 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] font-semibold">No, discard</button>
                  </div>
                </div>
              </div>
            )}

            {resumePrompt && (
              <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60">
                <div className="w-[300px] rounded-2xl border border-[#2c3548] bg-[#131823] text-white p-4 shadow-2xl">
                  <div className="font-bold text-[14px]">Continue Bar Replay?</div>
                  <div className="text-[11.5px] text-[#94a3b8] mt-1 font-mono">
                    {resumePrompt.symbol} · {resumePrompt.timeframe} · {new Date(resumePrompt.ts * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC
                  </div>
                  <div className="mt-4 flex gap-2 text-xs">
                    <button onClick={() => continueLastReplay(resumePrompt)} className="flex-1 py-1.5 rounded-lg bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold">
                      Continue
                    </button>
                    <button onClick={startNewReplay} className="flex-1 py-1.5 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] text-[#cbd5e1] font-semibold">
                      Start new
                    </button>
                  </div>
                </div>
              </div>
            )}

            <FloatingDrawingPill visible={showFavPill} pos={pillPos} activeTool={activeTool} onMove={setPillPos} onSelectTool={setActiveTool} />

            {/* Compact Dark More Popover: Chart Types, 21 Zero-Lookahead Indicators & Dock Shortcuts */}
            {moreMenuOpen && (
              <div className="absolute bottom-2 right-2 z-40 w-[268px] max-h-[75%] overflow-y-auto bg-[#131823]/95 text-[#e2e8f0] border border-[#283144] rounded-xl shadow-2xl p-2.5 space-y-2.5 text-[11px] backdrop-blur">
                <div className="flex items-center justify-between border-b border-[#222a3a] pb-1.5">
                  <span className="font-semibold flex items-center gap-1.5"><Activity size={13} /> Chart &amp; Indicators</span>
                  <button onClick={() => setMoreMenuOpen(false)} className="p-0.5 rounded hover:bg-[#1e2636] text-[#94a3b8] hover:text-white"><X size={13} /></button>
                </div>

                <div>
                  <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Chart Type</div>
                  <div className="grid grid-cols-5 gap-1">
                    {CHART_TYPES.map((ct) => (
                      <button
                        key={ct}
                        onClick={() => setChartType(ct)}
                        className={`py-1 rounded text-[9.5px] font-semibold ${chartType === ct ? 'bg-[#2962ff] text-white' : 'bg-[#1a2130] text-[#cbd5e1] hover:bg-[#242d40]'}`}
                      >
                        {ct.slice(0, 4)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Non-Overlapping Strategy Set</div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      onClick={() =>
                        pushIndicators([
                          { id: `IND-${Date.now()}-EMA50`, name: 'EMA', params: { period: 50 }, visible: true },
                          { id: `IND-${Date.now() + 1}-EMA200`, name: 'EMA', params: { period: 200 }, visible: true },
                          { id: `IND-${Date.now() + 2}-ADX14`, name: 'ADX', params: { period: 14 }, visible: true },
                          { id: `IND-${Date.now() + 3}-RSI14`, name: 'RSI', params: { period: 14 }, visible: true },
                          { id: `IND-${Date.now() + 4}-ATR14`, name: 'ATR', params: { period: 14 }, visible: true },
                        ])
                      }
                      className="py-1 px-1.5 rounded bg-[#1a2130] hover:bg-[#2962ff] text-[#e2e8f0] hover:text-white text-[9.5px] font-semibold text-left transition"
                      title="Trend: EMA(50)+EMA(200) · Strength: ADX(14) · Timing: RSI(14) · Risk: ATR(14)"
                    >
                      Core 4 (EMA 50/200, ADX, RSI, ATR)
                    </button>
                    <button
                      onClick={() =>
                        pushIndicators([
                          { id: `IND-${Date.now()}-EMA50`, name: 'EMA', params: { period: 50 }, visible: true },
                          { id: `IND-${Date.now() + 1}-EMA200`, name: 'EMA', params: { period: 200 }, visible: true },
                          { id: `IND-${Date.now() + 2}-VWAP`, name: 'VWAP', params: {}, visible: true },
                          { id: `IND-${Date.now() + 3}-ADX14`, name: 'ADX', params: { period: 14 }, visible: true },
                          { id: `IND-${Date.now() + 4}-RSI14`, name: 'RSI', params: { period: 14 }, visible: true },
                          { id: `IND-${Date.now() + 5}-ATR14`, name: 'ATR', params: { period: 14 }, visible: true },
                        ])
                      }
                      className="py-1 px-1.5 rounded bg-[#1a2130] hover:bg-[#2962ff] text-[#e2e8f0] hover:text-white text-[9.5px] font-semibold text-left transition"
                      title="Core 4 non-overlapping indicators + volume-weighted VWAP"
                    >
                      Core 4 + VWAP (Volume)
                    </button>
                  </div>
                </div>

                {activeIndicators.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-[#94a3b8]">
                      <span>Active Indicators</span>
                      <button onClick={() => pushIndicators([])} className="text-[9.5px] text-[#f23645] hover:underline">
                        Clear all
                      </button>
                    </div>
                    {activeIndicators.map((cfg) => (
                      <div key={cfg.id} className="flex items-center justify-between gap-1 bg-[#1a2130] px-2 py-1 rounded">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-semibold truncate">{cfg.name}</span>
                          {cfg.params?.period !== undefined && (
                            <input
                              type="number"
                              min="2"
                              max="500"
                              value={cfg.params.period}
                              onChange={(e) => {
                                const pVal = Math.max(2, Math.min(500, Number(e.target.value) || cfg.params.period));
                                pushIndicators(
                                  activeIndicators.map((a) => (a.id === cfg.id ? { ...a, params: { ...a.params, period: pVal } } : a))
                                );
                              }}
                              className="w-11 bg-[#0c1018] border border-[#283144] rounded px-1 py-0.5 text-[9.5px] font-mono text-white outline-none"
                              title="Indicator Period"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button onClick={() => pushIndicators(activeIndicators.map((a) => (a.id === cfg.id ? { ...a, visible: !a.visible } : a)))} className="p-0.5 text-[#94a3b8] hover:text-white">
                            {cfg.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                          </button>
                          <button onClick={() => pushIndicators(activeIndicators.filter((a) => a.id !== cfg.id))} className="p-0.5 text-[#f23645]">
                            <X size={11} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <div className="text-[10px] font-semibold text-[#94a3b8] mb-1">Add Indicator (21 Supported)</div>
                  <div className="grid grid-cols-3 gap-1 max-h-[132px] overflow-y-auto">
                    {supportedInds.map((name) => (
                      <button
                        key={name}
                        onClick={() => pushIndicators([...activeIndicators, { id: `IND-${Date.now()}-${name}`, name, params: { ...(DEFAULT_PARAMS[name] || {}) }, visible: true }])}
                        className="flex items-center justify-between px-1.5 py-1 rounded bg-[#1a2130] hover:bg-[#242d40] text-[9.5px] font-medium"
                      >
                        <span className="truncate">{name}</span>
                        <Plus size={10} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-[#222a3a]">
                  <button onClick={() => { setMoreMenuOpen(false); openDockSection('positions'); }} className="py-1 rounded bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold">Positions / Orders</button>
                  <button onClick={() => { setMoreMenuOpen(false); openDockSection('data'); }} className="py-1 rounded bg-[#1a2130] hover:bg-[#242d40] text-[#cbd5e1] font-semibold">Historical Data</button>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="absolute top-2 right-24 z-30 bg-[#f23645] text-white text-xs px-3 py-1 rounded-lg shadow-lg">
                {errorMsg}
              </div>
            )}

            {infoMsg && !errorMsg && (
              <div className="absolute top-10 right-3 left-3 z-30 bg-[#131823] border border-[#2962ff] text-[#cbd5e1] text-xs px-3 py-1.5 rounded-lg shadow-lg">
                {infoMsg}
              </div>
            )}

            {ws.state.layout === '1' ? (
            <CandlestickChart
              candles={state.candles || []}
              indicators={state.indicators || []}
              chartType={chartType}
              precision={precision}
              positions={state.positions || []}
              symbol={symbol}
              timeframeLabel={timeframe}
              accountBalance={acc?.current_balance ?? 100000}
              cutMode={cutMode}
              hasOlder={!!state.has_older}
              onNeedOlder={loadOlderHistory}
              activeTool={activeTool}
              drawings={drawings}
              onSelectStartBar={(ts) => {
                setCutMode(false);
                initReplay(symbol, 'SELECT_BAR', ts);
              }}
              onAddDrawing={async (d) => {
                setDrawings((p) => [...p, d]);
                setRedoStack([]);
                setActiveTool('cursor');
              }}
              onUpdateDrawing={async (d) => {
                setDrawings((p) => p.map((x) => (x.id === d.id ? d : x)));
              }}
              onDeleteDrawing={async (id) => {
                setDrawings((p) => p.filter((x) => x.id !== id));
              }}
              onModifyPosition={(posId, body) => runAction(async () => setState(await api.modifyPosition(posId, body)))}
              onClosePosition={(posId) => runAction(async () => setState((await api.closePosition(posId, 1.0)).state))}
              onExecuteFromTool={(dir, sl, tp) => placeQuick(dir, sl, tp)}
            />
            ) : (
            <MultiChartWorkspace
              workspace={ws.state}
              dispatch={ws.dispatch}
              instruments={instruments}
              supportedIndicators={supportedInds}
              indicatorDefaults={DEFAULT_PARAMS}
              frontierTs={state.clock?.current_ts ?? null}
              refreshKey={`${state.clock?.current_ts ?? ''}|${state.live_quote?.timestamp ?? ''}|${state.live_quote?.price ?? ''}|${state.clock?.status ?? ''}`}
              enabled={ws.hydrated}
              cutMode={cutMode}
              activeTool={activeTool}
              accountBalance={acc?.current_balance ?? 100000}
              positions={state.positions || []}
              onSelectStartBar={(sym, tf, ts) => void selectBarInPane(sym, tf, ts)}
              onDrawingAdded={() => setActiveTool('cursor')}
              onExecuteFromTool={(dir, sl, tp) => placeQuick(dir, sl, tp)}
              onModifyPosition={(posId, body) => runAction(async () => setState(await api.modifyPosition(posId, body)))}
              onClosePosition={(posId) => runAction(async () => setState((await api.closePosition(posId, 1.0)).state))}
            />
            )}

            {compareOpen && (
              <ComparePanel instruments={instruments} defaultTimeframe={timeframe} onClose={() => setCompareOpen(false)} />
            )}

            <OrderTicketDrawer
              open={orderOpen}
              symbol={symbol}
              currentPrice={price}
              precision={precision}
              sizeValue={sizeValue}
              sizingMode={sizingMode}
              leverage={leverage}
              onChangeSizeValue={setSizeValue}
              onChangeSizingMode={setSizingMode}
              onChangeLeverage={setLeverage}
              onClose={() => setOrderOpen(false)}
              onSubmit={async (p) => setState((await api.placeOrder(p)).state)}
            />
          </div>

          {dockOpen && (
            <BottomWorkspaceDock
              open={dockOpen}
              tab={dockTab}
              positions={state.positions || []}
              pendingOrders={state.pending_orders || []}
              trades={state.trades || []}
              analytics={state.analytics}
              instruments={instruments}
              sessions={sessions}
              notes={notes}
              activeSymbol={symbol}
              activeSessionId={state.clock?.session_id}
              activeReplayTs={state.clock?.current_ts}
              extraTabs={[
                { id: 'alerts', label: newAlerts > 0 ? `Alerts (${newAlerts} new)` : 'Alerts' },
                { id: 'volume', label: 'Volume' },
                { id: 'indicators', label: `Indicators (${customSignals.length} on chart)` },
              ]}
              extraPanels={{
                alerts: <AlertCenter symbol={symbol} timeframe={timeframe} instruments={instruments} liveEvents={alertFeed} />,
                volume: <VolumeAnalysisPanel symbol={symbol} timeframe={timeframe} />,
                indicators: <CustomIndicatorBuilder appliedKeys={customSignals.map((x) => configKey(x.config))} onApply={applyCustomSignal} onUnapply={unapplyCustomSignal} />,
              }}
              onToggleOpen={() => setDockOpen(false)}
              onSelectTab={setDockTab}
              onModifyPosition={(id, b) => runAction(async () => setState(await api.modifyPosition(id, b)))}
              onReversePosition={(id) => runAction(async () => setState((await api.reversePosition(id)).state))}
              onClosePosition={(id, f) => runAction(async () => setState((await api.closePosition(id, f)).state))}
              onModifyOrder={(id, b) => runAction(async () => setState(await api.modifyOrder(id, b)))}
              onCancelOrder={(id) => runAction(async () => setState(await api.cancelOrder(id)))}
              onImportFile={async (s, f, inc) => {
                await api.importFile(s, f, inc);
                setInstruments(await api.listInstruments());
                if (s === symbol) await initReplay(s, 'DATE_TIME');
              }}
              onRestoreSession={handleRestoreSession}
              onDeleteSession={async (id) => {
                await api.deleteSession(id);
                setSessions(await api.listSessions());
              }}
              onSaveNote={async (n) => {
                await api.saveNote(n);
                setNotes(await api.listNotes());
              }}
              onJumpToTimestamp={(s, ts) => {
                setSymbol(s);
                initReplay(s, 'DATE_TIME', ts);
              }}
            />
          )}
        </>
      )}

      {/* COMPACT DARK CHART CONTROL STRIP + SLIM 5-TAB NAVIGATION BAR */}
      <div className="bg-[#10141d] text-[#d1d4dc] border-t border-[#1e2636] shrink-0 z-30">
        {activeView === 'chart' && (
          <div className="h-8 px-2 flex items-center justify-between gap-1.5 text-xs overflow-x-auto">
            {/* Left Cluster: Symbol, Timeframe, Drawing, Replay, Positions, Indicators, Save/Undo/Redo */}
            <div className="flex items-center gap-1 shrink-0">
              <select
                value={symbol}
                onChange={(e) => {
                  const next = e.target.value;
                  guardDrawings(() => {
                    setSymbol(next);
                    if (liveMode) initLive(next, timeframe);
                    else initReplay(next, 'DATE_TIME');
                  });
                }}
                className="h-6 px-1 rounded bg-[#171d2a] border border-[#242e42] font-bold text-[11px] text-white outline-none cursor-pointer"
              >
                {instruments.map((i) => (
                  <option key={i.symbol} value={i.symbol}>{i.symbol.replace('/', '')}</option>
                ))}
              </select>

              {ws.state.layout === '1' && (<div className="relative">
                <button
                  onClick={() => setShowTfMenu((v) => !v)}
                  className="h-6 px-1.5 rounded bg-[#171d2a] hover:bg-[#1f2738] border border-[#242e42] font-semibold text-[11px] text-[#e2e8f0]"
                >
                  {timeframe}
                </button>
                {showTfMenu && (
                  <div className="fixed bottom-16 left-14 bg-[#131823] border border-[#283144] rounded-lg shadow-2xl p-1 flex gap-0.5 z-50">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        onClick={async () => {
                          setShowTfMenu(false);
                          setTimeframe(tf);
                          if (tf === '1m' || tf === '5m') {
                            if (['1Y', '2Y', '3Y'].includes(rangeWindow)) setRangeWindow('6M');
                          } else if (rangeWindow === '6M') {
                            setRangeWindow('3Y');
                          }
                          const switched = await api.switchTimeframe(tf);
                          setState(switched);
                          if (switched.notice) setInfoMsg(switched.notice);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[10.5px] font-semibold ${timeframe === tf ? 'bg-[#2962ff] text-white' : 'text-[#cbd5e1] hover:bg-[#1e2636]'}`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                )}
              </div>)}

              <button
                onClick={() => setShowFavPill((v) => !v)}
                className={`w-6 h-6 rounded flex items-center justify-center ${showFavPill ? 'bg-[#1e2636] text-[#5b8cff]' : 'text-[#94a3b8] hover:bg-[#1a2130] hover:text-white'}`}
                title="Drawing Tools"
              >
                <PenTool size={12} />
              </button>

              <button
                onClick={() => guardDrawings(() => { void toggleLiveChart(); })}
                className={`h-6 px-2 rounded font-semibold text-[10.5px] flex items-center gap-1 transition ${
                  liveMode
                    ? 'bg-[#089981] text-white'
                    : 'bg-[#171d2a] hover:bg-[#1f2738] border border-[#242e42] text-[#cbd5e1]'
                }`}
                title="Toggle Free Live Market Chart"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${liveMode ? 'bg-white animate-pulse' : 'bg-[#089981]'}`} />
                <span>Live</span>
              </button>

              <button
                onClick={() => (showReplayBar ? guardDrawings(() => leaveReplay(true)) : guardDrawings(() => { void enterReplay(); }))}
                className={`h-6 px-2 rounded font-semibold text-[10.5px] transition ${showReplayBar ? 'bg-[#2962ff] text-white' : 'bg-[#171d2a] hover:bg-[#1f2738] border border-[#242e42] text-[#cbd5e1]'}`}
                title="Bar Replay"
              >
                Replay
              </button>

              <button
                onClick={() => setDockOpen((v) => !v)}
                className={`h-6 px-1.5 rounded text-[10.5px] font-medium transition ${dockOpen ? 'bg-[#1e2636] text-white' : 'text-[#94a3b8] hover:bg-[#1a2130] hover:text-white'}`}
                title="Positions & Workspace Dock"
              >
                Pos{(state.positions?.length ?? 0) > 0 ? ` (${state.positions!.length})` : ''}
              </button>

              {ws.state.layout === '1' && (<button
                onClick={() => setMoreMenuOpen((v) => !v)}
                className={`w-6 h-6 rounded flex items-center justify-center ${moreMenuOpen ? 'bg-[#1e2636] text-[#5b8cff]' : 'text-[#94a3b8] hover:bg-[#1a2130] hover:text-white'}`}
                title="Indicators & Chart Settings"
              >
                <MoreHorizontal size={13} />
              </button>)}

              {ws.state.layout === '1' && (<>
              <button
                onClick={() => {
                  writeSavedDrawings(symbol, drawings);
                  setInfoMsg('Drawings saved for ' + symbol);
                }}
                disabled={!drawingsUnsaved()}
                className="w-6 h-6 rounded flex items-center justify-center text-[#94a3b8] hover:bg-[#1a2130] hover:text-white disabled:opacity-25"
                title="Save drawings"
              >
                <Save size={12} />
              </button>
              <button
                onClick={async () => {
                  if (!drawings.length) return;
                  const last = drawings[drawings.length - 1];
                  setDrawings((p) => p.slice(0, -1));
                  setRedoStack((r) => [...r, last]);
                }}
                disabled={!drawings.length}
                className="w-6 h-6 rounded flex items-center justify-center text-[#94a3b8] hover:bg-[#1a2130] hover:text-white disabled:opacity-25"
                title="Undo"
              >
                <Undo2 size={12} />
              </button>
              <button
                onClick={async () => {
                  if (!redoStack.length) return;
                  const it = redoStack[redoStack.length - 1];
                  setRedoStack((r) => r.slice(0, -1));
                  setDrawings((p) => [...p, it]);
                }}
                disabled={!redoStack.length}
                className="w-6 h-6 rounded flex items-center justify-center text-[#94a3b8] hover:bg-[#1a2130] hover:text-white disabled:opacity-25"
                title="Redo"
              >
                <Redo2 size={12} />
              </button>
              </>)}
            </div>

            {/* Right Cluster: Compact Quick Sell / Lots|Units Size / Buy / Ticket */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => placeQuick('SHORT')}
                disabled={bid === null}
                className="h-6 px-2 rounded bg-[#f23645] hover:bg-[#dc2626] text-white text-[10.5px] font-semibold font-mono flex items-center gap-1 disabled:opacity-40"
                title="Quick Market Sell"
              >
                <span>Sell</span>
                <span>{bid !== null ? bid.toFixed(precision) : '--'}</span>
              </button>

              <div className="flex items-center h-6 rounded bg-[#0c0f14] border border-[#242e42] overflow-hidden">
                <input
                  type="number"
                  step={sizingMode === 'LOTS' ? '0.01' : '1'}
                  min={sizingMode === 'LOTS' ? '0.01' : '1'}
                  value={sizeValue}
                  onChange={(e) => setSizeValue(e.target.value)}
                  className="w-12 h-full px-1 text-center bg-transparent text-[10.5px] font-mono text-white outline-none"
                  title={sizingMode === 'LOTS' ? 'Order size in Lots' : 'Order size in Units'}
                />
                <button
                  type="button"
                  onClick={() => {
                    const next: TicketSizingMode = sizingMode === 'LOTS' ? 'UNITS' : 'LOTS';
                    setSizingMode(next);
                    setSizeValue(next === 'LOTS' ? '0.10' : '10');
                  }}
                  className="h-full px-1.5 bg-[#1a2130] hover:bg-[#252f44] text-[9.5px] font-semibold text-[#94a3b8] hover:text-white border-l border-[#242e42]"
                  title="Switch between Lots and Units"
                >
                  {sizingMode === 'LOTS' ? 'Lots' : 'Units'}
                </button>
              </div>

              <button
                onClick={() => placeQuick('LONG')}
                disabled={ask === null}
                className="h-6 px-2 rounded bg-[#2962ff] hover:bg-[#1e53e5] text-white text-[10.5px] font-semibold font-mono flex items-center gap-1 disabled:opacity-40"
                title="Quick Market Buy"
              >
                <span>Buy</span>
                <span>{ask !== null ? ask.toFixed(precision) : '--'}</span>
              </button>

              <button
                onClick={() => setOrderOpen((v) => !v)}
                className={`w-6 h-6 rounded flex items-center justify-center ${orderOpen ? 'bg-[#1e2636] text-[#5b8cff]' : 'text-[#94a3b8] hover:bg-[#1a2130] hover:text-white'}`}
                title="Order Ticket"
              >
                <ChevronUp size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Slim 9-Tab Obsidian Bottom Navigation */}
        <nav className="h-[34px] grid grid-cols-9 bg-[#070708] border-t border-[#1f1f23] px-1 text-[10.5px] font-medium">
          {(
            [
              ['halo', 'Search', <Sparkles size={13} />],
              ['watchlist', 'Watchlist', <List size={13} />],
              ['chart', 'Chart', <LineChart size={13} />],
              ['explore', 'Explore', <Compass size={13} />],
              ['news', 'News', <Newspaper size={13} />],
              ['journal', 'Journal', <BookOpen size={13} />],
              ['calendar', 'Calendar', <CalendarDays size={13} />],
              ['backtest', 'Backtest', <FlaskConical size={13} />],
              ['profile', 'Profile', <User size={13} />],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              onClick={() => setActiveView(id)}
              className={`my-1 mx-0.5 rounded-full flex items-center justify-center gap-1 transition ${
                activeView === id
                  ? 'bg-white/15 text-white font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>

      <VoiceOrbAssistant
        context={{
          activeView,
          dockOpen,
          dockTab,
          symbol,
          displayName: spec?.display_name,
          precision,
          timeframe,
          chartType,
          layout: ws.state.layout,
          liveMode,
          replayActive: showReplayBar && !liveMode,
          isPlaying,
          speed,
          currentPrice: price,
          bid,
          ask,
          positions: state.positions || [],
          pendingOrders: state.pending_orders || [],
          trades: state.trades || [],
          analytics: state.analytics,
          instruments,
          activeIndicators,
          supportedIndicators: supportedInds,
          sessionsCount: sessions.length,
          notesCount: notes.length,
          unreadAlertsCount: newAlerts,
          liveTickers,
          liveNews,
        }}
        onExecuteResult={handleVoiceAction}
      />

      <SettingsModal
        open={settingsOpen}
        currentInitialCapital={acc?.initial_capital ?? 100000}
        onClose={() => setSettingsOpen(false)}
        onCreateAccount={async (c, n) => setState(await api.createAccount(c, n))}
        onAuthChanged={() => {
          initReplay(symbol, 'DATE_TIME');
          api.listSessions().then(setSessions).catch(() => {});
        }}
      />
    </div>
  );
}
