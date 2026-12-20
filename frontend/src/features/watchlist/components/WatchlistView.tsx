import React, { useMemo, useState } from 'react';
import { Plus, Search, Star, TrendingUp } from 'lucide-react';
import { InstrumentSpec } from '../../../types/simulator';
import { ReplayDeskLogo } from '../../../components/common/ReplayDeskLogo';

interface Props {
  instruments: InstrumentSpec[];
  activeSymbol: string;
  onSelectInstrument: (symbol: string) => void;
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
  return [{ id: 'default', name: 'Watchlist', symbols: allSymbols }];
}

function badgeStyle(symbol: string): { bg: string; fg: string; label: string } {
  if (symbol === 'XAU/USD') return { bg: '#d9a426', fg: '#ffffff', label: 'AU' };
  if (symbol === 'XAG/USD') return { bg: '#94a3b8', fg: '#ffffff', label: 'AG' };
  if (symbol === 'USOIL') return { bg: '#1e293b', fg: '#ffffff', label: 'OIL' };
  if (symbol === 'USD/INR') return { bg: '#0f766e', fg: '#ffffff', label: 'INR' };
  return { bg: '#2563eb', fg: '#ffffff', label: symbol.slice(0, 3) };
}

export const WatchlistView: React.FC<Props> = ({
  instruments,
  activeSymbol,
  onSelectInstrument,
  onOpenDataTab,
}) => {
  const allSymbols = useMemo(() => instruments.map((i) => i.symbol), [instruments]);
  const [lists, setLists] = useState<CustomList[]>(() => loadLists(allSymbols));

  React.useEffect(() => {
    if (allSymbols.length === 0) return;
    setLists((prev) =>
      prev.map((l) => (l.id === 'default' && l.symbols.length === 0 ? { ...l, symbols: allSymbols } : l))
    );
  }, [allSymbols]);
  const [activeListId, setActiveListId] = useState<string>('default');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'ALL' | 'forex' | 'metals' | 'commodities'>('ALL');
  const [favorites, setFavorites] = useState<string[]>(['XAU/USD', 'EUR/USD', 'USOIL']);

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
      const instCat = inst.asset_category.toLowerCase();
      if (category !== 'ALL' && instCat !== category && !(category === 'commodities' && instCat === 'energy')) return false;
      if (q && !inst.symbol.toLowerCase().includes(q) && !inst.display_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [instruments, activeList, category, search]);

  const handleAddList = () => {
    const name = window.prompt('New watchlist name:', 'Metals & Oil');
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
    <div className="flex-1 overflow-y-auto bg-[#f7f8fa] text-[#131722] p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Clean Header — Clean Header */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <ReplayDeskLogo size={26} />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[#131722]">Watchlist</h1>
              <p className="text-xs text-[#64748b]">Historical replay markets (10 configured instruments)</p>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search symbol or market..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-gray-200 rounded-xl outline-none focus:border-[#2962ff]"
            />
          </div>
        </div>

        {/* List Switcher + Add List */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {lists.map((l) => (
            <button
              key={l.id}
              onClick={() => setActiveListId(l.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                activeList?.id === l.id
                  ? 'bg-[#131722] text-white'
                  : 'bg-white border border-gray-200 text-[#334155] hover:bg-gray-100'
              }`}
            >
              {l.name}
            </button>
          ))}
          <button
            onClick={handleAddList}
            className="flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-white border border-gray-200 text-[#2962ff] hover:bg-blue-50 whitespace-nowrap"
          >
            <Plus size={14} /> Add list
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              ['ALL', 'All Markets'],
              ['metals', 'Metals'],
              ['forex', 'Forex'],
              ['commodities', 'Commodities'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setCategory(id)}
              className={`px-3 py-1 rounded-lg text-xs font-medium ${
                category === id ? 'bg-[#e2e8f0] text-[#0f172a] font-semibold' : 'text-[#64748b] hover:bg-gray-200/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Clean Instrument List Card */}
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm divide-y divide-gray-100">
          {visibleInstruments.map((inst) => {
            const b = badgeStyle(inst.symbol);
            const av = inst.availability;
            const isSelected = inst.symbol === activeSymbol;
            const isFav = favorites.includes(inst.symbol);
            const isUsdInr = inst.symbol === 'USD/INR';

            return (
              <div
                key={inst.symbol}
                onClick={() => onSelectInstrument(inst.symbol)}
                className={`flex items-center justify-between gap-3 px-4 py-3 cursor-pointer transition hover:bg-[#f8fafc] ${
                  isSelected ? 'bg-blue-50/60' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    onClick={(e) => toggleFav(inst.symbol, e)}
                    className={`p-1 rounded hover:bg-gray-100 ${isFav ? 'text-[#f59e0b]' : 'text-gray-300'}`}
                    title="Toggle Favorite"
                  >
                    <Star size={14} fill={isFav ? '#f59e0b' : 'none'} />
                  </button>
                  <span
                    style={{ background: b.bg, color: b.fg }}
                    className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center font-extrabold text-[11px]"
                  >
                    {b.label}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#131722]">{inst.symbol.replace('/', '')}</span>
                      <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-gray-100 text-[#64748b] font-semibold">
                        {inst.asset_category}
                      </span>
                    </div>
                    <div className="text-xs text-[#64748b] truncate">{inst.display_name}</div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="flex items-center justify-end gap-1.5">
                    {av?.available ? (
                      <span className="text-[11px] font-mono font-semibold text-[#089981]">
                        {av.bar_count.toLocaleString()} bars
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-[#d97706]">
                        {isUsdInr ? 'Needs Verified Provider' : 'Download 1m Data'}
                      </span>
                    )}
                    <TrendingUp size={13} className="text-[#2962ff]" />
                  </div>
                  <div className="text-[11px] text-[#64748b] font-mono">
                    {av?.detected_resolution_sec ? `${av.detected_resolution_sec}s base` : `Prec ${inst.price_precision} · Sprd ${inst.spread_assumption}`}
                  </div>
                </div>
              </div>
            );
          })}

          {visibleInstruments.length === 0 && (
            <div className="py-10 text-center text-xs text-[#64748b]">
              No instruments match your filter.
            </div>
          )}
        </div>

        <div className="flex items-center justify-between bg-white border border-gray-200 rounded-2xl px-4 py-3 text-xs">
          <span className="text-[#475569]">Need 3-year 1-minute historical data or CSV/Parquet import?</span>
          <button
            onClick={onOpenDataTab}
            className="px-3 py-1.5 rounded-lg bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold"
          >
            Manage Historical Data
          </button>
        </div>
      </div>
    </div>
  );
};
