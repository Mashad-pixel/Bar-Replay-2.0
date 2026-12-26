import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bell,
  Check,
  CreditCard,
  KeyRound,
  LineChart,
  Maximize2,
  Palette,
  Plug,
  Search,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Upload,
  User,
} from 'lucide-react';
import { api } from '../../services/api/client';
import type { InstrumentSpec, MarketTickerSnapshot } from '../../types/simulator';

export type HaloSubView = 'search' | 'auth' | 'settings';
type SettingsTab = 'profile' | 'notifications' | 'security' | 'appearance' | 'billing' | 'integrations' | 'danger';
type CategoryFilter = 'ALL' | 'Forex' | 'Indices' | 'Metals' | 'Commodities';

interface Props {
  initialView?: HaloSubView;
  requestedSubView?: { view: HaloSubView; authMode?: 'signup' | 'signin'; nonce: number } | null;
  instruments?: InstrumentSpec[];
  liveTickers?: Record<string, MarketTickerSnapshot>;
  onOpenChart?: (symbol?: string) => void;
  onOpenDeskSettings?: () => void;
  onAuthChanged?: () => void;
  onSubmitCommand?: (query: string) => void;
}

interface StreamDef {
  side: number;
  u: number;
  dots: number;
  phase: number;
  speedMul: number;
  colorRoll: number;
  dotBaseSize: number;
  zDepth: number;
}

const THINKING_CONFIG = {
  speed: 1.2,
  orangeRatio: 0.58,
  pulseAmp: 0.9,
  waistTightness: 0.88,
};

const FALLBACK_CATALOG: Array<{
  symbol: string;
  display_name: string;
  asset_category: Exclude<CategoryFilter, 'ALL'>;
  price_precision: number;
}> = [
  { symbol: 'XAU/USD', display_name: 'Gold Spot / US Dollar', asset_category: 'Metals', price_precision: 2 },
  { symbol: 'XAG/USD', display_name: 'Silver Spot / US Dollar', asset_category: 'Metals', price_precision: 3 },
  { symbol: 'NAS100', display_name: 'Nasdaq 100 Index', asset_category: 'Indices', price_precision: 2 },
  { symbol: 'USOIL', display_name: 'WTI Crude Oil', asset_category: 'Commodities', price_precision: 2 },
  { symbol: 'EUR/USD', display_name: 'Euro / US Dollar', asset_category: 'Forex', price_precision: 5 },
  { symbol: 'GBP/USD', display_name: 'British Pound / US Dollar', asset_category: 'Forex', price_precision: 5 },
  { symbol: 'USD/JPY', display_name: 'US Dollar / Japanese Yen', asset_category: 'Forex', price_precision: 3 },
  { symbol: 'USD/CHF', display_name: 'US Dollar / Swiss Franc', asset_category: 'Forex', price_precision: 5 },
  { symbol: 'AUD/USD', display_name: 'Australian Dollar / US Dollar', asset_category: 'Forex', price_precision: 5 },
  { symbol: 'NZD/USD', display_name: 'New Zealand Dollar / US Dollar', asset_category: 'Forex', price_precision: 5 },
  { symbol: 'USD/INR', display_name: 'US Dollar / Indian Rupee', asset_category: 'Forex', price_precision: 3 },
];

const CATEGORIES: CategoryFilter[] = ['ALL', 'Forex', 'Indices', 'Metals', 'Commodities'];

function createStreams(): StreamDef[] {
  const streams: StreamDef[] = [];
  const count = 96;
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const idx = Math.floor(i / 2);
    const totalHalf = count / 2;
    const u = (idx / (totalHalf - 1)) * 2 - 1;
    const seed = Math.sin(i * 12.9898) * 43758.5453;
    const rand = seed - Math.floor(seed);
    const seed2 = Math.sin(i * 78.233 + 1.7) * 43758.5453;
    const rand2 = seed2 - Math.floor(seed2);
    streams.push({
      side,
      u,
      dots: 34 + Math.floor(rand * 16),
      phase: rand * Math.PI * 2,
      speedMul: 0.72 + rand2 * 0.68,
      colorRoll: rand2,
      dotBaseSize: 1.4 + rand * 1.2,
      zDepth: 0.52 + rand2 * 0.48,
    });
  }
  return streams;
}

function normalizeCategory(raw: string): Exclude<CategoryFilter, 'ALL'> {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('index') || lower.includes('indices')) return 'Indices';
  if (lower.includes('metal')) return 'Metals';
  if (lower.includes('commod') || lower.includes('energy') || lower.includes('oil')) return 'Commodities';
  return 'Forex';
}

const GoogleGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const HaloSuiteView: React.FC<Props> = ({
  initialView = 'search',
  requestedSubView = null,
  instruments = [],
  liveTickers = {},
  onOpenChart,
  onOpenDeskSettings,
  onAuthChanged,
  onSubmitCommand,
}) => {
  const [subView, setSubView] = useState<HaloSubView>(initialView);
  const [authMode, setAuthMode] = useState<'signup' | 'signin'>('signup');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile');

  // Search / Thinking Hero state
  const [promptInput, setPromptInput] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [liveFeedback, setLiveFeedback] = useState('');
  const [focusHidden, setFocusHidden] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  // Google-only auth state
  const [googleConnected, setGoogleConnected] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  // Settings profile state
  const [firstName, setFirstName] = useState('Alex');
  const [lastName, setLastName] = useState('Morgan');
  const [email, setEmail] = useState('trader@tradingview2.app');
  const [username, setUsername] = useState('trader');
  const [timezone, setTimezone] = useState('New York (UTC-05:00)');
  const [bio, setBio] = useState(
    'Trading forex, indices, and metals on TradingView 2.0 with voice-assisted execution and bar replay.'
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const dangerRef = useRef<HTMLDivElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Canvas refs (moving dots always active in Thinking / Creating mode)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const streamsRef = useRef<StreamDef[]>(createStreams());
  const timeRef = useRef(0);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  useEffect(() => {
    if (!requestedSubView) return;
    setSubView(requestedSubView.view);
    if (requestedSubView.authMode) setAuthMode(requestedSubView.authMode);
  }, [requestedSubView]);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Close search dropdown on outside click
  useEffect(() => {
    const onPointerDown = (ev: MouseEvent) => {
      if (!searchBoxRef.current) return;
      if (!searchBoxRef.current.contains(ev.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Build searchable catalog of all Forex, Indices, Metals, Commodities
  const catalog = useMemo(() => {
    if (instruments.length > 0) {
      return instruments.map((inst) => ({
        symbol: inst.symbol,
        display_name: inst.display_name || inst.symbol,
        asset_category: normalizeCategory(inst.asset_category),
        price_precision: inst.price_precision ?? 2,
      }));
    }
    return FALLBACK_CATALOG;
  }, [instruments]);

  const filteredMarkets = useMemo(() => {
    const q = promptInput.trim().toLowerCase();
    const compact = q.replace(/[^a-z0-9]/g, '');
    return catalog.filter((item) => {
      if (categoryFilter !== 'ALL' && item.asset_category !== categoryFilter) return false;
      if (!q) return true;
      const symCompact = item.symbol.toLowerCase().replace(/[^a-z0-9]/g, '');
      return (
        item.symbol.toLowerCase().includes(q) ||
        symCompact.includes(compact) ||
        item.display_name.toLowerCase().includes(q) ||
        item.asset_category.toLowerCase().includes(q) ||
        (q === 'gold' && item.symbol === 'XAU/USD') ||
        (q === 'silver' && item.symbol === 'XAG/USD') ||
        (q === 'oil' && item.symbol === 'USOIL') ||
        (q === 'nasdaq' && item.symbol === 'NAS100')
      );
    });
  }, [catalog, categoryFilter, promptInput]);

  // Continuous hyperbolic moving-dots particle animation (Thinking / Creation mode)
  useEffect(() => {
    if (subView !== 'search') return;
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;

    const resize = () => {
      const rect = root.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = root.clientWidth || window.innerWidth;
      const h = root.clientHeight || window.innerHeight;
      const cfg = THINKING_CONFIG;
      const speedFactor = cfg.speed * (reducedMotionRef.current ? 0.4 : 1);

      timeRef.current += 0.016 * speedFactor;
      const flowTime = timeRef.current;
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.5;
      const waistHalfW = Math.min(w * 0.16, 215) * cfg.waistTightness;
      const spreadX = w * 0.65;
      const spreadY = h * 0.58;
      const streams = streamsRef.current;

      for (let s = 0; s < streams.length; s++) {
        const st = streams[s];
        const isOrange = st.colorRoll < cfg.orangeRatio;
        const isWhite = !isOrange && st.colorRoll < cfg.orangeRatio + 0.32;

        for (let d = 0; d < st.dots; d++) {
          const t = (d / st.dots + (flowTime * 0.18 * st.speedMul + st.phase * 0.12)) % 1;
          const xOffset = st.u * (waistHalfW + Math.pow(t, 2.08) * spreadX);
          const yStart = h * 0.03;
          const yOuter = spreadY * (0.96 + 0.16 * Math.abs(st.u));
          const yOffset = st.side * (yStart + Math.pow(t, 1.12) * yOuter);

          const x = cx + xOffset;
          const y = cy + yOffset;
          if (x < -12 || x > w + 12 || y < -12 || y > h + 12) continue;

          const pulsePos = (flowTime * 0.58 * st.speedMul + st.phase) % 1;
          const distPulse = Math.abs(t - pulsePos);
          const pulseBoost = Math.max(0, 1 - distPulse * 5.2) * cfg.pulseAmp;

          const edgeFade = Math.sin(Math.min(1, t) * Math.PI);
          const alpha = Math.min(1, (0.22 + edgeFade * 0.62 + pulseBoost * 0.45) * st.zDepth);
          const radius = st.dotBaseSize * (0.64 + t * 0.74 + pulseBoost * 0.55);

          if (isOrange) {
            ctx.fillStyle =
              pulseBoost > 0.3
                ? `rgba(251, 146, 60, ${alpha.toFixed(3)})`
                : `rgba(234, 88, 12, ${alpha.toFixed(3)})`;
          } else if (isWhite) {
            ctx.fillStyle = `rgba(244, 244, 245, ${alpha.toFixed(3)})`;
          } else {
            ctx.fillStyle = `rgba(161, 161, 170, ${(alpha * 0.72).toFixed(3)})`;
          }

          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.removeEventListener('resize', resize);
      window.cancelAnimationFrame(rafId);
    };
  }, [subView]);

  const initials = `${(firstName.trim()[0] || 'A')}${(lastName.trim()[0] || 'M')}`.toUpperCase();

  const selectMarket = (symbol: string) => {
    setPromptInput('');
    setSearchOpen(false);
    setLiveFeedback(`Opening ${symbol} chart...`);
    showToast(`Opening ${symbol}`);
    onOpenChart?.(symbol);
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = promptInput.trim();
    if (!text) {
      setSearchOpen(true);
      inputRef.current?.focus();
      return;
    }

    // 1. Direct market match
    const normalized = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const exactMatch = catalog.find(
      (inst) =>
        inst.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '') === normalized ||
        inst.symbol.toUpperCase() === text.toUpperCase()
    );
    if (exactMatch) {
      selectMarket(exactMatch.symbol);
      return;
    }

    // 2. If it looks like a trading/Orb command, dispatch to the Orb engine
    const looksLikeCommand = /\b(buy|sell|long|short|stop\s*loss|take\s*profit|\bsl\b|\btp\b|open|switch|show|add|close|check|journal|watchlist|backtest|calendar|news|stats|orb)\b/i.test(
      text
    );
    if (looksLikeCommand && onSubmitCommand) {
      setSearchOpen(false);
      setLiveFeedback(`Thinking: "${text}"...`);
      onSubmitCommand(text);
      setPromptInput('');
      return;
    }

    // 3. Otherwise open the top filtered market match if available
    if (filteredMarkets.length > 0) {
      selectMarket(filteredMarkets[0].symbol);
      return;
    }

    setLiveFeedback(`No market matched "${text}". Try XAU/USD, EUR/USD, or NAS100.`);
  };

  const handleGoogleAuth = async () => {
    setAuthBusy(true);
    try {
      setGoogleConnected(true);
      onAuthChanged?.();
      showToast(
        authMode === 'signup'
          ? 'Signed up with Google — welcome to TradingView 2.0!'
          : 'Signed in with Google — welcome back to TradingView 2.0!'
      );
      setSubView('search');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setAvatarUrl(ev.target.result);
        showToast('Profile photo updated');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExportJson = () => {
    const payload = {
      platform: 'TradingView 2.0',
      firstName,
      lastName,
      email,
      username: `tradingview2.app/${username}`,
      timezone,
      bio,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tradingview-2-account-export.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Account data exported as JSON');
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-[#070708] text-zinc-100 overflow-hidden">
      {/* Unified TradingView 2.0 Top Navigation */}
      <header
        className={`relative z-30 w-full px-5 sm:px-8 py-4 flex items-center justify-between gap-4 transition-colors duration-200 ${
          subView !== 'search' ? 'bg-[#070708]/95 backdrop-blur-md border-b border-[#1f1f23]' : 'bg-transparent'
        }`}
      >
        <div className="flex items-center gap-5 sm:gap-7">
          <button
            type="button"
            onClick={() => setSubView('search')}
            className="text-[17px] font-semibold tracking-tight text-white hover:opacity-90 transition whitespace-nowrap"
          >
            TradingView 2.0
          </button>
          <nav className="flex items-center gap-1 sm:gap-1.5" aria-label="TradingView 2.0 navigation">
            <button
              type="button"
              onClick={() => setSubView('search')}
              className={`px-3 py-1.5 rounded-full text-[13px] font-medium transition ${
                focusHidden && subView === 'search' ? 'opacity-0 pointer-events-none' : ''
              } ${
                subView === 'search' ? 'bg-white/15 text-white' : 'text-zinc-300 hover:text-white'
              }`}
            >
              Search
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup');
                setSubView('auth');
              }}
              className={`px-3 py-1.5 rounded-full text-[13px] font-medium transition ${
                focusHidden && subView === 'search' ? 'opacity-0 pointer-events-none' : ''
              } ${
                subView === 'auth' ? 'bg-white/15 text-white' : 'text-zinc-300 hover:text-white'
              }`}
            >
              Sign up
            </button>
            {onOpenChart && (
              <button
                type="button"
                onClick={() => onOpenChart()}
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white transition ${
                  focusHidden && subView === 'search' ? 'opacity-0 pointer-events-none' : ''
                }`}
              >
                <LineChart size={14} />
                <span>Charts</span>
              </button>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              setAuthMode('signin');
              setSubView('auth');
            }}
            className={`hidden sm:inline-block text-[13px] font-medium text-zinc-300 hover:text-white px-2.5 py-1.5 transition ${
              focusHidden && subView === 'search' ? 'opacity-0 pointer-events-none' : ''
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('signup');
              setSubView('auth');
            }}
            className={`px-4 py-1.5 rounded-full bg-white text-zinc-950 text-[13px] font-semibold hover:bg-zinc-200 transition shadow-sm ${
              focusHidden && subView === 'search' ? 'opacity-0 pointer-events-none' : ''
            }`}
          >
            Get started
          </button>
          {subView === 'search' && (
            <button
              type="button"
              onClick={() => {
                setFocusHidden((v) => !v);
                showToast(!focusHidden ? 'Minimal focus mode on' : 'Navigation restored');
              }}
              title="Toggle focus mode"
              aria-label="Toggle focus mode"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-zinc-200 flex items-center justify-center transition backdrop-blur-md"
            >
              <Maximize2 size={14} />
            </button>
          )}
        </div>
      </header>

      {/* ===================================================================== */}
      {/* VIEW 1: THINKING / SEARCH HERO (ALWAYS-MOVING DOTS)                   */}
      {/* ===================================================================== */}
      {subView === 'search' && (
        <div
          ref={rootRef}
          className="relative flex-1 min-h-0 w-full bg-[#070708] overflow-hidden flex flex-col items-center justify-center select-none -mt-16 pt-16"
        >
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(ellipse 46% 38% at 50% 48%, rgba(7,7,8,0.8) 0%, rgba(7,7,8,0.34) 56%, rgba(7,7,8,0) 100%)',
            }}
          />

          <section className="relative z-10 flex flex-col items-center justify-center px-4 text-center w-full max-w-[600px]">
            <div className="mb-4 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] font-medium text-zinc-300 backdrop-blur-md">
              <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse" />
              <span>Thinking mode · Search any Forex, Index, Metal or ask Orb</span>
            </div>

            <h1 className="text-4xl sm:text-6xl md:text-[62px] font-medium tracking-[-0.03em] leading-[1.06] text-white">
              Search markets.
              <br />
              Command Orb.
            </h1>

            <p className="mt-4 text-[14px] sm:text-[15px] leading-relaxed text-zinc-300/90 max-w-md font-normal">
              Click the search bar to browse Forex, Indices, Metals &amp; Commodities, or type a command for Orb to execute.
            </p>

            <div ref={searchBoxRef} className="relative mt-7 w-full max-w-[500px]">
              <form onSubmit={handlePromptSubmit}>
                <div className="flex items-center gap-2.5 pl-4 pr-2 py-2 rounded-2xl bg-[#1f1f23]/90 border border-white/15 backdrop-blur-xl shadow-[0_12px_40px_rgba(0,0,0,0.7)] focus-within:border-orange-400/50 transition">
                  <Search size={16} className="text-zinc-400 shrink-0" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={promptInput}
                    onFocus={() => setSearchOpen(true)}
                    onClick={() => setSearchOpen(true)}
                    onChange={(e) => {
                      setPromptInput(e.target.value);
                      setSearchOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setSearchOpen(false);
                    }}
                    placeholder="Search XAU/USD, EUR/USD, NAS100 or ask Orb..."
                    autoComplete="off"
                    className="flex-1 bg-transparent text-[14px] text-white placeholder-zinc-400 focus:outline-none py-1.5"
                  />
                  <button
                    type="submit"
                    title="Search or run command"
                    aria-label="Search or run command"
                    className="w-9 h-9 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center shrink-0 transition shadow"
                  >
                    <ArrowUp size={16} />
                  </button>
                </div>
              </form>

              {/* Click-to-Search Markets Dropdown */}
              {searchOpen && (
                <div className="absolute left-0 right-0 mt-2.5 rounded-2xl bg-[#111114]/95 border border-white/12 backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] overflow-hidden text-left z-40">
                  <div className="flex items-center gap-1.5 px-3 py-2.5 border-b border-white/10 overflow-x-auto [scrollbar-width:none]">
                    {CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition ${
                          categoryFilter === cat
                            ? 'bg-white text-zinc-950'
                            : 'bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {cat === 'ALL' ? 'All Markets' : cat}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-[250px] overflow-y-auto divide-y divide-white/5">
                    {filteredMarkets.length === 0 ? (
                      <div className="px-4 py-5 text-center text-[12.5px] text-zinc-400">
                        No market found for &ldquo;{promptInput}&rdquo;. Press Enter to ask Orb.
                      </div>
                    ) : (
                      filteredMarkets.map((item) => {
                        const tk = liveTickers[item.symbol];
                        const up = tk ? tk.change_pct >= 0 : true;
                        return (
                          <button
                            key={item.symbol}
                            type="button"
                            onClick={() => selectMarket(item.symbol)}
                            className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-white/8 transition text-left"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[13px] font-semibold text-white">{item.symbol}</span>
                                <span className="px-1.5 py-0.5 rounded bg-white/8 text-[10px] text-zinc-300 font-medium">
                                  {item.asset_category}
                                </span>
                              </div>
                              <p className="text-[11.5px] text-zinc-400 truncate mt-0.5">{item.display_name}</p>
                            </div>
                            <div className="text-right shrink-0">
                              {tk ? (
                                <>
                                  <div className="text-[12.5px] font-mono text-white">
                                    {tk.price.toLocaleString('en-US', {
                                      minimumFractionDigits: tk.price_precision,
                                      maximumFractionDigits: tk.price_precision,
                                    })}
                                  </div>
                                  <div
                                    className={`inline-flex items-center gap-0.5 text-[10.5px] font-mono ${
                                      up ? 'text-emerald-400' : 'text-red-400'
                                    }`}
                                  >
                                    {up ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                                    {up ? '+' : ''}
                                    {tk.change_pct.toFixed(2)}%
                                  </div>
                                </>
                              ) : (
                                <span className="text-[11px] text-zinc-500">Open chart →</span>
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              <p
                className={`mt-3 text-[12px] text-zinc-400 min-h-[18px] transition-opacity ${
                  liveFeedback ? 'opacity-100' : 'opacity-0'
                }`}
              >
                {liveFeedback}
              </p>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: GOOGLE SIGN UP / SIGN IN ONLY                                 */}
      {/* ===================================================================== */}
      {subView === 'auth' && (
        <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center px-4 py-10">
          <div className="w-full max-w-[430px]">
            <div className="bg-[#111113] border border-[#232327] rounded-[24px] p-7 sm:p-8 shadow-2xl">
              <div className="flex flex-col items-center text-center mb-7">
                <div className="w-11 h-11 rounded-full bg-white text-black flex items-center justify-center mb-4 shadow">
                  <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none">
                    <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="2.2" />
                    <path d="M12 4 A8 8 0 0 1 12 20 Z" fill="currentColor" />
                  </svg>
                </div>
                <h2 className="text-[22px] font-semibold tracking-tight text-white">
                  {authMode === 'signup' ? 'Sign up for TradingView 2.0' : 'Sign in to TradingView 2.0'}
                </h2>
                <p className="text-[13.5px] text-zinc-400 mt-1.5">
                  {authMode === 'signup'
                    ? 'Create your account instantly with Google.'
                    : 'Continue securely with your Google account.'}
                </p>
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGoogleAuth()}
                className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-full bg-white hover:bg-zinc-200 disabled:opacity-60 text-[14px] font-semibold text-zinc-950 transition shadow"
              >
                <GoogleGlyph className="w-5 h-5" />
                <span>{authMode === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}</span>
              </button>

              <p className="text-[12px] text-zinc-500 text-center mt-4">
                TradingView 2.0 uses Google sign-in and sign-up only. No passwords required.
              </p>
            </div>

            <div className="text-center mt-5 space-y-2.5">
              <p className="text-[13px] text-zinc-400">
                {authMode === 'signup' ? 'Already have an account?' : 'New to TradingView 2.0?'}
                <button
                  type="button"
                  onClick={() => setAuthMode(authMode === 'signup' ? 'signin' : 'signup')}
                  className="text-white font-semibold hover:underline ml-1"
                >
                  {authMode === 'signup' ? 'Sign in with Google' : 'Sign up with Google'}
                </button>
              </p>
              <p className="text-[11.5px] text-zinc-500">
                Protected by Google SSO. Read our{' '}
                <button
                  type="button"
                  onClick={() => showToast('TradingView 2.0 Terms')}
                  className="underline hover:text-zinc-300"
                >
                  Terms
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => showToast('TradingView 2.0 Privacy Policy')}
                  className="underline hover:text-zinc-300"
                >
                  Privacy Policy
                </button>
                .
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: SETTINGS (PROFILE + SUBTABS + DANGER ZONE)                    */}
      {/* ===================================================================== */}
      {subView === 'settings' && (
        <div className="flex-1 overflow-y-auto py-8 px-5 sm:px-8">
          <div className="max-w-5xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
              <div>
                <h2 className="text-[26px] font-semibold tracking-tight text-white">Settings</h2>
                <p className="text-[13.5px] text-zinc-400 mt-1">
                  Manage your TradingView 2.0 profile, notifications and account preferences.
                </p>
              </div>
              {onOpenDeskSettings && (
                <button
                  type="button"
                  onClick={onOpenDeskSettings}
                  className="px-4 py-2 rounded-full bg-[#161619] hover:bg-[#1f1f24] border border-[#2b2b30] text-[12.5px] font-medium text-zinc-200 transition"
                >
                  Paper Trading Capital Settings
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-7 items-start">
              <nav className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0" aria-label="Settings sections">
                {(
                  [
                    ['profile', 'Profile', <User size={15} />],
                    ['notifications', 'Notifications', <Bell size={15} />],
                    ['security', 'Security', <KeyRound size={15} />],
                    ['appearance', 'Appearance', <Palette size={15} />],
                    ['billing', 'Billing', <CreditCard size={15} />],
                    ['integrations', 'Integrations', <Plug size={15} />],
                    ['danger', 'Danger zone', <ShieldAlert size={15} />],
                  ] as const
                ).map(([id, label, icon]) => {
                  const isDanger = id === 'danger';
                  const active = settingsTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setSettingsTab(id);
                        if (id === 'danger') {
                          window.setTimeout(() => {
                            dangerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }, 40);
                        }
                      }}
                      className={`flex items-center gap-2.5 px-3.5 py-2 rounded-full text-[13.5px] font-medium whitespace-nowrap transition ${
                        isDanger
                          ? active
                            ? 'bg-red-500/15 text-red-400'
                            : 'text-red-400 hover:bg-red-500/10'
                          : active
                            ? 'bg-[#1d1d21] text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {icon}
                      <span>{label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="space-y-6">
                {(settingsTab === 'profile' || settingsTab === 'danger') && (
                  <>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        showToast('Profile changes saved');
                      }}
                      className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 sm:p-7 space-y-6"
                    >
                      <div>
                        <h3 className="text-[16px] font-semibold text-white">Profile</h3>
                        <p className="text-[13px] text-zinc-400 mt-0.5">
                          How you appear across your TradingView 2.0 workspace.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="w-16 h-16 rounded-full bg-white text-zinc-950 font-semibold text-xl flex items-center justify-center overflow-hidden shrink-0">
                          {avatarUrl ? (
                            <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                          ) : (
                            initials
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-3">
                            <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#18181b] hover:bg-[#232327] border border-[#2d2d32] text-[13px] font-medium text-white transition">
                              <Upload size={14} /> Upload photo
                              <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setAvatarUrl(null);
                                showToast('Profile photo removed');
                              }}
                              className="text-[13px] text-zinc-400 hover:text-zinc-200 transition"
                            >
                              Remove
                            </button>
                          </div>
                          <p className="text-[12px] text-zinc-500 mt-1.5">
                            Square JPG, PNG or GIF, at least 256×256 px. 2 MB max.
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[13px] font-medium text-zinc-200 mb-1.5">First name</label>
                          <input
                            type="text"
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            className="w-full rounded-full px-4 py-2.5 text-[13.5px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[13px] font-medium text-zinc-200 mb-1.5">Last name</label>
                          <input
                            type="text"
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                            className="w-full rounded-full px-4 py-2.5 text-[13.5px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center gap-2 mb-1.5">
                          <label className="text-[13px] font-medium text-zinc-200">Google email</label>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-medium">
                            <Check size={12} /> Verified
                          </span>
                        </div>
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full rounded-full px-4 py-2.5 text-[13.5px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                        />
                        <p className="text-[12px] text-zinc-500 mt-1.5">
                          Managed via Google sign-in for TradingView 2.0.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[13px] font-medium text-zinc-200 mb-1.5">Username</label>
                          <div className="flex items-center rounded-full px-4 py-2.5 text-[13.5px] bg-[#161619] border border-[#2b2b30]">
                            <span className="text-zinc-500 select-none mr-1">tradingview2.app/</span>
                            <input
                              type="text"
                              value={username}
                              onChange={(e) => setUsername(e.target.value)}
                              className="bg-transparent flex-1 text-white focus:outline-none"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[13px] font-medium text-zinc-200 mb-1.5">Time zone</label>
                          <select
                            value={timezone}
                            onChange={(e) => setTimezone(e.target.value)}
                            className="w-full rounded-full px-4 py-2.5 text-[13.5px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                          >
                            <option value="New York (UTC-05:00)">New York (UTC-05:00)</option>
                            <option value="London (UTC+00:00)">London (UTC+00:00)</option>
                            <option value="Berlin (UTC+01:00)">Berlin (UTC+01:00)</option>
                            <option value="Bengaluru (UTC+05:30)">Bengaluru (UTC+05:30)</option>
                            <option value="San Francisco (UTC-08:00)">San Francisco (UTC-08:00)</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-zinc-200 mb-1.5">Bio</label>
                        <textarea
                          rows={3}
                          maxLength={240}
                          value={bio}
                          onChange={(e) => setBio(e.target.value)}
                          className="w-full rounded-2xl px-4 py-3 text-[13.5px] leading-relaxed bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500 resize-y"
                        />
                        <div className="flex items-center justify-between text-[12px] text-zinc-500 mt-1.5">
                          <span>Shown on your profile and in mentions.</span>
                          <span>{bio.length}/240</span>
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="submit"
                          className="px-5 py-2 rounded-full bg-white text-zinc-950 text-[13px] font-semibold hover:bg-zinc-200 transition"
                        >
                          Save changes
                        </button>
                      </div>
                    </form>

                    {/* Danger Zone Card */}
                    <div
                      ref={dangerRef}
                      className="rounded-[20px] p-6 sm:p-7 bg-[#111113] border border-red-900/70 space-y-5"
                    >
                      <div>
                        <h3 className="text-[16px] font-semibold text-red-400">Danger zone</h3>
                        <p className="text-[13px] text-zinc-400 mt-0.5">
                          These actions are permanent and can&apos;t be undone.
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                        <div>
                          <p className="text-[14px] font-medium text-white">Export account data</p>
                          <p className="text-[13px] text-zinc-400 mt-0.5">
                            Download your profile, trades and activity as JSON.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleExportJson}
                          className="px-4 py-2 rounded-full bg-[#18181b] hover:bg-[#232327] border border-[#2d2d32] text-[13px] font-medium text-white shrink-0 transition"
                        >
                          Request export
                        </button>
                      </div>

                      <div className="border-t border-[#232327]" />

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <p className="text-[14px] font-medium text-white">Delete account</p>
                          <p className="text-[13px] text-zinc-400 mt-0.5">
                            Removes your profile and signs you out of every device on TradingView 2.0.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDeleteModalOpen(true)}
                          className="px-4 py-2 rounded-full bg-[#ef4444] hover:bg-[#dc2626] text-[13px] font-semibold text-white shrink-0 transition"
                        >
                          Delete account
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {settingsTab === 'notifications' && (
                  <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 sm:p-7 space-y-5">
                    <div>
                      <h3 className="text-[16px] font-semibold text-white">Notifications</h3>
                      <p className="text-[13px] text-zinc-400 mt-0.5">
                        Choose when TradingView 2.0 alerts you about orders and Orb actions.
                      </p>
                    </div>
                    <div className="space-y-4">
                      {[
                        ['Order executions', 'Notify when a pending or market order triggers with SL/TP.'],
                        ['Price alerts', 'Alerts when Forex, Indices, or Metals cross your target levels.'],
                        ['Security alerts', 'Email alerts for new Google sign-ins.'],
                      ].map(([title, desc]) => (
                        <label key={title} className="flex items-center justify-between gap-4 cursor-pointer">
                          <div>
                            <p className="text-[14px] font-medium text-white">{title}</p>
                            <p className="text-[12.5px] text-zinc-400">{desc}</p>
                          </div>
                          <input type="checkbox" defaultChecked className="w-4 h-4 accent-white" />
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {settingsTab === 'security' && (
                  <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 sm:p-7 space-y-5">
                    <div>
                      <h3 className="text-[16px] font-semibold text-white">Security</h3>
                      <p className="text-[13px] text-zinc-400 mt-0.5">
                        Authentication is secured exclusively via Google Sign-In.
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3 border-b border-[#232327]">
                      <div>
                        <p className="text-[14px] font-medium text-white">Google Single Sign-On (SSO)</p>
                        <p className="text-[12.5px] text-zinc-400">Only Google Sign-In and Sign-Up are enabled.</p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-[12px] font-medium">
                        Active
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[14px] font-medium text-white">Active sessions</p>
                        <p className="text-[12.5px] text-zinc-400">1 active session — Current browser</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => showToast('Signed out of all other devices')}
                        className="px-4 py-1.5 rounded-full bg-[#18181b] hover:bg-[#232327] border border-[#2d2d32] text-[13px] text-white transition"
                      >
                        Sign out other devices
                      </button>
                    </div>
                  </div>
                )}

                {settingsTab === 'appearance' && (
                  <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 sm:p-7 space-y-5">
                    <div>
                      <h3 className="text-[16px] font-semibold text-white">Appearance</h3>
                      <p className="text-[13px] text-zinc-400 mt-0.5">
                        Customize how TradingView 2.0 renders motion and density.
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[14px] font-medium text-white">Theme</p>
                        <p className="text-[12.5px] text-zinc-400">Obsidian dark mode is active across all views.</p>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-[#1d1d21] border border-[#2d2d32] text-[12px] text-zinc-200">
                        Dark
                      </span>
                    </div>
                    <label className="flex items-center justify-between gap-4 cursor-pointer pt-2 border-t border-[#232327]">
                      <div>
                        <p className="text-[14px] font-medium text-white">Reduced particle motion</p>
                        <p className="text-[12.5px] text-zinc-400">
                          Slows down the moving-dots background stream for comfort.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={reducedMotion}
                        onChange={(e) => {
                          setReducedMotion(e.target.checked);
                          showToast(
                            e.target.checked ? 'Reduced particle motion enabled' : 'Full particle motion restored'
                          );
                        }}
                        className="w-4 h-4 accent-white"
                      />
                    </label>
                  </div>
                )}

                {settingsTab === 'billing' && (
                  <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 sm:p-7 space-y-4">
                    <div>
                      <h3 className="text-[16px] font-semibold text-white">Billing</h3>
                      <p className="text-[13px] text-zinc-400 mt-0.5">Free Plan — Active</p>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#161619] border border-[#26262b] flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[14px] font-semibold text-white">TradingView 2.0 Pro</p>
                        <p className="text-[12.5px] text-zinc-400 mt-0.5">Full Orb voice agent · Bar replay · Live markets</p>
                      </div>
                      <span className="text-[14px] font-semibold text-emerald-400">Free</span>
                    </div>
                  </div>
                )}

                {settingsTab === 'integrations' && (
                  <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 sm:p-7 space-y-4">
                    <div>
                      <h3 className="text-[16px] font-semibold text-white">Integrations</h3>
                      <p className="text-[13px] text-zinc-400 mt-0.5">
                        Manage your Google account connection for TradingView 2.0.
                      </p>
                    </div>
                    <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#161619] border border-[#26262b]">
                      <div className="flex items-center gap-3">
                        <GoogleGlyph className="w-5 h-5" />
                        <div>
                          <p className="text-[14px] font-medium text-white">Google Account</p>
                          <p className="text-[12px] text-zinc-400">Single sign-on &amp; sign-up provider</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setGoogleConnected((v) => !v);
                          showToast(googleConnected ? 'Google disconnected' : 'Google connected');
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition ${
                          googleConnected ? 'bg-white text-zinc-950' : 'bg-[#232327] text-zinc-200 hover:bg-[#2d2d32]'
                        }`}
                      >
                        {googleConnected ? 'Connected' : 'Connect'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Account Confirmation Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111113] border border-red-900/60 rounded-[22px] max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-[17px] font-semibold text-white">Delete your account?</h3>
            <p className="text-[13.5px] text-zinc-400 leading-relaxed">
              This removes your TradingView 2.0 profile and signs you out of every device.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="px-4 py-2 rounded-full bg-[#18181b] hover:bg-[#232327] border border-[#2d2d32] text-[13px] font-medium text-zinc-200 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setDeleteModalOpen(false);
                  setGoogleConnected(false);
                  try {
                    await api.authLogout();
                    onAuthChanged?.();
                  } catch {
                    // ignore offline
                  }
                  showToast('Account deleted — signed out');
                  setAuthMode('signup');
                  setSubView('auth');
                }}
                className="px-4 py-2 rounded-full bg-[#ef4444] hover:bg-[#dc2626] text-[13px] font-semibold text-white transition"
              >
                Delete account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-10 right-5 z-50 px-3.5 py-2 rounded-xl bg-[#18181b]/95 border border-white/10 text-xs text-zinc-200 shadow-xl backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
};
