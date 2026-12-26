import React, { useMemo, useState } from 'react';
import { ExternalLink, Newspaper, RefreshCw, Search, X } from 'lucide-react';
import { LiveNewsItem } from '../../../types/simulator';

export type NewsCategory = 'All' | 'Today' | 'Metals' | 'Forex' | 'Energy' | 'Markets';

interface Props {
  news: LiveNewsItem[];
  loading?: boolean;
  category?: NewsCategory;
  query?: string;
  onCategoryChange?: (c: NewsCategory) => void;
  onQueryChange?: (q: string) => void;
  onRefresh: () => Promise<void>;
  onOpenInstrument?: (symbol: string) => void;
}

const CATEGORIES: NewsCategory[] = ['All', 'Today', 'Metals', 'Forex', 'Energy', 'Markets'];

export const NewsView: React.FC<Props> = ({
  news,
  loading = false,
  category: controlledCategory,
  query: controlledQuery,
  onCategoryChange,
  onQueryChange,
  onRefresh,
  onOpenInstrument,
}) => {
  const [localCategory, setLocalCategory] = useState<NewsCategory>('All');
  const [localQuery, setLocalQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const category = controlledCategory ?? localCategory;
  const query = controlledQuery ?? localQuery;
  const setCategory = onCategoryChange ?? setLocalCategory;
  const setQuery = onQueryChange ?? setLocalQuery;

  const todayCount = useMemo(() => news.filter((n) => n.is_today).length, [news]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return news.filter((item) => {
      if (category === 'Today' && !item.is_today) return false;
      if (
        category !== 'All' &&
        category !== 'Today' &&
        item.category.toLowerCase() !== category.toLowerCase()
      ) {
        return false;
      }
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !item.summary.toLowerCase().includes(q) &&
        !(item.symbol || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [news, category, query]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="flex-1 overflow-y-auto bg-[#080c14] text-[#e2e8f0] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="relative overflow-hidden rounded-2xl border border-[#1c2638] bg-gradient-to-r from-[#0e1627] via-[#0c1220] to-[#10192d] p-5 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                <Newspaper size={20} />
              </div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">Market News</h1>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                    {todayCount > 0 ? `${todayCount} Published Today` : 'Latest Headlines'}
                  </span>
                  {(category !== 'All' || query.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('All');
                        setQuery('');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#1a253b] text-cyan-300 border border-cyan-400/30 hover:bg-[#22314f]"
                    >
                      <span>
                        {category !== 'All' ? category : 'Filtered'}
                        {query.trim() ? `: ${query.trim()}` : ''}
                      </span>
                      <X size={10} />
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#8b9bb4] mt-0.5">{todayLabel} · Forex, Gold, Silver, Crude Oil &amp; Macro</p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative w-full sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748b]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Gold, Fed, EUR/USD…"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#080c14] border border-[#233047] text-white placeholder-[#64748b] rounded-xl outline-none focus:border-cyan-400/70 transition"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing || loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2962ff] hover:bg-[#1e53e5] disabled:opacity-50 text-white text-xs font-semibold transition"
              >
                <RefreshCw size={13} className={refreshing || loading ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto mt-4 pt-3 border-t border-[#1b2436]">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                  category === c
                    ? 'bg-[#2962ff] text-white'
                    : 'bg-[#101622] border border-[#1d2739] text-[#94a3b8] hover:text-white'
                }`}
              >
                {c === 'Today' ? `Today (${todayCount})` : c}
              </button>
            ))}
          </div>
        </div>

        {/* Headlines Grid (numbered so "give me the 7th news" matches directly!) */}
        {filtered.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filtered.map((item, idx) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#1c2638] hover:border-cyan-400/45 bg-[#0e1421] p-4 shadow-lg flex flex-col justify-between gap-3 transition"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-[#18233a] text-[#94a3b8] font-mono font-bold text-[9.5px]">
                        #{idx + 1}
                      </span>
                      <span className="font-bold uppercase tracking-wider text-cyan-300">{item.source}</span>
                      {item.is_today && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 font-bold uppercase text-[9.5px]">
                          Today
                        </span>
                      )}
                    </div>
                    {item.symbol && onOpenInstrument && (
                      <button
                        type="button"
                        onClick={() => onOpenInstrument(item.symbol!)}
                        className="px-2 py-0.5 rounded-md bg-[#162136] hover:bg-[#2962ff] text-[#cbd5e1] hover:text-white font-mono transition"
                      >
                        {item.symbol}
                      </button>
                    )}
                  </div>

                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-sm font-bold text-white hover:text-cyan-300 leading-snug transition"
                  >
                    {item.title}
                  </a>

                  {item.summary && (
                    <p className="text-xs text-[#8b9bb4] leading-relaxed line-clamp-3">{item.summary}</p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#182235] text-[10.5px] text-[#64748b]">
                  <span className="truncate font-mono">{item.published_at || item.category}</span>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-semibold shrink-0"
                  >
                    <span>Read</span>
                    <ExternalLink size={11} />
                  </a>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[#1e2a40] bg-[#0e1421] py-14 text-center text-xs text-[#7c8da6]">
            {category === 'Today'
              ? 'No headlines stamped with today’s UTC date were returned by the feeds yet. Switch to "All" or click Refresh.'
              : query.trim()
              ? `No headlines match "${query.trim()}" right now. Clear the filter or click Refresh.`
              : `No ${category} headlines available right now. Check your backend connection and click Refresh.`}
          </div>
        )}
      </div>
    </div>
  );
};
