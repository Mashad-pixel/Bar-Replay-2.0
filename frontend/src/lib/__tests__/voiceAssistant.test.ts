import { describe, expect, it } from 'vitest';
import {
  evaluateWebsiteVoiceQuery,
  type WebsiteVoiceContext,
} from '../voiceAssistant';

function makeContext(overrides?: Partial<WebsiteVoiceContext>): WebsiteVoiceContext {
  return {
    activeView: 'chart',
    dockOpen: false,
    dockTab: 'positions',
    symbol: 'XAU/USD',
    displayName: 'Gold Spot / US Dollar',
    precision: 2,
    timeframe: '15m',
    chartType: 'CANDLES',
    layout: '1',
    liveMode: false,
    replayActive: true,
    isPlaying: false,
    speed: 1,
    currentPrice: 2655.4,
    bid: 2655.33,
    ask: 2655.47,
    positions: [],
    pendingOrders: [],
    trades: [],
    analytics: {
      account: {
        initial_capital: 100000,
        current_balance: 101250,
        current_equity: 101304,
        realized_pnl: 1250,
        unrealized_pnl: 54,
        net_pnl: 1304,
        return_percentage: 1.25,
        used_margin: 265.54,
        available_margin: 101038.46,
        margin_level_pct: 38150,
        total_trading_fees: 14.2,
      },
      profitability: {
        average_winning_trade: 520,
        average_losing_trade: -155,
      },
      quality: {
        total_trades: 5,
        winning_trades: 3,
        losing_trades: 2,
        win_rate_pct: 60,
        profit_factor: 2.15,
      },
      risk: {
        max_drawdown_usd: 310,
        max_drawdown_pct: 0.31,
        liquidation_count: 0,
      },
      visual: {
        balance_curve: [],
        by_instrument: {},
        by_timeframe: {},
        by_leverage: {},
      },
    },
    instruments: [
      {
        symbol: 'XAU/USD',
        display_name: 'Gold Spot / US Dollar',
        asset_category: 'Metals',
        base_currency: 'XAU',
        quote_currency: 'USD',
        price_precision: 2,
        min_price_increment: '0.01',
        contract_size: '100',
        trading_sessions: '24x5',
        spread_assumption: '0.14',
        commission_rate: '0.0001',
        maintenance_margin_rate: '0.005',
      },
      {
        symbol: 'EUR/USD',
        display_name: 'Euro / US Dollar',
        asset_category: 'Forex',
        base_currency: 'EUR',
        quote_currency: 'USD',
        price_precision: 5,
        min_price_increment: '0.00001',
        contract_size: '100000',
        trading_sessions: '24x5',
        spread_assumption: '0.0001',
        commission_rate: '0.00005',
        maintenance_margin_rate: '0.005',
      },
    ],
    activeIndicators: [],
    supportedIndicators: ['SMA', 'EMA', 'RSI', 'MACD', 'BOLLINGER', 'VWAP'],
    sessionsCount: 2,
    notesCount: 3,
    unreadAlertsCount: 1,
    ...overrides,
  };
}

describe('ReplayDesk Siri Website Voice Assistant', () => {
  it('opens the Trade Journal when user asks to open their journal', async () => {
    const res = await evaluateWebsiteVoiceQuery('Open my journal', makeContext());
    expect(res.action).toBe('navigate');
    expect(res.path).toBe('/journal');
    expect(res.command).toEqual({ type: 'navigate_view', view: 'journal' });
    expect(res.reply).toContain('Opening your Trade Journal');
  });

  it('opens stats panel AND speaks trading stats when user asks to check stats', async () => {
    const res = await evaluateWebsiteVoiceQuery('Check my stats', makeContext());
    expect(res.action).toBe('navigate');
    expect(res.path).toBe('/stats');
    expect(res.command).toEqual({ type: 'open_dock', tab: 'analytics' });
    expect(res.reply).toContain('Opening your trading stats');
    expect(res.reply).toContain('$101,250.00');
    expect(res.reply).toContain('60%');
    expect(res.reply).toContain('2.15');
  });

  it('tells stats directly when user asks for win rate or performance figures', async () => {
    const res = await evaluateWebsiteVoiceQuery('Tell me my stats and win rate', makeContext());
    expect(res.action).toBe('answer');
    expect(res.reply).toContain('60%');
    expect(res.reply).toContain('5 completed trades');
  });

  it('reports clearly when NO trades have been taken', async () => {
    const ctx = makeContext({ positions: [], trades: [], pendingOrders: [] });
    const res = await evaluateWebsiteVoiceQuery(
      'Is there any trades which have been taken?',
      ctx
    );
    expect(res.reply).toMatch(/No, you haven't currently taken any trades/i);
  });

  it('describes the active open trade and current position when a trade is open', async () => {
    const ctx = makeContext({
      positions: [
        {
          position_id: 'POS-1',
          symbol: 'XAU/USD',
          direction: 'LONG',
          entry_price: 2650.0,
          mark_price: 2655.4,
          base_units: 10,
          lots: 0.1,
          leverage: 100,
          margin_used: 265.0,
          margin_mode: 'ISOLATED',
          entry_ts: 1700000000,
          timeframe: '15m',
          stop_loss: 2640.0,
          take_profit: 2675.0,
          liquidation_price: 2624.5,
          unrealized_pnl: 54.0,
        },
      ],
      trades: [],
    });

    const res = await evaluateWebsiteVoiceQuery(
      'Is there any trades which have been taken?',
      ctx
    );
    expect(res.reply).toMatch(/Yes, you have taken a trade/i);
    expect(res.reply).toContain('LONG 0.10 lots on XAU/USD');
    expect(res.reply).toContain('2,650.00');
    expect(res.reply).toContain('2,655.40');
    expect(res.reply).toContain('+$54.00');
  });

  it('distinguishes past closed trades when no position is currently open', async () => {
    const ctx = makeContext({
      positions: [],
      trades: [
        {
          trade_id: 'TR-1',
          instrument: 'EUR/USD',
          direction: 'SHORT',
          order_type: 'MARKET',
          entry_price: 1.085,
          exit_price: 1.082,
          entry_timestamp: 1700000000,
          exit_timestamp: 1700003600,
          position_size: 10000,
          lot_size: 0.1,
          leverage: 50,
          margin_used: 217,
          gross_pnl: 30,
          opening_fees: 0.5,
          closing_fees: 0.5,
          net_pnl: 29,
          return_percentage: 13.36,
          trade_duration: 3600,
          closing_reason: 'TAKE_PROFIT',
          replay_date: '2026-11-10',
          chart_timeframe: '15m',
        },
      ],
    });

    const res = await evaluateWebsiteVoiceQuery('Have I taken any trades?', ctx);
    expect(res.reply).toContain('Yes, you have taken 1 completed trade');
    expect(res.reply).toContain('no open position right now');
    expect(res.reply).toContain('SHORT on EUR/USD');
    expect(res.reply).toContain('+$29.00');
  });

  it('switches instruments, timeframes, indicators, and views inside ReplayDesk', async () => {
    const symRes = await evaluateWebsiteVoiceQuery('Switch to EUR/USD', makeContext());
    expect(symRes.command).toEqual({ type: 'switch_instrument', symbol: 'EUR/USD' });

    const tfRes = await evaluateWebsiteVoiceQuery('Change timeframe to 1 hour', makeContext());
    expect(tfRes.command).toEqual({ type: 'switch_timeframe', timeframe: '1h' });

    const indRes = await evaluateWebsiteVoiceQuery('Add Bollinger Bands', makeContext());
    expect(indRes.command).toEqual({ type: 'add_indicator', name: 'BOLLINGER' });

    const btRes = await evaluateWebsiteVoiceQuery('Open backtester', makeContext());
    expect(btRes.command).toEqual({ type: 'navigate_view', view: 'backtest' });

    const calRes = await evaluateWebsiteVoiceQuery('Show trading calendar', makeContext());
    expect(calRes.command).toEqual({ type: 'navigate_view', view: 'calendar' });
  });

  it('strictly refuses questions or navigation outside ReplayDesk website scope', async () => {
    for (const offTopic of [
      'What is the weather in Tokyo today?',
      'Open YouTube',
      'Tell me a funny joke',
      'Who is the president?',
      'Give me a pasta recipe',
      'How do I bake a cake?',
    ]) {
      const res = await evaluateWebsiteVoiceQuery(offTopic, makeContext());
      expect(res.action).toBe('answer');
      expect(res.command).toBeUndefined();
      expect(res.reply).toContain('only answer questions and perform actions inside ReplayDesk');
    }
  });
});
