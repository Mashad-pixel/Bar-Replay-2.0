import React, { useState } from 'react';
import { BarChart3, Calendar, Database, PlayCircle, Search } from 'lucide-react';
import { AnalyticsPayload, InstrumentSpec, TradeRecord } from '../../../types/simulator';

interface Props {
  instruments: InstrumentSpec[];
  analytics?: AnalyticsPayload;
  trades: TradeRecord[];
  sessions: { session_id: string; name: string; symbol: string; current_ts: number; updated_at: string }[];
  onOpenInstrument: (symbol: string) => void;
  onOpenSessions: () => void;
  onOpenData: () => void;
  onOpenAnalytics: () => void;
  onRestoreSession: (id: string) => void;
}

export const ExploreView: React.FC<Props> = ({
  instruments,
  analytics,
  trades,
  sessions,
  onOpenInstrument,
  onOpenSessions,
  onOpenData,
  onOpenAnalytics,
  onRestoreSession,
}) => {
  const [cat, setCat] = useState<'Overview' | 'Forex' | 'Metals' | 'Commodities'>('Overview');
  const [query, setQuery] = useState('');

  const filtered = instruments.filter((i) => {
    const ic = i.asset_category.toLowerCase();
    if (cat !== 'Overview' && ic !== cat.toLowerCase() && !(cat === 'Commodities' && ic === 'energy')) return false;
    if (query.trim() && !i.symbol.toLowerCase().includes(query.toLowerCase()) && !i.display_name.toLowerCase().includes(query.toLowerCase())) {
      return false;
    }
    return true;
  });

  const acc = analytics?.account;

  return (
    <div className="flex-1 overflow-y-auto bg-[#f7f8fa] text-[#131722] p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Search Bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-lg font-bold text-[#131722]">Explore Markets</h1>
            <p className="text-xs text-[#64748b]">Historical datasets, saved sessions, and replay performance</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find instrument..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-gray-200 rounded-xl outline-none focus:border-[#2962ff]"
            />
          </div>
        </div>

        {/* 3 Clean Functional Utility Cards */}
        <div className="grid grid-cols-3 gap-3">
          <button
            onClick={onOpenSessions}
            className="bg-white border border-gray-200 hover:border-[#2962ff] rounded-2xl p-4 flex flex-col items-center justify-center gap-1.5 shadow-sm transition"
          >
            <Calendar size={20} className="text-[#131722]" />
            <span className="text-xs font-bold text-[#131722]">Sessions</span>
            <span className="text-[11px] text-[#64748b]">{sessions.length} saved</span>
          </button>
          <button
            onClick={onOpenData}
            className="bg-white border border-gray-200 hover:border-[#2962ff] rounded-2xl p-4 flex flex-col items-center justify-center gap-1.5 shadow-sm transition"
          >
            <Database size={20} className="text-[#131722]" />
            <span className="text-xs font-bold text-[#131722]">Data Pipeline</span>
            <span className="text-[11px] text-[#64748b]">CSV / Parquet</span>
          </button>
          <button
            onClick={onOpenAnalytics}
            className="bg-white border border-gray-200 hover:border-[#2962ff] rounded-2xl p-4 flex flex-col items-center justify-center gap-1.5 shadow-sm transition"
          >
            <BarChart3 size={20} className="text-[#131722]" />
            <span className="text-xs font-bold text-[#131722]">Analytics</span>
            <span className="text-[11px] text-[#64748b]">
              {acc ? `${acc.return_percentage >= 0 ? '+' : ''}${acc.return_percentage.toFixed(2)}%` : '0.00%'}
            </span>
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(['Overview', 'Metals', 'Forex', 'Commodities'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setCat(tab)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                cat === tab ? 'bg-[#e2e8f0] text-[#0f172a]' : 'text-[#64748b] hover:bg-gray-200/50'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Market Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((inst) => {
            const av = inst.availability;
            const rangeText =
              av?.start_ts && av?.end_ts
                ? `${new Date(av.start_ts * 1000).toISOString().slice(0, 10)} to ${new Date(av.end_ts * 1000).toISOString().slice(0, 10)}`
                : inst.symbol === 'USD/INR'
                ? 'Requires verified provider'
                : 'Run download_dukascopy script';

            return (
              <div
                key={inst.symbol}
                onClick={() => onOpenInstrument(inst.symbol)}
                className="bg-white border border-gray-200 hover:border-[#2962ff] rounded-2xl p-4 shadow-sm cursor-pointer transition flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-[#131722]">{inst.symbol}</div>
                    <div className="text-xs text-[#64748b]">{inst.display_name}</div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      av?.available ? 'bg-emerald-50 text-[#089981]' : 'bg-amber-50 text-[#d97706]'
                    }`}
                  >
                    {av?.available ? `${av.bar_count.toLocaleString()} bars` : 'Offline'}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#64748b] font-mono border-t border-gray-100 pt-2.5">
                  <span className="truncate">{rangeText}</span>
                  <span className="inline-flex items-center gap-1 text-[#2962ff] font-sans font-semibold shrink-0">
                    <PlayCircle size={13} /> Bar Replay
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Recent Saved Sessions & Executed Replay Trades (Real User Data Only) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-2.5">
            <h2 className="text-sm font-bold text-[#131722]">Saved Replay Sessions</h2>
            {sessions.slice(0, 5).map((s) => (
              <div key={s.session_id} className="flex items-center justify-between border-t border-gray-100 pt-2 text-xs">
                <div>
                  <div className="font-semibold text-[#131722]">{s.name}</div>
                  <div className="text-[11px] text-[#64748b] font-mono">
                    {s.symbol} · {new Date(s.current_ts * 1000).toISOString().replace('T', ' ').slice(0, 16)} UTC
                  </div>
                </div>
                <button
                  onClick={() => onRestoreSession(s.session_id)}
                  className="px-2.5 py-1 rounded-lg bg-[#2962ff] text-white font-semibold"
                >
                  Resume
                </button>
              </div>
            ))}
            {sessions.length === 0 && (
              <p className="text-xs text-[#64748b] py-3">No saved sessions yet. Save a replay session from the Chart tab.</p>
            )}
          </div>

          <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-2.5">
            <h2 className="text-sm font-bold text-[#131722]">Recent Closed Trades</h2>
            {trades.slice(0, 5).map((t) => (
              <div key={t.trade_id} className="flex items-center justify-between border-t border-gray-100 pt-2 text-xs">
                <div>
                  <span className="font-bold text-[#131722]">{t.instrument}</span>
                  <span className={`ml-2 font-bold ${t.direction === 'LONG' ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                    {t.direction}
                  </span>
                  <span className="ml-2 text-[#64748b] font-mono">{t.leverage}x</span>
                </div>
                <div className={`font-mono font-bold ${t.net_pnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                  {t.net_pnl >= 0 ? '+' : ''}${t.net_pnl.toFixed(2)}
                </div>
              </div>
            ))}
            {trades.length === 0 && (
              <p className="text-xs text-[#64748b] py-3">No completed trades yet. Practice entries and exits in Chart Replay.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
