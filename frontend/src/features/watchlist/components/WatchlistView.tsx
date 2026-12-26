import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Database,
  Play,
  Plus,
  Radio,
  Search,
  Star,
} from 'lucide-react';
import { InstrumentSpec, MarketTickerSnapshot } from '../../../types/simulator';
import { ReplayDeskLogo } from '../../../components/common/ReplayDeskLogo';
import { LiveSparkline } from '../../../components/common/LiveSparkline';

interface Props {
  instruments: InstrumentSpec[];
  tickers?: Record<string, MarketTickerSnapshot>;
  activeSymbol: string;
  onSelectInstrument: (symbol: string, mode?: 'live' | 'replay') => void;
  onOpenDataTab: () => void;
}

interface CustomList {
  id: string;
  name: string;
  symbols: string[];
}

const STORAGE_KEY = 'replaydesk_watchlists_v1';

function loadLists(allSymbols: string[]): CustomList[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [{ id: 'default', name: 'All Markets', symbols: allSymbols }];
}

function badgeStyle(symbol: string): { gradient: string; label: string } {
  if (symbol === 'NAS100') return { gradient: 'from-sky-400 to-blue-600 text-slate-950', label: 'NDX' };
  if (symbol === 'XAU/USD') return { gradient: 'from-amber-400 to-yellow-600 text-slate-950', label: 'AU' };
  if (symbol === 'XAG/USD') return { gradient: 'from-slate-300 to-slate-500 text-slate-950', label: 'AG' };
  if (symbol === 'USOIL') return { gradient: 'from-orange-500 to-red-600 text-white', label: 'OIL' };
  if (symbol === 'USD/INR') return { gradient: 'from-teal-400 to-emerald-600 text-slate-950', label: 'INR' };
  if (symbol.startsWith('EUR')) return { gradient: 'from-blue-500 to-indigo-600 text-white', label: 'EUR' };
  if (symbol.startsWith('GBP')) return { gradient: 'from-violet-500 to-purple-600 text-white', label: 'GBP' };
  if (symbol.includes('JPY')) return { gradient: 'from-rose-500 to-pink-600 text-white', label: 'JPY' };
  return { gradient: 'from-cyan-500 to-blue-600 text-white', label: symbol.slice(0, 3) };
}

function fmtPx(val: number | undefined | null, precision: number): string {
  if (val === undefined || val === null || !Number.isFinite(val)) return '--';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
}

export const WatchlistView: React.FC<Props> = ({
  instruments,
  tickers = {},
  activeSymbol,
  onSelectInstrument,
  onOpenDataTab,
}) => {
  const allSymbols = useMemo(() => instruments.map((i) => i.symbol), [instruments]);
  const [lists, setLists] = useState<CustomList[]>(() => loadLists(allSymbols));
  const [activeListId, setActiveListId] = useState<string>('default');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'ALL' | 'FAV' | 'indices' | 'forex' | 'metals' | 'commodities'>('ALL');
  const [favorites, setFavorites] = useState<string[]>(['NAS100', 'XAU/USD', 'EUR/USD', 'USOIL', 'GBP/USD']);

  // Track short-lived tick flash ("up" | "down") whenever a symbol's live price changes
  const prevPricesRef = useRef<Record<string, number>>({});
  const [flashes, setFlashes] = useState<Record<string, 'up' | 'down'>>({});

  useEffect(() => {
    const updates: Record<string, 'up' | 'down'> = {};
    for (const [sym, tk] of Object.entries(tickers)) {
      const prev = prevPricesRef.current[sym];
      if (prev !== undefined && tk.price !== prev) {
        updates[sym] = tk.price > prev ? 'up' : 'down';
      }
      prevPricesRef.current[sym] = tk.price;
    }
    if (Object.keys(updates).length === 0) return;
    setFlashes((f) => ({ ...f, ...updates }));
    const timer = window.setTimeout(() => {
      setFlashes((cur) => {
        const copy = { ...cur };
        for (const k of Object.keys(updates)) delete copy[k];
        return copy;
      });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [tickers]);

  useEffect(() => {
    if (allSymbols.length === 0) return;
    setLists((prev) =>
      prev.map((l) => (l.id === 'default' && l.symbols.length === 0 ? { ...l, symbols: allSymbols } : l))
    );
  }, [allSymbols]);

  const persistLists = (next: CustomList[]) => {
    setLists(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const activeList = lists.find((l) => l.id === activeListId) || lists[0];

  const visibleInstruments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return instruments.filter((inst) => {
      if (activeList && activeList.id !== 'default' && !activeList.symbols.includes(inst.symbol)) return false;
      if (category === 'FAV' && !favorites.includes(inst.symbol)) return false;
      const instCat = inst.asset_category.toLowerCase();
      if (
        category !== 'ALL' &&
        category !== 'FAV' &&
        instCat !== category &&
        !(category === 'commodities' && instCat === 'energy')
      ) {
        return false;
      }
      if (q && !inst.symbol.toLowerCase().includes(q) && !inst.display_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [instruments, activeList, category, favorites, search]);

  const marketStats = useMemo(() => {
    const list = Object.values(tickers);
    if (list.length === 0) return { gainers: 0, losers: 0, topGainer: null as MarketTickerSnapshot | null, topMover: null as MarketTickerSnapshot | null };
    const gainers = list.filter((t) => t.change_pct >= 0).length;
    const losers = list.length - gainers;
    const sortedByGain = [...list].sort((a, b) => b.change_pct - a.change_pct);
    const sortedByAbs = [...list].sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct));
    return {
      gainers,
      losers,
      topGainer: sortedByGain[0] ?? null,
      topMover: sortedByAbs[0] ?? null,
    };
  }, [tickers]);

  const handleAddList = () => {
    const name = window.prompt('New watchlist name:', 'Majors & Metals');
    if (!name || !name.trim()) return;
    const id = `wl-${Date.now()}`;
    const next = [...lists, { id, name: name.trim(), symbols: favorites.length ? favorites : allSymbols.slice(0, 4) }];
    persistLists(next);
    setActiveListId(id);
  };

  const toggleFav = (sym: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => (prev.includes(sym) ? prev.filter((s) => s !== sym) : [...prev, sym]));
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#080c14] text-[#e2e8f0] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Terminal Header */}
        <div className="relative overflow-hidden rounded-2xl border border-[#1c2638] bg-gradient-to-br from-[#0f1726] via-[#0c121e] to-[#0a0f18] p-5 shadow-xl">
          <div className="pointer-events-none absolute -top-20 -right-20 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3.5">
              <div className="p-2.5 rounded-2xl bg-[#151f32] border border-white/10 shadow-inner">
                <ReplayDeskLogo size={26} />
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">Live Market Watchlist</h1>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                    Real-Time Stream
                  </span>
                </div>
                <p className="text-xs text-[#8b9bb4] mt-0.5">
                  Live streaming spot quotes, 24h range gauges, and 1-click Live Chart or Bar Replay entry
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="relative w-full sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748b]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter symbol or market…"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#090d15] border border-[#222d42] text-white placeholder-[#64748b] rounded-xl outline-none focus:border-cyan-400/70 transition"
                />
              </div>
              <button
                onClick={onOpenDataTab}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#151e30] hover:bg-[#1d2942] border border-[#26334d] text-xs font-semibold text-[#cbd5e1] hover:text-white transition"
              >
                <Database size={13} className="text-cyan-400" />
                <span>Data Pipeline</span>
              </button>
            </div>
          </div>

          {/* Live Market Pulse KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-[#1b2436]">
            <div className="rounded-xl bg-[#0a0f18]/80 border border-[#1a2234] px-3.5 py-2.5">
              <div className="text-[10.5px] text-[#7c8da6] uppercase tracking-wider font-semibold">Active Feeds</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-base font-bold font-mono text-white">{instruments.length || 10}</span>
                <span className="text-[11px] text-emerald-400 font-medium">100% Online</span>
              </div>
            </div>

            <div className="rounded-xl bg-[#0a0f18]/80 border border-[#1a2234] px-3.5 py-2.5">
              <div className="text-[10.5px] text-[#7c8da6] uppercase tracking-wider font-semibold">Market Breadth</div>
              <div className="mt-1 flex items-center gap-2 text-xs font-mono font-bold">
                <span className="text-emerald-400">{marketStats.gainers} Up</span>
                <span className="text-[#475569]">/</span>
                <span className="text-rose-400">{marketStats.losers} Down</span>
              </div>
            </div>

            <div className="rounded-xl bg-[#0a0f18]/80 border border-[#1a2234] px-3.5 py-2.5">
              <div className="text-[10.5px] text-[#7c8da6] uppercase tracking-wider font-semibold">Top Leader</div>
              <div className="mt-1 flex items-center gap-1.5 font-mono text-xs">
                {marketStats.topGainer ? (
                  <>
                    <span className="font-bold text-white">{marketStats.topGainer.symbol}</span>
                    <span className={marketStats.topGainer.change_pct >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                      {marketStats.topGainer.change_pct >= 0 ? '+' : ''}
                      {marketStats.topGainer.change_pct.toFixed(2)}%
                    </span>
                  </>
                ) : (
                  <span className="text-[#64748b]">Streaming…</span>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#0a0f18]/80 border border-[#1a2234] px-3.5 py-2.5">
              <div className="text-[10.5px] text-[#7c8da6] uppercase tracking-wider font-semibold">Most Active</div>
              <div className="mt-1 flex items-center gap-1.5 font-mono text-xs">
                {marketStats.topMover ? (
                  <>
                    <span className="font-bold text-white">{marketStats.topMover.symbol}</span>
                    <span className="text-cyan-300">
                      {fmtPx(marketStats.topMover.price, marketStats.topMover.price_precision)}
                    </span>
                  </>
                ) : (
                  <span className="text-[#64748b]">Streaming…</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Watchlist Lists & Asset Category Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                ['ALL', 'All Markets'],
                ['FAV', `Favorites (${favorites.length})`],
                ['indices', 'Indices'],
                ['metals', 'Metals'],
                ['forex', 'Forex'],
                ['commodities', 'Energy & Oil'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setCategory(id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                  category === id
                    ? 'bg-[#2962ff] text-white shadow-[0_4px_14px_rgba(41,98,255,0.35)]'
                    : 'bg-[#101622] border border-[#1d2739] text-[#94a3b8] hover:text-white hover:border-[#2c3b57]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {lists.map((l) => (
              <button
                key={l.id}
                onClick={() => setActiveListId(l.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                  activeList?.id === l.id
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/40'
                    : 'bg-[#101622] border border-[#1d2739] text-[#8b9bb4] hover:text-white'
                }`}
              >
                {l.name}
              </button>
            ))}
            <button
              onClick={handleAddList}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#101622] border border-dashed border-[#2b3954] text-[#94a3b8] hover:text-cyan-300 hover:border-cyan-400/50 whitespace-nowrap transition"
            >
              <Plus size={13} /> New List
            </button>
          </div>
        </div>

        {/* Live Moving Institutional Watchlist Table */}
        <div className="rounded-2xl border border-[#1c2638] bg-[#0d131f]/95 shadow-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead>
                <tr className="border-b border-[#1b2436] bg-[#0a0f18] text-[10.5px] uppercase tracking-wider text-[#73849e] font-semibold">
                  <th className="py-3 pl-4 pr-2">Instrument</th>
                  <th className="py-3 px-3">Live Price</th>
                  <th className="py-3 px-3">24h Change</th>
                  <th className="py-3 px-3 hidden md:table-cell">Bid / Ask</th>
                  <th className="py-3 px-3 hidden lg:table-cell">24h Range</th>
                  <th className="py-3 px-3 hidden sm:table-cell">Live Trend</th>
                  <th className="py-3 pl-2 pr-4 text-right">Trade / Replay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#161f30]">
                {visibleInstruments.map((inst) => {
                  const b = badgeStyle(inst.symbol);
                  const tk = tickers[inst.symbol];
                  const prec = tk?.price_precision ?? inst.price_precision;
                  const isSelected = inst.symbol === activeSymbol;
                  const isFav = favorites.includes(inst.symbol);
                  const up = (tk?.change_pct ?? 0) >= 0;
                  const flash = flashes[inst.symbol];

                  const lo = tk?.low_24h ?? 0;
                  const hi = tk?.high_24h ?? 0;
                  const rangePct =
                    tk && hi > lo
                      ? Math.max(4, Math.min(96, ((tk.price - lo) / (hi - lo)) * 100))
                      : 50;

                  return (
                    <tr
                      key={inst.symbol}
                      onClick={() => onSelectInstrument(inst.symbol, 'live')}
                      className={`group cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#152038]/90 hover:bg-[#192642]'
                          : 'hover:bg-[#131b2c]/80'
                      }`}
                    >
                      {/* Symbol + Name */}
                      <td className="py-3.5 pl-4 pr-2">
                        <div className="flex items-center gap-3">
                          <button
                            onClick={(e) => toggleFav(inst.symbol, e)}
                            className={`p-1 rounded-lg hover:bg-white/10 transition ${
                              isFav ? 'text-amber-400' : 'text-[#475569] hover:text-[#94a3b8]'
                            }`}
                            title="Toggle Favorite"
                          >
                            <Star size={14} fill={isFav ? 'currentColor' : 'none'} />
                          </button>

                          <div
                            className={`w-9 h-9 rounded-xl bg-gradient-to-br ${b.gradient} flex items-center justify-center font-black text-[11px] shadow-md shrink-0`}
                          >
                            {b.label}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-white tracking-tight">
                                {inst.symbol}
                              </span>
                              <span className="text-[9.5px] uppercase px-1.5 py-0.5 rounded-md bg-[#182235] border border-[#25334d] text-[#8b9bb4] font-semibold">
                                {inst.asset_category}
                              </span>
                              {isSelected && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#2962ff]/25 text-[#7aa2ff] border border-[#2962ff]/40 font-semibold">
                                  Active
                                </span>
                              )}
                            </div>
                            <div className="text-[11.5px] text-[#7c8da6] truncate max-w-[210px]">
                              {inst.display_name}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Live Flashing Price */}
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-1 rounded-lg font-mono text-sm font-bold tabular-nums transition-colors duration-300 ${
                            flash === 'up'
                              ? 'bg-emerald-500/25 text-emerald-300'
                              : flash === 'down'
                              ? 'bg-rose-500/25 text-rose-300'
                              : 'text-white'
                          }`}
                        >
                          {tk ? fmtPx(tk.price, prec) : '--'}
                        </span>
                      </td>

                      {/* 24h Change */}
                      <td className="py-3.5 px-3">
                        {tk ? (
                          <div className="inline-flex flex-col">
                            <span
                              className={`inline-flex items-center gap-0.5 text-xs font-mono font-bold tabular-nums ${
                                up ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                              {up ? '+' : ''}
                              {tk.change_pct.toFixed(2)}%
                            </span>
                            <span className="text-[10.5px] font-mono text-[#7c8da6] tabular-nums">
                              {tk.change >= 0 ? '+' : ''}
                              {fmtPx(tk.change, prec)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs font-mono text-[#64748b]">--</span>
                        )}
                      </td>

                      {/* Live Bid / Ask */}
                      <td className="py-3.5 px-3 hidden md:table-cell">
                        {tk ? (
                          <div className="text-[11.5px] font-mono tabular-nums space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="text-[#64748b] text-[10px]">B</span>
                              <span className="text-rose-300">{fmtPx(tk.bid, prec)}</span>
                              <span className="text-[#64748b] text-[10px] ml-1">A</span>
                              <span className="text-emerald-300">{fmtPx(tk.ask, prec)}</span>
                            </div>
                            <div className="text-[10px] text-[#64748b]">
                              Spread {fmtPx(tk.spread, prec)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-[#64748b]">--</span>
                        )}
                      </td>

                      {/* 24h Low -> High Gauge */}
                      <td className="py-3.5 px-3 hidden lg:table-cell">
                        {tk ? (
                          <div className="w-36 space-y-1">
                            <div className="flex justify-between text-[10px] font-mono text-[#7c8da6] tabular-nums">
                              <span>{fmtPx(tk.low_24h, prec)}</span>
                              <span>{fmtPx(tk.high_24h, prec)}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[#192338] overflow-hidden relative">
                              <div
                                className={`h-full rounded-full ${
                                  up ? 'bg-gradient-to-r from-cyan-500 to-emerald-400' : 'bg-gradient-to-r from-amber-500 to-rose-500'
                                }`}
                                style={{ width: `${rangePct}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-[#64748b]">--</span>
                        )}
                      </td>

                      {/* Live Sparkline */}
                      <td className="py-3.5 px-3 hidden sm:table-cell">
                        <LiveSparkline points={tk?.sparkline || []} positive={up} width={104} height={30} />
                      </td>

                      {/* Action Buttons */}
                      <td className="py-3.5 pl-2 pr-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectInstrument(inst.symbol, 'live');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-400/30 text-[11px] font-semibold transition"
                            title="Open Live Moving Chart"
                          >
                            <Radio size={11} />
                            <span>Live</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectInstrument(inst.symbol, 'replay');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#182236] hover:bg-[#2962ff] text-[#cbd5e1] hover:text-white border border-[#263552] text-[11px] font-semibold transition"
                            title="Open Historical Bar Replay"
                          >
                            <Play size={11} />
                            <span>Replay</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {visibleInstruments.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-xs text-[#7c8da6]">
                      No instruments match your current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom Historical Importer Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#1c2638] bg-[#0e1522] px-5 py-3.5 text-xs">
          <div className="flex items-center gap-2.5 text-[#94a3b8]">
            <Activity size={15} className="text-cyan-400 shrink-0" />
            <span>
              All 10 markets stream live in memory while keeping your 3-year historical Parquet datasets untouched for zero-lookahead Bar Replay.
            </span>
          </div>
          <button
            onClick={onOpenDataTab}
            className="px-3.5 py-1.5 rounded-xl bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold shrink-0 transition"
          >
            Manage Historical Data
          </button>
        </div>
      </div>
    </div>
  );
};
