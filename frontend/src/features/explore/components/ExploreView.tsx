import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  Compass,
  Database,
  Layers,
  PlayCircle,
  Radio,
  Search,
  Wallet,
} from 'lucide-react';
import {
  AnalyticsPayload,
  InstrumentSpec,
  LiveNewsItem,
  MarketTickerSnapshot,
  OpenPosition,
  TradeRecord,
} from '../../../types/simulator';
import { LiveSparkline } from '../../../components/common/LiveSparkline';

interface Props {
  instruments: InstrumentSpec[];
  tickers?: Record<string, MarketTickerSnapshot>;
  news?: LiveNewsItem[];
  positions?: OpenPosition[];
  analytics?: AnalyticsPayload;
  trades: TradeRecord[];
  sessions: { session_id: string; name: string; symbol: string; current_ts: number; updated_at: string }[];
  onOpenInstrument: (symbol: string, mode?: 'live' | 'replay') => void;
  onOpenSessions: () => void;
  onOpenData: () => void;
  onOpenAnalytics: () => void;
  onRestoreSession: (id: string) => void;
}

function fmtPx(val: number | undefined | null, precision: number): string {
  if (val === undefined || val === null || !Number.isFinite(val)) return '--';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
}

export const ExploreView: React.FC<Props> = ({
  instruments,
  tickers = {},
  news = [],
  positions = [],
  analytics,
  trades,
  sessions,
  onOpenInstrument,
  onOpenSessions,
  onOpenData,
  onOpenAnalytics,
  onRestoreSession,
}) => {
  const [cat, setCat] = useState<'Overview' | 'Metals' | 'Forex' | 'Commodities'>('Overview');
  const [query, setQuery] = useState('');

  const filtered = instruments.filter((i) => {
    const ic = i.asset_category.toLowerCase();
    if (cat !== 'Overview' && ic !== cat.toLowerCase() && !(cat === 'Commodities' && ic === 'energy')) return false;
    if (
      query.trim() &&
      !i.symbol.toLowerCase().includes(query.toLowerCase()) &&
      !i.display_name.toLowerCase().includes(query.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const acc = analytics?.account;
  const qual = analytics?.quality;
  const equity = acc?.current_equity ?? 100000;
  const retPct = acc?.return_percentage ?? 0;

  return (
    <div className="flex-1 overflow-y-auto bg-[#080c14] text-[#e2e8f0] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Hero Banner */}
        <div className="relative overflow-hidden rounded-2xl border border-[#1c2638] bg-gradient-to-r from-[#0e1627] via-[#0c1220] to-[#10192d] p-5 shadow-xl">
          <div className="pointer-events-none absolute -top-24 left-1/3 w-80 h-80 rounded-full bg-blue-500/10 blur-3xl" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#2962ff]/20 border border-[#2962ff]/40 flex items-center justify-center text-[#6da0ff]">
                <Compass size={20} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">Explore Live Markets</h1>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                    24/7 Live Pulse
                  </span>
                </div>
                <p className="text-xs text-[#8b9bb4] mt-0.5">
                  Real-time market cards, portfolio telemetry, saved replay sessions, and recent execution flow
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-72">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748b]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Gold, EUR/USD, Crude Oil…"
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#080c14] border border-[#233047] text-white placeholder-[#64748b] rounded-xl outline-none focus:border-cyan-400/70 transition"
              />
            </div>
          </div>

          {/* 4 Command Telemetry Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
            <button
              onClick={onOpenAnalytics}
              className="text-left rounded-xl bg-[#0a0f18]/90 hover:bg-[#11192a] border border-[#1c273b] hover:border-[#2962ff]/60 p-3.5 transition group"
            >
              <div className="flex items-center justify-between text-[#7c8da6]">
                <span className="text-[11px] font-semibold">Live Account Equity</span>
                <Wallet size={14} className="text-[#5b8cff]" />
              </div>
              <div className="mt-1.5 font-mono text-base font-bold text-white tabular-nums">
                ${equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className={`text-[11px] font-mono mt-0.5 ${retPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {retPct >= 0 ? '+' : ''}
                {retPct.toFixed(2)}% net return
              </div>
            </button>

            <button
              onClick={onOpenAnalytics}
              className="text-left rounded-xl bg-[#0a0f18]/90 hover:bg-[#11192a] border border-[#1c273b] hover:border-[#2962ff]/60 p-3.5 transition"
            >
              <div className="flex items-center justify-between text-[#7c8da6]">
                <span className="text-[11px] font-semibold">Performance &amp; Trades</span>
                <BarChart3 size={14} className="text-emerald-400" />
              </div>
              <div className="mt-1.5 font-mono text-base font-bold text-white">
                {qual ? `${qual.win_rate_pct}% Win` : '0% Win'}
              </div>
              <div className="text-[11px] text-[#8b9bb4] mt-0.5">
                {positions.length} open · {trades.length} closed
              </div>
            </button>

            <button
              onClick={onOpenSessions}
              className="text-left rounded-xl bg-[#0a0f18]/90 hover:bg-[#11192a] border border-[#1c273b] hover:border-[#2962ff]/60 p-3.5 transition"
            >
              <div className="flex items-center justify-between text-[#7c8da6]">
                <span className="text-[11px] font-semibold">Replay Checkpoints</span>
                <Clock size={14} className="text-amber-400" />
              </div>
              <div className="mt-1.5 font-mono text-base font-bold text-white">{sessions.length}</div>
              <div className="text-[11px] text-[#8b9bb4] mt-0.5">Saved replay sessions</div>
            </button>

            <button
              onClick={onOpenData}
              className="text-left rounded-xl bg-[#0a0f18]/90 hover:bg-[#11192a] border border-[#1c273b] hover:border-[#2962ff]/60 p-3.5 transition"
            >
              <div className="flex items-center justify-between text-[#7c8da6]">
                <span className="text-[11px] font-semibold">Data Pipeline</span>
                <Database size={14} className="text-cyan-400" />
              </div>
              <div className="mt-1.5 font-mono text-base font-bold text-white">{instruments.length || 10} Markets</div>
              <div className="text-[11px] text-[#8b9bb4] mt-0.5">CSV &amp; Parquet ready</div>
            </button>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(['Overview', 'Metals', 'Forex', 'Commodities'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setCat(tab)}
              className={`px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                cat === tab
                  ? 'bg-[#2962ff] text-white shadow-[0_4px_14px_rgba(41,98,255,0.35)]'
                  : 'bg-[#101622] border border-[#1d2739] text-[#94a3b8] hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Live Market Spotlight Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filtered.map((inst) => {
            const tk = tickers[inst.symbol];
            const prec = tk?.price_precision ?? inst.price_precision;
            const up = (tk?.change_pct ?? 0) >= 0;
            const av = inst.availability;

            return (
              <div
                key={inst.symbol}
                onClick={() => onOpenInstrument(inst.symbol, 'live')}
                className="group rounded-2xl border border-[#1c2638] hover:border-cyan-400/50 bg-[#0e1421]/95 hover:bg-[#121a2b] p-4 shadow-lg cursor-pointer transition-all flex flex-col justify-between gap-3.5"
              >
                {/* Card Header */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-base text-white tracking-tight">{inst.symbol}</span>
                      <span className="text-[9.5px] uppercase px-1.5 py-0.5 rounded bg-[#182235] border border-[#24324c] text-[#8b9bb4] font-semibold">
                        {inst.asset_category}
                      </span>
                    </div>
                    <div className="text-xs text-[#7c8da6] mt-0.5">{inst.display_name}</div>
                  </div>

                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    LIVE
                  </span>
                </div>

                {/* Live Price + Sparkline */}
                <div className="flex items-end justify-between gap-3 py-1">
                  <div>
                    <div className="font-mono text-xl font-bold text-white tabular-nums">
                      {tk ? fmtPx(tk.price, prec) : '--'}
                    </div>
                    {tk ? (
                      <div
                        className={`inline-flex items-center gap-1 text-xs font-mono font-semibold mt-0.5 tabular-nums ${
                          up ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                        <span>
                          {up ? '+' : ''}
                          {fmtPx(tk.change, prec)} ({up ? '+' : ''}
                          {tk.change_pct.toFixed(2)}%)
                        </span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#64748b]">Connecting live feed…</div>
                    )}
                  </div>

                  <LiveSparkline points={tk?.sparkline || []} positive={up} width={112} height={38} />
                </div>

                {/* Bid / Ask & Historical Bar Availability */}
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#090e17] border border-[#172033] px-3 py-2 text-[11px] font-mono tabular-nums">
                  <div>
                    <span className="text-[#64748b] block text-[9.5px] uppercase">Bid / Ask</span>
                    <span className="text-[#cbd5e1]">
                      {tk ? `${fmtPx(tk.bid, prec)} / ${fmtPx(tk.ask, prec)}` : '--'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[#64748b] block text-[9.5px] uppercase">Replay Dataset</span>
                    <span className="text-cyan-300">
                      {av?.available ? `${av.bar_count.toLocaleString()} bars` : 'Live Stream'}
                    </span>
                  </div>
                </div>

                {/* Card Footer Buttons */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInstrument(inst.symbol, 'live');
                    }}
                    className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-400/30 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Radio size={12} />
                    <span>Open Live Chart</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenInstrument(inst.symbol, 'replay');
                    }}
                    className="py-1.5 px-3 rounded-xl bg-[#162033] hover:bg-[#2962ff] text-[#cbd5e1] hover:text-white border border-[#24324d] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <PlayCircle size={13} />
                    <span>Replay</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Trading News Feed */}
        <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 shadow-lg space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Radio size={15} className="text-cyan-400" />
              <span>Live Trading News</span>
            </h2>
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {news.length > 0 ? `${news.length} Headlines` : 'Refreshing…'}
            </span>
          </div>
          {news.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {news.slice(0, 8).map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-[#090d16] hover:bg-[#11192a] border border-[#182235] hover:border-cyan-400/40 p-3 flex flex-col gap-1.5 transition"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-bold uppercase tracking-wider text-cyan-300">{item.source}</span>
                    {item.symbol && (
                      <span className="px-1.5 py-0.5 rounded bg-[#162136] text-[#cbd5e1] font-mono">
                        {item.symbol}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-white leading-snug line-clamp-2">
                    {item.title}
                  </div>
                  {item.summary && (
                    <div className="text-[11px] text-[#7c8da6] line-clamp-2">{item.summary}</div>
                  )}
                </a>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#1e2a40] py-6 text-center text-xs text-[#7c8da6]">
              Live market headlines will appear here automatically when the backend can reach public RSS feeds.
            </div>
          )}
        </div>

        {/* Bottom Split: Saved Replay Sessions & Recent Closed Trades */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 shadow-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers size={15} className="text-cyan-400" />
                <span>Saved Replay Sessions</span>
              </h2>
              <span className="text-[11px] font-mono text-[#7c8da6]">{sessions.length} total</span>
            </div>

            <div className="space-y-2">
              {sessions.slice(0, 5).map((s) => (
                <div
                  key={s.session_id}
                  className="flex items-center justify-between rounded-xl bg-[#090d16] border border-[#182235] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">{s.name}</div>
                    <div className="text-[11px] text-[#7c8da6] font-mono mt-0.5">
                      {s.symbol} · {new Date(s.current_ts * 1000).toISOString().replace('T', ' ').slice(0, 16)} UTC
                    </div>
                  </div>
                  <button
                    onClick={() => onRestoreSession(s.session_id)}
                    className="px-3 py-1.5 rounded-lg bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold transition"
                  >
                    Resume
                  </button>
                </div>
              ))}
              {sessions.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#1e2a40] py-6 text-center text-xs text-[#7c8da6]">
                  No saved replay sessions yet. Save any checkpoint from the Bar Replay toolbar on the Chart tab.
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 shadow-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <BarChart3 size={15} className="text-emerald-400" />
                <span>Recent Closed Trades</span>
              </h2>
              <span className="text-[11px] font-mono text-[#7c8da6]">{trades.length} executed</span>
            </div>

            <div className="space-y-2">
              {trades.slice(0, 5).map((t) => (
                <div
                  key={t.trade_id}
                  className="flex items-center justify-between rounded-xl bg-[#090d16] border border-[#182235] px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        t.direction === 'LONG'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                          : 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                      }`}
                    >
                      {t.direction}
                    </span>
                    <div>
                      <div className="font-bold text-white">{t.instrument}</div>
                      <div className="text-[10.5px] font-mono text-[#7c8da6]">
                        {t.entry_price} → {t.exit_price} · {t.leverage}x
                      </div>
                    </div>
                  </div>
                  <div
                    className={`font-mono font-bold tabular-nums ${
                      t.net_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {t.net_pnl >= 0 ? '+' : ''}${t.net_pnl.toFixed(2)}
                  </div>
                </div>
              ))}
              {trades.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#1e2a40] py-6 text-center text-xs text-[#7c8da6]">
                  No completed trades yet. Execute live or replay paper trades from the Chart tab to build your track record.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
