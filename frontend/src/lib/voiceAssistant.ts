import type { DockTab } from '../components/panels/BottomWorkspaceDock';
import type {
  AnalyticsPayload,
  ChartType,
  IndicatorConfig,
  InstrumentSpec,
  LiveNewsItem,
  MarketTickerSnapshot,
  OpenPosition,
  PendingOrder,
  Timeframe,
  TradeRecord,
} from '../types/simulator';
import type { LayoutId } from '../types/workspace';

export type AssistantMainView =
  | 'halo'
  | 'watchlist'
  | 'chart'
  | 'explore'
  | 'news'
  | 'journal'
  | 'calendar'
  | 'backtest'
  | 'profile';

export type VoiceWebsiteCommand =
  | { type: 'navigate_view'; view: AssistantMainView }
  | { type: 'navigate_halo_subview'; subView: 'search' | 'auth' | 'settings'; authMode?: 'signup' | 'signin' }
  | { type: 'open_dock'; tab: DockTab }
  | { type: 'close_dock' }
  | { type: 'open_settings' }
  | { type: 'open_order_ticket' }
  | { type: 'open_compare' }
  | { type: 'switch_instrument'; symbol: string }
  | { type: 'switch_timeframe'; timeframe: Timeframe }
  | { type: 'switch_chart_type'; chartType: ChartType }
  | { type: 'switch_layout'; layout: LayoutId }
  | { type: 'toggle_drawings'; show?: boolean }
  | { type: 'save_drawings' }
  | { type: 'undo_drawing' }
  | { type: 'redo_drawing' }
  | { type: 'toggle_ohlc'; show?: boolean }
  | { type: 'enter_replay' }
  | { type: 'leave_replay' }
  | { type: 'play_replay' }
  | { type: 'pause_replay' }
  | { type: 'restart_replay' }
  | { type: 'step_forward' }
  | { type: 'step_backward' }
  | { type: 'set_speed'; speed: number }
  | { type: 'toggle_live'; enable: boolean }
  | { type: 'add_indicator'; name: string }
  | { type: 'apply_core4'; withVwap: boolean }
  | { type: 'clear_indicators' }
  | { type: 'place_quick_order'; direction: 'LONG' | 'SHORT' }
  | {
      type: 'place_order';
      symbol: string;
      direction: 'LONG' | 'SHORT';
      order_type: 'MARKET' | 'LIMIT' | 'STOP';
      trigger_price?: number;
      stop_loss?: number | null;
      take_profit?: number | null;
      lots?: number;
      margin?: number;
    }
  | { type: 'close_all_positions' }
  | { type: 'dismiss_orb' };

export interface VoiceActionResult {
  action: 'navigate' | 'answer';
  path?: string;
  reply: string;
  command?: VoiceWebsiteCommand;
  /** Several actions to run one after another (multi-step requests). */
  commands?: VoiceWebsiteCommand[];
  /** Number of steps the request was split into (1 for simple requests). */
  stepCount?: number;
  /** How long the orb should visibly think before acting, in ms. */
  thinkMs?: number;
}

export interface WakeWordParseResult {
  matched: boolean;
  remainder: string;
}

export interface WebsiteVoiceContext {
  activeView: AssistantMainView;
  dockOpen: boolean;
  dockTab: DockTab;
  symbol: string;
  displayName?: string;
  precision: number;
  timeframe: Timeframe;
  chartType: ChartType;
  layout: LayoutId;
  liveMode: boolean;
  replayActive: boolean;
  isPlaying: boolean;
  speed: number;
  currentPrice: number | null;
  bid: number | null;
  ask: number | null;
  positions: OpenPosition[];
  pendingOrders: PendingOrder[];
  trades: TradeRecord[];
  analytics?: AnalyticsPayload;
  instruments: InstrumentSpec[];
  activeIndicators: IndicatorConfig[];
  supportedIndicators: string[];
  sessionsCount: number;
  notesCount: number;
  unreadAlertsCount: number;
  liveTickers?: Record<string, MarketTickerSnapshot>;
  liveNews?: LiveNewsItem[];
}

export const WAKE_WORD_DISPLAY = 'Orb';

const DISMISS_ORB_PHRASE_REGEX =
  /\b(?:hide|close|dismiss|minimize|exit)\s+(?:the\s+|this\s+)?orbs?\b/i;

const WAKE_PHRASE_REGEX =
  /(?:^|[\s,!.?-]+)(?:(?:hey|hay|hi|hello|okay|ok|yo)[\s,!.?-]+)?orbs?\b/i;

const WAKE_FILLER_ONLY_REGEX =
  /^(?:[\s,!.?:\-]+)?(?:help(?:\s+me)?(?:\s+out)?|please|now|right\s+now|here|bro|buddy|there|with\s+my\s+work|from\s+my\s+work|with\s+this|with\s+something)?[\s,!.?:\-]*$/i;

/**
 * Detects the "Orb" wake command (including "Orb", "Hey Orb", "Hi Orb", "Okay Orb")
 * and extracts any follow-up command spoken in the same breath
 * (e.g. "Orb, open my journal" -> remainder: "open my journal").
 */
export function parseWakeWord(rawText: string): WakeWordParseResult {
  const input = rawText.trim();
  if (!input) return { matched: false, remainder: '' };
  if (DISMISS_ORB_PHRASE_REGEX.test(input)) {
    return { matched: false, remainder: input };
  }

  const match = WAKE_PHRASE_REGEX.exec(input);
  if (!match) {
    return { matched: false, remainder: input };
  }

  const tail = input.slice(match.index + match[0].length);
  if (WAKE_FILLER_ONLY_REGEX.test(tail)) {
    return { matched: true, remainder: '' };
  }

  const cleanedTail = tail
    .replace(/^[\s,!.?:\-]+/, '')
    .replace(/^(?:help\s+me\s+(?:to\s+|with\s+)?|please\s+|can\s+you\s+|could\s+you\s+|to\s+)/i, '')
    .trim();

  if (WAKE_FILLER_ONLY_REGEX.test(cleanedTail)) {
    return { matched: true, remainder: '' };
  }

  return { matched: true, remainder: cleanedTail };
}

const WEBSITE_ONLY_REFUSAL =
  "I only answer questions and perform actions inside TradingView 2.0 on this website. You can ask me to place orders (like 'buy gold when it reaches 3500 with stop loss 3450 and take profit 3700'), open any page ('open watchlist', 'open search', 'open journal', 'open backtest', 'check my stats'), or check live prices.";

const EXTERNAL_SITE_PATTERNS =
  /\b(youtube|google|gmail|facebook|instagram|tiktok|netflix|amazon|spotify|whatsapp|twitter|reddit|wikipedia|chatgpt|weather|forecast|temperature|recipe|cooking|movie|football|cricket|basketball|president|prime minister|election|joke|poem|horoscope)\b/i;

const INSTRUMENT_ALIASES: { symbol: string; label: string; patterns: RegExp[] }[] = [
  { symbol: 'XAU/USD', label: 'Gold (XAU/USD)', patterns: [/\bxau\s*\/?\s*usd\b/i, /\bxau\b/i, /\bgold\b/i] },
  { symbol: 'XAG/USD', label: 'Silver (XAG/USD)', patterns: [/\bxag\s*\/?\s*usd\b/i, /\bxag\b/i, /\bsilver\b/i] },
  { symbol: 'USOIL', label: 'WTI Crude Oil (USOIL)', patterns: [/\bus\s*oil\b/i, /\busoil\b/i, /\bwti\b/i, /\bcrude(\s+oil)?\b/i, /\boil\b/i] },
  { symbol: 'EUR/USD', label: 'EUR/USD', patterns: [/\beur\s*\/?\s*usd\b/i, /\beuro\s+dollar\b/i, /\beuro\b/i] },
  { symbol: 'GBP/USD', label: 'GBP/USD', patterns: [/\bgbp\s*\/?\s*usd\b/i, /\bpound\s+dollar\b/i, /\bbritish\s+pound\b/i, /\bcable\b/i, /\bsterling\b/i] },
  { symbol: 'USD/JPY', label: 'USD/JPY', patterns: [/\busd\s*\/?\s*jpy\b/i, /\bdollar\s+yen\b/i, /\byen\b/i] },
  { symbol: 'USD/CHF', label: 'USD/CHF', patterns: [/\busd\s*\/?\s*chf\b/i, /\bdollar\s+swiss\b/i, /\bswiss\s+franc\b/i, /\bswissy\b/i] },
  { symbol: 'AUD/USD', label: 'AUD/USD', patterns: [/\baud\s*\/?\s*usd\b/i, /\baussie(\s+dollar)?\b/i] },
  { symbol: 'NZD/USD', label: 'NZD/USD', patterns: [/\bnzd\s*\/?\s*usd\b/i, /\bkiwi(\s+dollar)?\b/i] },
  { symbol: 'USD/INR', label: 'USD/INR', patterns: [/\busd\s*\/?\s*inr\b/i, /\bdollar\s+rupee\b/i, /\brupee\b/i] },
  { symbol: 'NAS100', label: 'Nasdaq 100 (NAS100)', patterns: [/\bnas\s*100\b/i, /\bnasdaq(\s*100)?\b/i, /\bndx\b/i, /\bus\s*100\b/i, /\btech\s*100\b/i] },
];

const INDICATOR_ALIASES: { name: string; label: string; pattern: RegExp }[] = [
  { name: 'STOCH_RSI', label: 'Stochastic RSI', pattern: /\b(stoch(astic)?\s*rsi)\b/i },
  { name: 'BOLLINGER', label: 'Bollinger Bands', pattern: /\b(bollinger(\s+bands)?|bbands)\b/i },
  { name: 'SUPERTREND', label: 'Supertrend', pattern: /\b(super\s*trend)\b/i },
  { name: 'ICHIMOKU', label: 'Ichimoku Cloud', pattern: /\b(ichimoku(\s+cloud)?)\b/i },
  { name: 'FIBONACCI', label: 'Fibonacci', pattern: /\b(fibonacci)\b/i },
  { name: 'DONCHIAN', label: 'Donchian Channel', pattern: /\b(donchian(\s+channel)?)\b/i },
  { name: 'STOCHASTIC', label: 'Stochastic', pattern: /\b(stochastic)\b/i },
  { name: 'MOMENTUM', label: 'Momentum', pattern: /\b(momentum)\b/i },
  { name: 'PSAR', label: 'Parabolic SAR', pattern: /\b(parabolic\s*sar|psar)\b/i },
  { name: 'VWAP', label: 'VWAP', pattern: /\b(vwap|volume\s+weighted\s+average\s+price)\b/i },
  { name: 'MACD', label: 'MACD', pattern: /\b(macd)\b/i },
  { name: 'EMA', label: 'EMA', pattern: /\b(ema|exponential\s+moving\s+average)\b/i },
  { name: 'SMA', label: 'SMA', pattern: /\b(sma|simple\s+moving\s+average)\b/i },
  { name: 'WMA', label: 'WMA', pattern: /\b(wma|weighted\s+moving\s+average)\b/i },
  { name: 'RSI', label: 'RSI', pattern: /\b(rsi|relative\s+strength\s+index)\b/i },
  { name: 'ATR', label: 'ATR', pattern: /\b(atr|average\s+true\s+range)\b/i },
  { name: 'ADX', label: 'ADX', pattern: /\b(adx|average\s+directional\s+index)\b/i },
  { name: 'CCI', label: 'CCI', pattern: /\b(cci|commodity\s+channel\s+index)\b/i },
  { name: 'ROC', label: 'Rate of Change', pattern: /\b(roc|rate\s+of\s+change)\b/i },
  { name: 'OBV', label: 'On-Balance Volume', pattern: /\b(obv|on\s+balance\s+volume)\b/i },
  { name: 'VOLUME', label: 'Volume', pattern: /\b(volume\s+(indicator|bars?|oscillator)|add\s+volume)\b/i },
];

function fmtUsd(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  const abs = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-$${abs}` : `$${abs}`;
}

function fmtSignedUsd(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  const abs = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (num > 0) return `+$${abs}`;
  if (num < 0) return `-$${abs}`;
  return `$0.00`;
}

function fmtPrice(val: number, precision = 2): string {
  const num = Number.isFinite(val) ? val : 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
}

function precisionForSymbol(symbol: string, ctx: WebsiteVoiceContext): number {
  const found = ctx.instruments.find((i) => i.symbol === symbol);
  if (found) return found.price_precision;
  if (symbol === ctx.symbol) return ctx.precision;
  return symbol.includes('JPY') ? 3 : symbol.startsWith('XA') || symbol === 'USOIL' ? 2 : 5;
}

function describeSinglePosition(pos: OpenPosition, ctx: WebsiteVoiceContext): string {
  const prec = precisionForSymbol(pos.symbol, ctx);
  const lots = Number(pos.lots ?? 0);
  const upnl = Number(pos.unrealized_pnl ?? 0);
  const pnlWord =
    upnl > 0
      ? `an unrealized profit of ${fmtSignedUsd(upnl)}`
      : upnl < 0
      ? `an unrealized loss of ${fmtSignedUsd(upnl)}`
      : 'breakeven ($0.00 unrealized P&L)';
  const stops: string[] = [];
  if (pos.stop_loss !== null && pos.stop_loss !== undefined) {
    stops.push(`stop-loss at ${fmtPrice(pos.stop_loss, prec)}`);
  }
  if (pos.take_profit !== null && pos.take_profit !== undefined) {
    stops.push(`take-profit at ${fmtPrice(pos.take_profit, prec)}`);
  }
  const stopText = stops.length > 0 ? `, with ${stops.join(' and ')}` : '';
  return `${pos.direction} ${lots.toFixed(2)} lots on ${pos.symbol} (${pos.leverage}x ${pos.margin_mode.toLowerCase()}) entered at ${fmtPrice(pos.entry_price, prec)}, currently at ${fmtPrice(pos.mark_price, prec)} with ${pnlWord}${stopText}`;
}

export function buildTradesStatusReply(ctx: WebsiteVoiceContext): string {
  const { positions, trades, pendingOrders } = ctx;

  if (positions.length > 0) {
    if (positions.length === 1) {
      const summary = describeSinglePosition(positions[0], ctx);
      const closedNote =
        trades.length > 0
          ? ` You also have ${trades.length} completed ${trades.length === 1 ? 'trade' : 'trades'} recorded in your journal.`
          : '';
      return `Yes, you have taken a trade. You are currently in a ${summary}.${closedNote}`;
    }

    const totalUnrealized = positions.reduce((acc, p) => acc + Number(p.unrealized_pnl ?? 0), 0);
    const details = positions
      .slice(0, 3)
      .map((p) => describeSinglePosition(p, ctx))
      .join('; ');
    const more = positions.length > 3 ? ` (plus ${positions.length - 3} more)` : '';
    return `Yes, you currently have ${positions.length} active positions open: ${details}${more}. Total unrealized P&L is ${fmtSignedUsd(totalUnrealized)}.`;
  }

  if (trades.length > 0) {
    const latest = trades.reduce(
      (best, cur) => ((cur.exit_timestamp ?? 0) >= (best.exit_timestamp ?? 0) ? cur : best),
      trades[0]
    );
    const prec = precisionForSymbol(latest.instrument, ctx);
    const netPnl = Number(latest.net_pnl ?? 0);
    const lots = Number(latest.lot_size ?? 0);
    const outcome = netPnl >= 0 ? 'net profit' : 'net loss';
    const pendingNote =
      pendingOrders.length > 0
        ? ` You also have ${pendingOrders.length} pending ${pendingOrders.length === 1 ? 'order' : 'orders'} waiting to trigger.`
        : '';
    return `Yes, you have taken ${trades.length} completed ${trades.length === 1 ? 'trade' : 'trades'}, though you have no open position right now. Your latest trade was a ${latest.direction} on ${latest.instrument} (${lots.toFixed(2)} lots) from ${fmtPrice(latest.entry_price, prec)} to ${fmtPrice(latest.exit_price, prec)}, closed with a ${outcome} of ${fmtSignedUsd(netPnl)}.${pendingNote}`;
  }

  if (pendingOrders.length > 0) {
    const first = pendingOrders[0];
    const prec = precisionForSymbol(first.symbol, ctx);
    return `No, you haven't currently taken any active trades—you have no open positions or completed trades yet, though you have ${pendingOrders.length} pending ${first.order_type} ${pendingOrders.length === 1 ? 'order' : 'orders'} (such as ${first.direction} ${first.symbol} at ${fmtPrice(first.trigger_price, prec)}).`;
  }

  return "No, you haven't currently taken any trades. You have no open positions or completed trades on TradingView 2.0 right now.";
}

export function buildStatsSummaryReply(ctx: WebsiteVoiceContext, openingPanel: boolean): string {
  const prefix = openingPanel ? 'Opening your trading stats. ' : '';
  const acc = ctx.analytics?.account;
  const qual = ctx.analytics?.quality;
  const risk = ctx.analytics?.risk;

  const balance = acc?.current_balance ?? 100000;
  const equity = acc?.current_equity ?? balance;
  const retPct = Number(acc?.return_percentage ?? 0);
  const totalTrades = qual?.total_trades ?? ctx.trades.length;
  const winRate = qual?.win_rate_pct ?? 0;
  const wins = qual?.winning_trades ?? ctx.trades.filter((t) => t.net_pnl > 0).length;
  const losses = qual?.losing_trades ?? ctx.trades.filter((t) => t.net_pnl <= 0).length;
  const profitFactor = qual?.profit_factor ?? 0;
  const maxDdUsd = risk?.max_drawdown_usd ?? 0;
  const maxDdPct = risk?.max_drawdown_pct ?? 0;

  if (totalTrades === 0) {
    const openNote =
      ctx.positions.length > 0
        ? ` You currently have ${ctx.positions.length} open ${ctx.positions.length === 1 ? 'position' : 'positions'} with ${fmtSignedUsd(acc?.unrealized_pnl ?? 0)} unrealized P&L.`
        : ' You have not completed any closed trades yet, so win rate and profit factor will update once your first trade closes.';
    return `${prefix}Your account balance is ${fmtUsd(balance)} and equity is ${fmtUsd(equity)} (${retPct >= 0 ? '+' : ''}${retPct.toFixed(2)}% return).${openNote}`;
  }

  return `${prefix}Your balance is ${fmtUsd(balance)} with equity at ${fmtUsd(equity)} (${retPct >= 0 ? '+' : ''}${retPct.toFixed(2)}% net return). Across ${totalTrades} completed ${totalTrades === 1 ? 'trade' : 'trades'}, your win rate is ${winRate}% (${wins} ${wins === 1 ? 'win' : 'wins'}, ${losses} ${losses === 1 ? 'loss' : 'losses'}), profit factor is ${profitFactor}, and max drawdown is ${fmtUsd(maxDdUsd)} (${maxDdPct}%).`;
}

function matchTimeframe(q: string): Timeframe | null {
  if (/\b(1\s*w|weekly|1\s*week|one\s*week)\b/i.test(q)) return '1W';
  if (/\b(4\s*h|4\s*hour|four\s*hour)s?\b/i.test(q)) return '4h';
  if (/\b(2\s*h|2\s*hour|two\s*hour)s?\b/i.test(q)) return '2h';
  if (/\b(1\s*h|1\s*hour|one\s*hour|hourly|60\s*min(ute)?s?)\b/i.test(q)) return '1h';
  if (/\b(45\s*m|45\s*min(ute)?s?)\b/i.test(q)) return '45m';
  if (/\b(30\s*m|30\s*min(ute)?s?|half\s*hour)\b/i.test(q)) return '30m';
  if (/\b(15\s*m|15\s*min(ute)?s?)\b/i.test(q)) return '15m';
  if (/\b(5\s*m|5\s*min(ute)?s?|five\s*min(ute)?s?)\b/i.test(q)) return '5m';
  if (/\b(1\s*m|1\s*min(ute)?|one\s*min(ute)?)\b/i.test(q)) return '1m';
  return null;
}

function matchInstrument(q: string): { symbol: string; label: string } | null {
  for (const item of INSTRUMENT_ALIASES) {
    if (item.patterns.some((rx) => rx.test(q))) {
      return { symbol: item.symbol, label: item.label };
    }
  }
  return null;
}

function parseNumberToken(raw: string): number | null {
  const cleaned = raw.replace(/[,$\s]/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0 ? val : null;
}

/**
 * Parses natural-language market & conditional/pending order commands with optional
 * entry price, stop loss, take profit, and lot/margin sizing.
 * Example: "buy gold when it reaches 3500 level mark and keep the stop loss at 3450 and take profit at 3700"
 */
export function parseTradeOrderCommand(
  rawText: string,
  ctx: WebsiteVoiceContext
): VoiceActionResult | null {
  const q = rawText.trim();
  if (!q) return null;

  // Must start with / contain an explicit trade action verb
  const isBuy = /\b(?:buy|go\s+long|long|open\s+a?\s*long)\b/i.test(q);
  const isSell = /\b(?:sell|go\s+short|short|open\s+a?\s*short)\b/i.test(q);
  if (!isBuy && !isSell) return null;

  // Ignore pure questions about losing/taking trades or "buying power"
  if (/\b(have\s+i|did\s+i|where\s+did|why\s+did|how\s+to|what\s+is|explain|buying\s+power)\b/i.test(q)) {
    return null;
  }

  // Must include either a trigger/price level, stop-loss, take-profit, lot size, or explicit market phrasing
  const slMatch = q.match(
    /\b(?:stop\s*-?\s*loss|stop\s+at|sl)\s*(?:is|at|to|=|:|of|around|near)?\s*\$?(\d[\d,]*(?:\.\d+)?)/i
  );
  const tpMatch = q.match(
    /\b(?:take\s*-?\s*profit|target\s*(?:price)?|tp)\s*(?:is|at|to|=|:|of|around|near)?\s*\$?(\d[\d,]*(?:\.\d+)?)/i
  );
  const lotMatch = q.match(/\b(\d+(?:\.\d+)?)\s*(?:lots?|contracts?)\b/i);
  const marginMatch = q.match(/\b(?:with|for|using)?\s*\$(\d[\d,]*(?:\.\d+)?)\s*(?:margin|usd|dollars?)?\b/i);

  const entryMatch = q.match(
    /\b(?:when\s+(?:it|price|market|[a-z/]+)\s+(?:reaches?|hits?|gets?\s+to|touches?|is\s+at|crosses?|breaks?|drops?\s+to|rises?\s+to|goes?\s+to)|reaches?|hits?|at\s+(?:the\s+|price\s+)?|entry\s*(?:at|price)?|price\s+(?:of|at)|limit\s+(?:at|price)?|stop\s+entry\s+(?:at)?)\s*\$?(\d[\d,]*(?:\.\d+)?)(?:\s*(?:level|mark|price|zone))?/i
  );

  // Guard against matching SL/TP number as entry price
  let triggerPrice: number | null = null;
  if (entryMatch) {
    const candidate = parseNumberToken(entryMatch[1]);
    const slVal = slMatch ? parseNumberToken(slMatch[1]) : null;
    const tpVal = tpMatch ? parseNumberToken(tpMatch[1]) : null;
    if (candidate !== null && candidate !== slVal && candidate !== tpVal) {
      triggerPrice = candidate;
    }
  }

  const stopLoss = slMatch ? parseNumberToken(slMatch[1]) : null;
  const takeProfit = tpMatch ? parseNumberToken(tpMatch[1]) : null;
  const lots = lotMatch ? parseNumberToken(lotMatch[1]) : null;
  const margin = !lotMatch && marginMatch ? parseNumberToken(marginMatch[1]) : null;

  const hasOrderDetails =
    triggerPrice !== null || stopLoss !== null || takeProfit !== null || lots !== null;
  if (!hasOrderDetails) return null;

  const direction: 'LONG' | 'SHORT' = isBuy && !isSell ? 'LONG' : isSell && !isBuy ? 'SHORT' : 'LONG';
  const inst = matchInstrument(q);
  const targetSymbol = inst ? inst.symbol : ctx.symbol;
  const targetLabel = inst ? inst.label : ctx.displayName || ctx.symbol;
  const prec = precisionForSymbol(targetSymbol, ctx);

  // Reference price for choosing LIMIT vs STOP when a trigger price is specified
  const ticker = ctx.liveTickers?.[targetSymbol];
  const refPrice =
    ticker?.price ?? (targetSymbol === ctx.symbol ? ctx.currentPrice : null);

  let orderType: 'MARKET' | 'LIMIT' | 'STOP' = 'MARKET';
  if (triggerPrice !== null) {
    if (/\blimit\b/i.test(q)) {
      orderType = 'LIMIT';
    } else if (/\bstop\s+(?:order|buy|sell|entry)\b/i.test(q)) {
      orderType = 'STOP';
    } else if (refPrice !== null && refPrice > 0) {
      if (direction === 'LONG') {
        orderType = triggerPrice > refPrice ? 'STOP' : 'LIMIT';
      } else {
        orderType = triggerPrice < refPrice ? 'STOP' : 'LIMIT';
      }
    } else {
      orderType = 'STOP';
    }
  }

  const sizeDesc = lots
    ? `${lots} ${lots === 1 ? 'lot' : 'lots'}`
    : margin
    ? `$${margin.toLocaleString('en-US')} margin`
    : '0.10 lots';
  const entryDesc =
    triggerPrice !== null ? ` when ${targetSymbol} reaches ${fmtPrice(triggerPrice, prec)}` : ' at market price';
  const slDesc = stopLoss !== null ? `, stop loss at ${fmtPrice(stopLoss, prec)}` : '';
  const tpDesc = takeProfit !== null ? `, and take profit at ${fmtPrice(takeProfit, prec)}` : '';

  return {
    action: 'navigate',
    path: '/orders',
    command: {
      type: 'place_order',
      symbol: targetSymbol,
      direction,
      order_type: orderType,
      trigger_price: triggerPrice ?? undefined,
      stop_loss: stopLoss,
      take_profit: takeProfit,
      lots: lots ?? (margin ? undefined : 0.1),
      margin: margin ?? undefined,
    },
    reply: `Done! Placing a ${direction} ${orderType} order on ${targetLabel} for ${sizeDesc}${entryDesc}${slDesc}${tpDesc}.`,
  };
}

async function evaluateSingleStep(
  rawText: string,
  ctx: WebsiteVoiceContext
): Promise<VoiceActionResult> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      action: 'answer',
      reply:
        "I didn't catch that. Ask me about your trades, stats, account balance, chart price, or tell me which TradingView 2.0 section to open.",
    };
  }

  // Strip the "Hey, help me" wake prefix if included in a spoken or typed command
  const wakeParsed = parseWakeWord(trimmed);
  if (wakeParsed.matched) {
    if (!wakeParsed.remainder) {
      return {
        action: 'answer',
        reply:
          "I'm listening. Ask about your trades, check your stats, or open your journal, watchlist, or news.",
      };
    }
    return evaluateSingleStep(wakeParsed.remainder, ctx);
  }

  const q = trimmed.toLowerCase();

  // 1. Check natural-language conditional/market order commands first
  const orderCmd = parseTradeOrderCommand(trimmed, ctx);
  if (orderCmd) {
    return orderCmd;
  }

  // 2. Strict guardrail against external websites / non-TradingView 2.0 general world queries
  if (EXTERNAL_SITE_PATTERNS.test(q)) {
    return {
      action: 'answer',
      reply: WEBSITE_ONLY_REFUSAL,
    };
  }

  if (/\b(bitcoin|btc|ethereum|eth|solana|dogecoin|crypto|sp500|s&p|apple stock|tesla|tsla|aapl|nvda)\b/i.test(q)) {
    return {
      action: 'answer',
      reply:
        'TradingView 2.0 is configured for 11 markets: NAS100 (Nasdaq 100), XAU/USD, XAG/USD, USOIL, EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, NZD/USD, and USD/INR. Say "switch to Nasdaq" or "open Watchlist" to view them.',
    };
  }

  const hasNavVerb = /\b(open|go\s+to|show|view|take\s+me\s+to|launch|navigate|switch\s+to|bring\s+up|display|check)\b/i.test(q);

  // 2. Journal Navigation ("open my journal", "open his journal", "show trade journal")
  if (
    /\b(journal)\b/i.test(q) &&
    (hasNavVerb || /^(?:with\s+)?(my\s+|his\s+|the\s+)?(trade\s+)?journal$/i.test(q))
  ) {
    const tradeCount = ctx.trades.length;
    const noteCount = ctx.notesCount;
    return {
      action: 'navigate',
      path: '/journal',
      command: { type: 'navigate_view', view: 'journal' },
      reply:
        tradeCount > 0
          ? `Opening your Trade Journal. You have ${tradeCount} completed ${tradeCount === 1 ? 'trade' : 'trades'} and ${noteCount} saved ${noteCount === 1 ? 'note' : 'notes'}.`
          : `Opening your Trade Journal. You have no completed trades yet and ${noteCount} saved ${noteCount === 1 ? 'note' : 'notes'}.`,
    };
  }

  // 2b. Loss analysis ("where did I lose?", "what went wrong", "worst trade")
  if (
    /\b(where|what|why|how)\b[^.?!]*\b(lose|lost|losing|losses)\b/i.test(q) ||
    /\b(worst|biggest|largest)\s+(trade|loss|losses|loser)\b/i.test(q) ||
    /\bwhat\s+went\s+wrong\b/i.test(q) ||
    /\blosing\s+trades?\b/i.test(q)
  ) {
    return { action: 'answer', reply: buildLossAnalysisReply(ctx) };
  }

  // 3. Stats / Analytics / Performance (both "check/open my stats" -> opens & tells stats, and "tell me my stats" / "win rate" -> tells stats)
  const isStatsTopic =
    /\b(stat|stats|statistics|analytics|win\s*rate|profit\s*factor|drawdown|max\s*drawdown|sharpe|performance|monte\s*carlo|risk\s*attribution|risk\s*alerts?)\b/i.test(q);
  if (isStatsTopic) {
    const shouldOpenStats =
      hasNavVerb || /^(?:with\s+)?(my\s+|his\s+|the\s+)?(stats|statistics|analytics|performance)$/i.test(q);
    if (shouldOpenStats) {
      return {
        action: 'navigate',
        path: '/stats',
        command: { type: 'open_dock', tab: 'analytics' },
        reply: buildStatsSummaryReply(ctx, true),
      };
    }
    return {
      action: 'answer',
      reply: buildStatsSummaryReply(ctx, false),
    };
  }

  // 4. Close all positions command (must come before generic "trades/positions" or orb dismissal)
  if (/\b(close|exit|flatten)\s+(all\s+)?(my\s+)?(open\s+)?(positions?|trades?)\b/i.test(q)) {
    if (ctx.positions.length === 0) {
      return {
        action: 'answer',
        reply: 'You have no open positions to close right now.',
      };
    }
    return {
      action: 'navigate',
      path: '/positions',
      command: { type: 'close_all_positions' },
      reply: `Closing your ${ctx.positions.length} open ${ctx.positions.length === 1 ? 'position' : 'positions'} at the current market price.`,
    };
  }

  // 5. Quick Market Buy / Sell execution or Order Ticket opening
  if (/\b(order\s*ticket|trade\s*ticket|new\s*order\s*drawer)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/order-ticket',
      command: { type: 'open_order_ticket' },
      reply: `Opening the Order Ticket for ${ctx.symbol}.`,
    };
  }

  if (/\b(place\s+(a\s+)?(quick\s+)?(market\s+)?buy|buy\s+market|go\s+long\s+now)\b/i.test(q)) {
    if (ctx.ask === null) {
      return {
        action: 'answer',
        reply: `Market price is not loaded yet for ${ctx.symbol}. Ensure the TradingView 2.0 backend is running first.`,
      };
    }
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'place_quick_order', direction: 'LONG' },
      reply: `Placing a market LONG order on ${ctx.symbol} at ${fmtPrice(ctx.ask, ctx.precision)}.`,
    };
  }

  if (/\b(place\s+(a\s+)?(quick\s+)?(market\s+)?sell|sell\s+market|go\s+short\s+now)\b/i.test(q)) {
    if (ctx.bid === null) {
      return {
        action: 'answer',
        reply: `Market price is not loaded yet for ${ctx.symbol}. Ensure the TradingView 2.0 backend is running first.`,
      };
    }
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'place_quick_order', direction: 'SHORT' },
      reply: `Placing a market SHORT order on ${ctx.symbol} at ${fmtPrice(ctx.bid, ctx.precision)}.`,
    };
  }

  // 6. Pending Orders Query / Navigation
  if (/\b(pending\s+orders?|limit\s+orders?|stop\s+orders?|open\s+orders|my\s+orders)\b/i.test(q)) {
    const count = ctx.pendingOrders.length;
    const summary =
      count === 0
        ? 'You currently have no pending limit or stop orders.'
        : `You have ${count} pending ${count === 1 ? 'order' : 'orders'}: ${ctx.pendingOrders
            .slice(0, 3)
            .map((o) => `${o.direction} ${o.order_type} on ${o.symbol} at ${o.trigger_price}`)
            .join(', ')}.`;
    if (hasNavVerb) {
      return {
        action: 'navigate',
        path: '/orders',
        command: { type: 'open_dock', tab: 'orders' },
        reply: `Opening your Orders panel. ${summary}`,
      };
    }
    return { action: 'answer', reply: summary };
  }

  // 7. Trades Taken / Active Positions Check ("is there any trades which have been taken?", "have I taken any trades?", "do I have any open positions?")
  const isTradesOrPositionsQuery =
    /\b(trades?\s+(which\s+)?(have\s+|has\s+)?been\s+taken|taken\s+any\s+trades?|any\s+trades?\s+taken|have\s+i\s+(taken|placed|made|executed)\s+any\s+trades?|did\s+i\s+take\s+any\s+trades?|any\s+(open\s+|active\s+)?(trades?|positions?)|open\s+positions?|current\s+positions?|my\s+positions?|my\s+trades?|am\s+i\s+in\s+a(ny)?\s+(trade|position)|what\s+(trade|position)s?\s+(am\s+i|do\s+i)|how\s+(is|are)\s+my\s+(trade|position)s?|trade\s+history)\b/i.test(
      q
    );

  if (isTradesOrPositionsQuery) {
    if (/\btrade\s+history\b/i.test(q) && hasNavVerb) {
      return {
        action: 'navigate',
        path: '/trade-history',
        command: { type: 'open_dock', tab: 'journal' },
        reply: `Opening your Trade History tab. ${buildTradesStatusReply(ctx)}`,
      };
    }

    const statusReply = buildTradesStatusReply(ctx);
    if (hasNavVerb && /\bpositions?\b/i.test(q)) {
      return {
        action: 'navigate',
        path: '/positions',
        command: { type: 'open_dock', tab: 'positions' },
        reply: `Opening your Positions panel. ${statusReply}`,
      };
    }
    if (ctx.positions.length > 0 && ctx.activeView === 'chart' && !ctx.dockOpen) {
      return {
        action: 'navigate',
        path: '/positions',
        command: { type: 'open_dock', tab: 'positions' },
        reply: statusReply,
      };
    }
    return {
      action: 'answer',
      reply: statusReply,
    };
  }

  // 8. Account Balance, Equity, Margin, P&L, Fees
  if (
    /\b(balance|equity|margin|capital|account\s+value|unrealized\s+p\s*&?\s*l|realized\s+p\s*&?\s*l|net\s+p\s*&?\s*l|pnl|p&l|profit\s+and\s+loss|trading\s+fees?)\b/i.test(
      q
    ) &&
    !/\b(calendar|reset|settings)\b/i.test(q)
  ) {
    const acc = ctx.analytics?.account;
    if (!acc) {
      return {
        action: 'answer',
        reply:
          'Your paper trading account defaults to $100,000.00 starting capital. Start the backend session to load live equity and margin figures.',
      };
    }
    if (/\bmargin\b/i.test(q)) {
      const lvl = acc.margin_level_pct !== null ? `, margin level ${acc.margin_level_pct}%` : '';
      return {
        action: 'answer',
        reply: `Available margin is ${fmtUsd(acc.available_margin)} and used margin is ${fmtUsd(acc.used_margin)}${lvl}. Account equity is ${fmtUsd(acc.current_equity)}.`,
      };
    }
    if (/\bfee\b/i.test(q)) {
      return {
        action: 'answer',
        reply: `Total simulated trading fees paid on this account are ${fmtUsd(acc.total_trading_fees)}.`,
      };
    }
    return {
      action: 'answer',
      reply: `Your account balance is ${fmtUsd(acc.current_balance)} and current equity is ${fmtUsd(acc.current_equity)}. Realized P&L is ${fmtSignedUsd(acc.realized_pnl)}, unrealized P&L is ${fmtSignedUsd(acc.unrealized_pnl)}, and total return is ${acc.return_percentage >= 0 ? '+' : ''}${acc.return_percentage.toFixed(2)}%.`,
    };
  }

  // 9. Navigation to Main Views & Dock Panels (handles ASR spacing like "watch list", "back test", etc.)
  if (
    /\b(watch\s*list|markets?\s+list|all\s+markets?)\b/i.test(q)
  ) {
    const tickers = ctx.liveTickers ? Object.values(ctx.liveTickers) : [];
    const gainers = tickers.filter((t) => t.change_pct >= 0).length;
    const losers = tickers.length - gainers;
    const breadth =
      tickers.length > 0 ? ` Right now ${gainers} are up and ${losers} are down.` : '';
    return {
      action: 'navigate',
      path: '/watchlist',
      command: { type: 'navigate_view', view: 'watchlist' },
      reply: `Opening Watchlist with ${ctx.instruments.length || 10} live streaming markets.${breadth}`,
    };
  }

  if (/\b(explore(\s+markets?)?|discover(\s+markets?)?)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/explore',
      command: { type: 'navigate_view', view: 'explore' },
      reply: 'Opening Explore Markets to browse live spot cards, datasets, saved sessions, and recent trades.',
    };
  }

  if (/\b(calendar|daily\s+p\s*&?\s*l|monthly\s+p\s*&?\s*l)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/calendar',
      command: { type: 'navigate_view', view: 'calendar' },
      reply: 'Opening the Trading Calendar to view your daily and monthly realized P&L.',
    };
  }

  if (/\b(back\s*test(er|ing)?|strategy\s+tester)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/backtest',
      command: { type: 'navigate_view', view: 'backtest' },
      reply: 'Opening the Strategy Backtester where you can configure entry and exit rules and replay backtested trades.',
    };
  }

  if (/\b(volume\s+analysis|volume\s+profile|point\s+of\s+control|value\s+area)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/volume',
      command: { type: 'open_dock', tab: 'volume' },
      reply: `Opening Volume Analysis for ${ctx.symbol} (${ctx.timeframe}), showing Point of Control, Value Area High and Low, and session tick volume.`,
    };
  }

  if (/\b(profile|my\s+account(\s+page)?|trader\s+profile)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/profile',
      command: { type: 'navigate_view', view: 'profile' },
      reply: 'Opening your Trader Profile.',
    };
  }

  // Google Sign-In / Sign-Up & Search Hero navigation
  if (/\b(sign\s*up|create\s+(?:an?\s+)?account|register)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/auth',
      command: { type: 'navigate_halo_subview', subView: 'auth', authMode: 'signup' },
      reply: 'Opening Google Sign-Up for TradingView 2.0.',
    };
  }

  if (/\b(sign\s*in|log\s*in|google\s+login|google\s+sign\s*in)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/auth',
      command: { type: 'navigate_halo_subview', subView: 'auth', authMode: 'signin' },
      reply: 'Opening Google Sign-In for TradingView 2.0.',
    };
  }

  if (/\b(search(\s+bar|\s+page|\s+markets?)?|home(\s+page)?|thinking\s+mode)\b/i.test(q) && (hasNavVerb || /^(search|home)$/i.test(q))) {
    return {
      action: 'navigate',
      path: '/search',
      command: { type: 'navigate_halo_subview', subView: 'search' },
      reply: 'Opening the TradingView 2.0 market search.',
    };
  }

  if (/\b(settings?|starting\s+capital|reset\s+account|account\s+settings?)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/settings',
      command: { type: 'open_settings' },
      reply: 'Opening Account & Simulator Settings on TradingView 2.0.',
    };
  }

  if (/\b(compare(\s+instruments|\s+markets|\s+panel)?)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/compare',
      command: { type: 'open_compare' },
      reply: 'Opening the Instrument Comparison panel on your chart workspace.',
    };
  }

  if (/\b(drawing\s+tools?|draw\s+tools?|tool\s+pill|pen\s+tool)\b/i.test(q)) {
    const hide = /\b(hide|close|off|disable)\b/i.test(q);
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'toggle_drawings', show: !hide },
      reply: hide ? 'Hiding the floating drawing toolbar.' : 'Showing the floating drawing toolbar on your chart.',
    };
  }

  if (/\bsave\s+(my\s+)?drawings?\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'save_drawings' },
      reply: `Saving your drawings for ${ctx.symbol}.`,
    };
  }

  if (/\bundo(\s+(last\s+)?drawing)?\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'undo_drawing' },
      reply: 'Undoing the last drawing.',
    };
  }

  if (/\bredo(\s+(last\s+)?drawing)?\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'redo_drawing' },
      reply: 'Redoing the drawing.',
    };
  }

  if (/\b(ohlc(\s+overlay)?|candle\s+info)\b/i.test(q)) {
    const hide = /\b(hide|close|off)\b/i.test(q);
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'toggle_ohlc', show: !hide },
      reply: hide ? 'Hiding the OHLC overlay.' : 'Showing the OHLC and active indicators overlay on your chart.',
    };
  }

  if (/\b(restart\s+(bar\s+)?replay|reset\s+replay)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'restart_replay' },
      reply: 'Restarting your current Bar Replay session.',
    };
  }

function parseNewsOrdinalIndex(q: string): { index: number; isLast: boolean; label: string } | null {
  if (/\b(last|oldest|final)\s+(?:news|headline|story|article|item|one)\b/i.test(q)) {
    return { index: -1, isLast: true, label: 'last' };
  }

  const wordMap: Record<string, number> = {
    first: 1,
    one: 1,
    second: 2,
    two: 2,
    third: 3,
    three: 3,
    fourth: 4,
    forth: 4,
    four: 4,
    fifth: 5,
    five: 5,
    sixth: 6,
    six: 6,
    seventh: 7,
    seven: 7,
    eighth: 8,
    eight: 8,
    ninth: 9,
    nine: 9,
    tenth: 10,
    ten: 10,
    eleventh: 11,
    twelfth: 12,
    thirteenth: 13,
    fourteenth: 14,
    fifteenth: 15,
  };

  // Matches: "4th news", "fourth headline", "second one", "3rd story"
  const ordMatch = q.match(
    /\b(first|second|third|fourth|forth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|\d+(?:st|nd|rd|th))\b/i
  );
  if (ordMatch) {
    const token = ordMatch[1].toLowerCase();
    const num = wordMap[token] ?? parseInt(token, 10);
    if (Number.isFinite(num) && num >= 1) {
      return { index: num - 1, isLast: false, label: ordMatch[1].toLowerCase() };
    }
  }

  // Matches: "news number 4", "headline #4", "read news 4", "item 4"
  const numMatch = q.match(/\b(?:news|headline|story|article|item|number|no\.?)\s*#?\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i);
  if (numMatch) {
    const token = numMatch[1].toLowerCase();
    const num = wordMap[token] ?? parseInt(token, 10);
    if (Number.isFinite(num) && num >= 1) {
      return { index: num - 1, isLast: false, label: `#${num}` };
    }
  }

  return null;
}

  // Live / Today's trading news ("open news", "latest news", "gold news", "read me the fourth news")
  if (/\b(news|headlines?|updates?\s+on\s+(?:the\s+)?market|what'?s\s+happening\s+in\s+(?:the\s+)?market)\b/i.test(q)) {
    const matchedSym = matchInstrument(q);
    const items = ctx.liveNews ?? [];
    const wantToday = /\btoday('?s)?\b/i.test(q);
    const todayPool = wantToday ? items.filter((n) => n.is_today) : items;
    const basePool = todayPool.length > 0 ? todayPool : items;
    const scoped = matchedSym
      ? basePool.filter((n) => (n.symbol || '').toUpperCase() === matchedSym.symbol)
      : basePool;
    const pick = scoped.length > 0 ? scoped : basePool;
    const ord = parseNewsOrdinalIndex(q);

    if (hasNavVerb && !ord && !matchedSym && !/\b(latest|today|what|tell|read)\b/i.test(q)) {
      return {
        action: 'navigate',
        path: '/news',
        command: { type: 'navigate_view', view: 'news' },
        reply: pick.length > 0
          ? `Opening Market News. Top headline right now: ${pick[0].title}.`
          : 'Opening Market News.',
      };
    }
    if (pick.length === 0) {
      return {
        action: 'navigate',
        path: '/news',
        command: { type: 'navigate_view', view: 'news' },
        reply: 'Opening Market News. Headlines are still loading from the feeds.',
      };
    }

    // Specific ordinal headline requested (e.g. "read me the fourth news")
    if (ord) {
      const targetIdx = ord.isLast ? pick.length - 1 : ord.index;
      if (targetIdx < 0 || targetIdx >= pick.length) {
        return {
          action: 'navigate',
          path: '/news',
          command: { type: 'navigate_view', view: 'news' },
          reply: `There are currently only ${pick.length} ${pick.length === 1 ? 'headline' : 'headlines'} loaded, so I can't read the ${ord.label} one yet.`,
        };
      }
      const item = pick[targetIdx];
      const src = item.source ? ` from ${item.source}` : '';
      const summaryText = item.summary ? ` ${item.summary.replace(/\s+/g, ' ').trim()}` : '';
      return {
        action: 'navigate',
        path: '/news',
        command: { type: 'navigate_view', view: 'news' },
        reply: `Headline number ${targetIdx + 1}${src}: ${item.title}.${summaryText}`,
      };
    }

    const top = pick.slice(0, 3).map((n) => n.title).join('. ');
    const lead =
      matchedSym && scoped.length > 0
        ? `Here are the latest ${matchedSym.label} headlines. `
        : wantToday && todayPool.length > 0
        ? "Here is today's market news. "
        : 'Here are the latest trading headlines. ';
    return {
      action: 'navigate',
      path: '/news',
      command: { type: 'navigate_view', view: 'news' },
      reply: `${lead}${top}.`,
    };
  }

  // Live market overview / top gainers / losers / movers across all 10 TradingView 2.0 markets
  if (
    /\b(top\s+gainers?|biggest\s+movers?|top\s+movers?|market\s+movers?|live\s+markets?|market\s+overview|market\s+summary|which\s+market\s+is\s+(up|down|moving|best|worst)|best\s+performing|worst\s+performing|live\s+prices?|all\s+prices?)\b/i.test(
      q
    )
  ) {
    const tickers = ctx.liveTickers ? Object.values(ctx.liveTickers) : [];
    if (tickers.length === 0) {
      return {
        action: 'navigate',
        path: '/watchlist',
        command: { type: 'navigate_view', view: 'watchlist' },
        reply: 'Opening the live Watchlist so you can see all 10 markets streaming in real time.',
      };
    }
    const sorted = [...tickers].sort((a, b) => b.change_pct - a.change_pct);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const upCount = tickers.filter((t) => t.change_pct >= 0).length;
    return {
      action: 'answer',
      reply: `Across ${tickers.length} live TradingView 2.0 markets, ${upCount} are up and ${tickers.length - upCount} are down. The top gainer is ${best.symbol} at ${fmtPrice(best.price, best.price_precision)} (${best.change_pct >= 0 ? '+' : ''}${best.change_pct.toFixed(2)}%), and the weakest is ${worst.symbol} at ${fmtPrice(worst.price, worst.price_precision)} (${worst.change_pct >= 0 ? '+' : ''}${worst.change_pct.toFixed(2)}%).`,
    };
  }

  // Full website overview / "tell me everything"
  if (/\b(everything|full\s+status|account\s+summary|dashboard\s+summary|overview)\b/i.test(q)) {
    const acc = ctx.analytics?.account;
    const bal = acc ? fmtUsd(acc.current_balance) : '$100,000.00';
    const eq = acc ? fmtUsd(acc.current_equity) : bal;
    const mode = ctx.liveMode ? 'Live Chart mode' : ctx.replayActive ? 'Bar Replay mode' : 'Chart mode';
    return {
      action: 'answer',
      reply: `Here is your TradingView 2.0 overview. You are on ${ctx.activeView} viewing ${ctx.symbol} (${ctx.timeframe}) in ${mode}. Account balance is ${bal}, equity is ${eq}, with ${ctx.positions.length} open positions, ${ctx.pendingOrders.length} pending orders, ${ctx.trades.length} closed trades, ${ctx.sessionsCount} saved sessions, ${ctx.notesCount} journal notes, and ${ctx.unreadAlertsCount} unread alerts.`,
    };
  }

  if (/\b(alerts?|notifications?|alert\s+center)\b/i.test(q)) {
    if (hasNavVerb || /^(price\s+)?alerts?$/i.test(q)) {
      return {
        action: 'navigate',
        path: '/alerts',
        command: { type: 'open_dock', tab: 'alerts' },
        reply: `Opening Price Alerts. You currently have ${ctx.unreadAlertsCount} unread alert ${ctx.unreadAlertsCount === 1 ? 'notification' : 'notifications'}.`,
      };
    }
    return {
      action: 'answer',
      reply: `TradingView 2.0 supports closed-bar price, RSI, EMA/SMA crossover, MACD, and Bollinger Band alerts during Bar Replay and Live mode. You currently have ${ctx.unreadAlertsCount} unread alert ${ctx.unreadAlertsCount === 1 ? 'notification' : 'notifications'}. Say "open alerts" to manage them.`,
    };
  }

  if (/\b(custom\s+indicators?|indicator\s+builder|signal\s+builder)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/custom-indicators',
      command: { type: 'open_dock', tab: 'indicators' },
      reply: 'Opening the Custom Indicator Builder where you can combine up to 6 conditions into a chart oscillator.',
    };
  }

  if (/\b(historical\s+data|import\s+csv|import\s+parquet|data\s+importer|data\s+pipeline)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/data',
      command: { type: 'open_dock', tab: 'data' },
      reply: 'Opening the Historical Data & CSV/Parquet Importer panel.',
    };
  }

  if (/\b(saved\s+sessions?|replay\s+sessions?|my\s+sessions?)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/sessions',
      command: { type: 'open_dock', tab: 'sessions' },
      reply: `Opening Saved Sessions. You currently have ${ctx.sessionsCount} saved replay ${ctx.sessionsCount === 1 ? 'session' : 'sessions'}.`,
    };
  }

  if (/\b(notes?|strategy\s+notes?)\b/i.test(q) && (hasNavVerb || /^(my\s+)?notes?$/i.test(q))) {
    return {
      action: 'navigate',
      path: '/notes',
      command: { type: 'open_dock', tab: 'notes' },
      reply: `Opening Strategy Notes. You have ${ctx.notesCount} saved ${ctx.notesCount === 1 ? 'note' : 'notes'}.`,
    };
  }

  if (/\b(close|collapse|hide)\s+(the\s+)?(dock|bottom\s+panel|panel)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'close_dock' },
      reply: 'Collapsed the bottom workspace dock.',
    };
  }

  // 10. Multi-Chart Layout Switching
  if (/\b(4\s*charts?|four\s*charts?|quad\s*(chart|layout))\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_layout', layout: '4' },
      reply: 'Switching workspace to the 4-chart grid layout.',
    };
  }
  if (/\b(2\s*charts?\s*stacked|stacked\s*layout|vertical\s*split|2v)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_layout', layout: '2V' },
      reply: 'Switching workspace to two stacked charts.',
    };
  }
  if (/\b(2\s*charts?|two\s*charts?|side\s*by\s*side|split\s*screen|2h)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_layout', layout: '2H' },
      reply: 'Switching workspace to two charts side by side.',
    };
  }
  if (/\b(single\s*chart|1\s*chart\s*layout|one\s*chart)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_layout', layout: '1' },
      reply: 'Switching back to single chart view.',
    };
  }

  // 11. Chart Type Switching
  if (/\b(hollow\s+candles?)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_chart_type', chartType: 'HOLLOW' },
      reply: 'Switched chart style to Hollow Candles.',
    };
  }
  if (/\b(line\s+chart)\b/i.test(q) && /\b(switch|change|set|show|use)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_chart_type', chartType: 'LINE' },
      reply: 'Switched chart style to Line chart.',
    };
  }
  if (/\b(area\s+chart)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_chart_type', chartType: 'AREA' },
      reply: 'Switched chart style to Area chart.',
    };
  }
  if (/\b(ohlc\s+(chart|bars?))\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_chart_type', chartType: 'OHLC' },
      reply: 'Switched chart style to OHLC bars.',
    };
  }
  if (/\b(candlestick\s+chart|regular\s+candles?)\b/i.test(q) && /\b(switch|change|set|use)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_chart_type', chartType: 'CANDLES' },
      reply: 'Switched chart style to standard Candlesticks.',
    };
  }

  // 12. Indicators (Add / Clear / Core 4 / Query Active or Supported)
  if (/\b(clear|remove)\s+(all\s+)?indicators?\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'clear_indicators' },
      reply: 'Cleared all active indicators from the chart.',
    };
  }

  if (/\bcore\s*4\b/i.test(q)) {
    const withVwap = /\bvwap\b/i.test(q);
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'apply_core4', withVwap },
      reply: withVwap
        ? 'Applied the Core 4 + VWAP indicator preset (EMA 50, EMA 200, VWAP, ADX 14, RSI 14, and ATR 14).'
        : 'Applied the Core 4 indicator preset (EMA 50, EMA 200, ADX 14, RSI 14, and ATR 14).',
    };
  }

  for (const ind of INDICATOR_ALIASES) {
    if (ind.pattern.test(q) && /\b(add|apply|put|enable|turn\s+on|show)\b/i.test(q)) {
      return {
        action: 'navigate',
        path: '/chart',
        command: { type: 'add_indicator', name: ind.name },
        reply: `Added ${ind.label} to your ${ctx.symbol} chart.`,
      };
    }
  }

  if (/\b(what|which)\s+indicators?\b/i.test(q) || /\bsupported\s+indicators?\b/i.test(q) || /\bactive\s+indicators?\b/i.test(q)) {
    if (/\b(active|on\s+(my\s+|the\s+)?chart|currently)\b/i.test(q)) {
      if (ctx.activeIndicators.length === 0) {
        return {
          action: 'answer',
          reply: `You currently have no indicators active on ${ctx.symbol}. Say "add RSI", "add Bollinger Bands", or "apply Core 4" to add them.`,
        };
      }
      const list = ctx.activeIndicators
        .map((i) => (i.params?.period ? `${i.name}(${i.params.period})` : i.name))
        .join(', ');
      return {
        action: 'answer',
        reply: `You have ${ctx.activeIndicators.length} active ${ctx.activeIndicators.length === 1 ? 'indicator' : 'indicators'} on ${ctx.symbol}: ${list}.`,
      };
    }
    return {
      action: 'answer',
      reply:
        'TradingView 2.0 supports 21 zero-lookahead indicators: SMA, EMA, WMA, VWAP, Bollinger Bands, RSI, MACD, Stochastic, Stoch RSI, ATR, ADX, CCI, ROC, Momentum, OBV, Volume, Parabolic SAR, Ichimoku, Fibonacci, Donchian, and Supertrend.',
    };
  }

  // 13. Bar Replay & Live Mode Playback Controls
  if (/\b(live\s+mode|live\s+chart|go\s+live|start\s+live)\b/i.test(q)) {
    const turnOff = /\b(exit|stop|leave|disable|turn\s+off)\b/i.test(q);
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'toggle_live', enable: !turnOff },
      reply: turnOff
        ? `Exiting Live Chart mode on ${ctx.symbol}.`
        : `Starting free Live Chart mode on ${ctx.symbol}.`,
    };
  }

  if (/\b(step\s+forward|next\s+bar|next\s+candle|advance\s+(one\s+)?bar)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'step_forward' },
      reply: 'Stepping forward one bar in Bar Replay.',
    };
  }

  if (/\b(step\s+back(ward)?|previous\s+bar|previous\s+candle)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'step_backward' },
      reply: 'Stepping backward one bar in Bar Replay.',
    };
  }

  if (/\b(pause\s+replay|pause\s+playback|stop\s+replay\s+playback)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'pause_replay' },
      reply: 'Paused Bar Replay playback.',
    };
  }

  if (/\b(play\s+replay|resume\s+replay|resume\s+playback)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'play_replay' },
      reply: 'Playing Bar Replay.',
    };
  }

  const speedMatch = q.match(/\b(?:replay\s+speed|speed)\s*(?:to|=)?\s*(\d+(?:\.\d+)?)\s*x?\b/i);
  if (speedMatch) {
    const spd = Math.max(0.25, Math.min(20, Number(speedMatch[1])));
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'set_speed', speed: spd },
      reply: `Setting Bar Replay playback speed to ${spd}x.`,
    };
  }

  if (/\b(exit\s+replay|leave\s+replay|close\s+bar\s+replay)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'leave_replay' },
      reply: 'Exiting Bar Replay and returning to full history.',
    };
  }

  if (/\b(start\s+(bar\s+)?replay|open\s+(bar\s+)?replay|enter\s+(bar\s+)?replay)\b/i.test(q)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'enter_replay' },
      reply: 'Opening Bar Replay. Select a candle on the chart or resume your last replay timestamp.',
    };
  }

  // 14. Dismiss / Hide the Siri Orb when the user finishes their work
  if (
    /^(?:(?:okay|ok|alright)\s+)?(?:(?:thanks?(?:\s+you)?|thank\s+you(?:\s+so\s+much|\s+very\s+much)?)(?:[\s,]+(?:you\s+can\s+(?:go|leave)(?:\s+now)?|go(?:\s+away)?|leave|exit|bye|goodbye))?|you\s+can\s+(?:go|leave)(?:\s+now)?|go\s+away|go(?:\s+now)?|leave(?:\s+now)?|exit(?:\s+(?:orb|assistant))?|stop\s+listening|bye|goodbye|see\s+ya|that'?s\s+all|i'?m\s+done|nothing\s+else|dismiss|go\s+to\s+sleep|(?:close|hide|dismiss|minimize)(?:\s+(?:the\s+|this\s+)?(?:orb|assistant|siri|voice\s+assistant))?)[.!?]*$/i.test(
      q
    )
  ) {
    return {
      action: 'answer',
      command: { type: 'dismiss_orb' },
      reply: `Anytime! Say "${WAKE_WORD_DISPLAY}" whenever you need me again.`,
    };
  }

  // 15. Instrument & Timeframe Switching or Price Queries
  const matchedInst = matchInstrument(q);
  const matchedTf = matchTimeframe(q);

  const isPriceQuery = /\b(price|trading\s+at|quote|bid|ask|spread|how\s+much\s+is)\b/i.test(q);
  if (isPriceQuery) {
    if (matchedInst && matchedInst.symbol !== ctx.symbol) {
      const tk = ctx.liveTickers?.[matchedInst.symbol];
      if (tk) {
        const chgStr = `${tk.change_pct >= 0 ? '+' : ''}${tk.change_pct.toFixed(2)}%`;
        return {
          action: 'answer',
          reply: `${matchedInst.label} is currently streaming live at ${fmtPrice(tk.price, tk.price_precision)} (${chgStr} today). Bid is ${fmtPrice(tk.bid, tk.price_precision)} and Ask is ${fmtPrice(tk.ask, tk.price_precision)}. Say "switch to ${matchedInst.symbol}" to open its chart.`,
        };
      }
      return {
        action: 'navigate',
        path: '/chart',
        command: { type: 'switch_instrument', symbol: matchedInst.symbol },
        reply: `Switching your chart to ${matchedInst.label} so you can view its live price.`,
      };
    }
    if (ctx.currentPrice === null) {
      return {
        action: 'answer',
        reply: `You are viewing ${ctx.symbol} on the ${ctx.timeframe} timeframe, and candle prices are still loading.`,
      };
    }
    const modeLabel = ctx.liveMode ? 'Live mode' : ctx.replayActive ? 'Bar Replay' : 'Historical chart';
    const bidAsk =
      ctx.bid !== null && ctx.ask !== null
        ? ` Bid is ${fmtPrice(ctx.bid, ctx.precision)} and Ask is ${fmtPrice(ctx.ask, ctx.precision)}.`
        : '';
    return {
      action: 'answer',
      reply: `${ctx.displayName || ctx.symbol} (${ctx.symbol}) is currently at ${fmtPrice(ctx.currentPrice, ctx.precision)} on the ${ctx.timeframe} chart in ${modeLabel}.${bidAsk}`,
    };
  }

  if (matchedInst && (hasNavVerb || matchedTf !== null || q.length <= 28)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_instrument', symbol: matchedInst.symbol },
      reply: `Switching chart to ${matchedInst.label}.`,
    };
  }

  if (matchedTf && (hasNavVerb || /\b(timeframe|chart|switch|change|set)\b/i.test(q) || q.length <= 20)) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'switch_timeframe', timeframe: matchedTf },
      reply: `Switching ${ctx.symbol} timeframe to ${matchedTf}.`,
    };
  }

  // Generic "open chart" navigation
  if (/\b(chart)\b/i.test(q) && (hasNavVerb || /^chart$/i.test(q))) {
    return {
      action: 'navigate',
      path: '/chart',
      command: { type: 'navigate_view', view: 'chart' },
      reply: `Opening your ${ctx.symbol} (${ctx.timeframe}) chart.`,
    };
  }

  // 16. Active Chart / Workspace Status & TradingView 2.0 Website Knowledge Q&A
  if (/\b(what\s+(symbol|instrument|market|pair)|what\s+timeframe|what\s+mode|where\s+am\s+i|current\s+chart)\b/i.test(q)) {
    const mode = ctx.liveMode ? 'Live Chart mode' : ctx.replayActive ? 'Bar Replay mode' : 'Historical Chart mode';
    const px = ctx.currentPrice !== null ? ` at ${fmtPrice(ctx.currentPrice, ctx.precision)}` : '';
    return {
      action: 'answer',
      reply: `You are on the ${ctx.activeView} view, with ${ctx.symbol} (${ctx.timeframe}, ${ctx.chartType.toLowerCase()}) selected in ${mode}${px}.`,
    };
  }

  if (/\b(what\s+instruments?|available\s+(markets?|instruments?|pairs?|symbols?)|which\s+markets?)\b/i.test(q)) {
    const list =
      ctx.instruments.length > 0
        ? ctx.instruments.map((i) => i.symbol).join(', ')
        : 'XAU/USD, XAG/USD, USOIL, EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, NZD/USD, and USD/INR';
    return {
      action: 'answer',
      reply: `TradingView 2.0 includes ${ctx.instruments.length || 10} markets: ${list}. Say "switch to Gold" or "open Watchlist" to explore them.`,
    };
  }

  if (/\b(keyboard\s+shortcuts?|hotkeys?|shortcuts?)\b/i.test(q)) {
    return {
      action: 'answer',
      reply:
        'TradingView 2.0 keyboard shortcuts: Shift + Down toggles Play or Pause, Shift + Right steps forward one bar, Shift + Left steps backward, Home restarts Bar Replay, and Escape exits the active drawing tool or closes open drawers.',
    };
  }

  if (/\b(how\s+does\s+(bar\s+)?replay\s+work|what\s+is\s+(bar\s+)?replay|what\s+is\s+TradingView 2.0)\b/i.test(q)) {
    return {
      action: 'answer',
      reply:
        'TradingView 2.0 is a zero-lookahead Bar Replay and leveraged paper-trading simulator. Pick any historical candle to hide future bars, step forward bar by bar, place simulated market or pending orders with stop-loss and take-profit, and review your stats in the Journal, Analytics, Calendar, and Strategy Backtester.',
    };
  }

  if (/\b(hello|hi|hey|good\s+(morning|afternoon|evening)|who\s+are\s+you|what\s+can\s+you\s+do|help)\b/i.test(q)) {
    return {
      action: 'answer',
      reply:
        `Hi! Say "${WAKE_WORD_DISPLAY}" anytime to summon me. Ask if any trades have been taken, say "check my stats" or "open my journal", ask for your account balance or chart price, switch instruments or timeframes, add indicators, or navigate anywhere on TradingView 2.0.`,
    };
  }

  // 17. Strict Website-Only Fallback for anything outside TradingView 2.0
  return {
    action: 'answer',
    reply: WEBSITE_ONLY_REFUSAL,
  };
}

// ---------------------------------------------------------------------------
// Loss analysis ("where did I lose?")
// ---------------------------------------------------------------------------

export function buildLossAnalysisReply(ctx: WebsiteVoiceContext): string {
  const losers = ctx.trades.filter((t) => Number(t.net_pnl ?? 0) < 0);
  const floating = ctx.positions.filter((p) => Number(p.unrealized_pnl ?? 0) < 0);

  if (losers.length === 0 && floating.length === 0) {
    return ctx.trades.length === 0 && ctx.positions.length === 0
      ? "You haven't lost anything, because you haven't taken any trades yet."
      : "Good news. You haven't lost money on any trade so far, and no open position is in the red.";
  }

  const parts: string[] = [];
  if (losers.length > 0) {
    const total = losers.reduce((s, t) => s + Number(t.net_pnl ?? 0), 0);
    const worst = losers.reduce((a, b) => (Number(b.net_pnl) < Number(a.net_pnl) ? b : a), losers[0]);
    const prec = precisionForSymbol(worst.instrument, ctx);

    const byInstrument = new Map<string, number>();
    for (const t of losers) {
      byInstrument.set(t.instrument, (byInstrument.get(t.instrument) ?? 0) + Number(t.net_pnl ?? 0));
    }
    const [worstSym, worstSymLoss] = [...byInstrument.entries()].sort((a, b) => a[1] - b[1])[0];

    const stopOuts = losers.filter((t) => /STOP|LIQUID/i.test(t.closing_reason ?? '')).length;

    parts.push(
      `You have ${losers.length} losing ${losers.length === 1 ? 'trade' : 'trades'} totalling ${fmtSignedUsd(total)}.`
    );
    parts.push(
      `Your worst trade was a ${worst.direction} on ${worst.instrument} from ${fmtPrice(worst.entry_price, prec)} to ${fmtPrice(worst.exit_price, prec)}, losing ${fmtUsd(Math.abs(Number(worst.net_pnl)))}.`
    );
    parts.push(`Most of your losses came from ${worstSym}, at ${fmtSignedUsd(worstSymLoss)}.`);
    if (stopOuts > 0) {
      parts.push(`${stopOuts} of them ended on a stop-loss or liquidation.`);
    }
  } else {
    parts.push('You have no closed losing trades.');
  }

  if (floating.length > 0) {
    const f = floating.reduce((s, p) => s + Number(p.unrealized_pnl ?? 0), 0);
    parts.push(
      `Right now ${floating.length} open ${floating.length === 1 ? 'position is' : 'positions are'} in the red by ${fmtSignedUsd(f)}.`
    );
  }
  return parts.join(' ');
}

// ---------------------------------------------------------------------------
// Multi-step task planner: "open my journal, go to this street, check where did I lose"
// ---------------------------------------------------------------------------

const ACTION_VERBS =
  'open|go|show|view|check|switch|change|add|apply|tell|find|close|hide|what|whats|is|are|how|where|why|take|display|look|play|pause|step|start|exit|clear|set|place|buy|sell|compare|list|read|give|run|do|have|did';

const FILLER_STEP_REGEX = /^(?:please|thanks?|thank you|ok|okay|now|for me|alright|yes|sure|bro)?[\s.!?]*$/i;

/** Splits a spoken request into ordered steps ("then", "after that", commas, "and <verb>"). */
export function splitIntoSteps(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];

  const marked = cleaned
    .replace(/\b(?:and\s+then|after\s+that|after\s+this|afterwards|after\s+which|and\s+after\s+that|next|then)\b/gi, '|')
    .replace(/[;,]+/g, '|')
    .replace(new RegExp(`\\s+and\\s+(?=(?:${ACTION_VERBS})\\b)`, 'gi'), '|');

  return marked
    .split('|')
    .map((s) => s.replace(/^(?:and|also|please)\s+/i, '').replace(/[\s.!?]+$/g, '').trim())
    .filter((s) => s.length > 0 && !FILLER_STEP_REGEX.test(s));
}

function lowerFirst(s: string): string {
  return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

function thinkTimeFor(steps: number): number {
  if (steps > 5) return 1200 + steps * 180; // big task: noticeably thinks without feeling sluggish
  if (steps > 1) return 350 + steps * 120;
  return 120;
}

/**
 * Main entry point. Handles the wake word, then runs one request or a whole chain of steps,
 * returning the combined spoken summary plus the ordered website commands to execute.
 */
export async function evaluateWebsiteVoiceQuery(
  rawText: string,
  ctx: WebsiteVoiceContext
): Promise<VoiceActionResult> {
  const trimmed = rawText.trim();
  const wake = parseWakeWord(trimmed);
  const body = wake.matched ? wake.remainder : trimmed;
  if (!body) return evaluateSingleStep(trimmed, ctx);

  // Run full trade order parsing before splitting on "and"/commas so SL/TP stay attached
  const directOrder = parseTradeOrderCommand(body, ctx);
  if (directOrder) return directOrder;

  const steps = splitIntoSteps(body);
  if (steps.length <= 1) {
    return evaluateSingleStep(steps[0] ?? body, ctx);
  }

  const done: { step: string; result: VoiceActionResult }[] = [];
  const skipped: string[] = [];
  for (const step of steps) {
    const result = await evaluateSingleStep(step, ctx);
    if (result.reply === WEBSITE_ONLY_REFUSAL) skipped.push(step);
    else done.push({ step, result });
  }

  const commands: VoiceWebsiteCommand[] = [];
  for (const d of done) {
    if (d.result.command && d.result.command.type !== 'dismiss_orb') commands.push(d.result.command);
  }

  const spoken: string[] = [`Okay, I went through ${steps.length} steps.`];
  done.forEach((d, i) => {
    const lead = i === 0 ? 'First, ' : i === done.length - 1 ? 'Finally, ' : 'Then, ';
    spoken.push(`${lead}${lowerFirst(d.result.reply)}`);
  });
  for (const s of skipped) {
    spoken.push(`I skipped "${s}" because I can only help with things inside TradingView 2.0.`);
  }

  const lastPath = [...done].reverse().find((d) => d.result.path)?.result.path;
  return {
    action: commands.length > 0 ? 'navigate' : 'answer',
    path: lastPath,
    commands,
    command: commands[commands.length - 1],
    reply: spoken.join(' '),
    stepCount: steps.length,
    thinkMs: thinkTimeFor(steps.length),
  };
}
