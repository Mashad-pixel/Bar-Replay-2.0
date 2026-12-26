import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Check,
  ChevronRight,
  CreditCard,
  Database,
  FolderClock,
  HelpCircle,
  KeyRound,
  LogOut,
  Mic,
  Palette,
  Plug,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Upload,
  User,
  Wallet,
} from 'lucide-react';
import { api } from '../../../services/api/client';
import { AnalyticsPayload } from '../../../types/simulator';

interface Props {
  analytics?: AnalyticsPayload;
  positionsCount?: number;
  sessionsCount: number;
  onOpenSettings: () => void;
  onOpenSessions: () => void;
  onOpenData: () => void;
  onOpenAnalytics?: () => void;
  onAuthChanged: () => void;
}

type ProfileSection = 'overview' | 'settings';
type SettingsTab = 'profile' | 'notifications' | 'security' | 'appearance' | 'billing' | 'integrations' | 'danger';

const GoogleGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);

export const ProfileView: React.FC<Props> = ({
  analytics,
  positionsCount = 0,
  sessionsCount,
  onOpenSettings,
  onOpenSessions,
  onOpenData,
  onOpenAnalytics,
  onAuthChanged,
}) => {
  const [section, setSection] = useState<ProfileSection>('overview');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile');
  const [user, setUser] = useState<{ user_id: string; username: string } | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  // Unified Settings state (lives inside Profile)
  const [firstName, setFirstName] = useState('Alex');
  const [lastName, setLastName] = useState('Morgan');
  const [email, setEmail] = useState('trader@tradingview2.app');
  const [username, setUsername] = useState('trader');
  const [timezone, setTimezone] = useState('New York (UTC-05:00)');
  const [bio, setBio] = useState(
    'Trading forex, indices, and metals on TradingView 2.0 with voice-assisted execution and bar replay.'
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    api.authMe().then((r) => setUser(r.user)).catch(() => {});
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  };

  const displayName = user?.username || `${firstName} ${lastName}`.trim() || 'Trader';
  const initial = displayName.slice(0, 1).toUpperCase();
  const initials = `${(firstName.trim()[0] || 'A')}${(lastName.trim()[0] || 'M')}`.toUpperCase();
  const acc = analytics?.account;
  const qual = analytics?.quality;
  const retPct = acc?.return_percentage ?? 0;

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
    <div className="flex-1 overflow-y-auto bg-[#070708] text-zinc-100 p-4 sm:p-7">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Top Profile / Settings Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              {section === 'overview' ? 'Profile' : 'Profile & Settings'}
            </h1>
            <p className="text-[13px] text-zinc-400 mt-0.5">
              {section === 'overview'
                ? 'Your TradingView 2.0 account, vault telemetry, and workspace controls.'
                : 'Manage your TradingView 2.0 profile, Google SSO, notifications, and danger zone.'}
            </p>
          </div>
          <div className="inline-flex items-center p-1 rounded-full bg-[#111113] border border-[#232327]">
            <button
              type="button"
              onClick={() => setSection('overview')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-medium transition ${
                section === 'overview' ? 'bg-white text-zinc-950 shadow-sm' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <User size={13} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('settings')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-medium transition ${
                section === 'settings' ? 'bg-white text-zinc-950 shadow-sm' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Settings size={13} />
              <span>Settings</span>
            </button>
          </div>
        </div>

        {/* OVERVIEW TAB */}
        {section === 'overview' && (
          <>
            {/* Trader Hero Identity Card */}
            <div className="rounded-[22px] border border-[#232327] bg-[#111113] p-5 sm:p-6 shadow-2xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-white text-zinc-950 flex items-center justify-center text-2xl font-semibold overflow-hidden shrink-0">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                    ) : (
                      initial
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="text-xl font-semibold text-white tracking-tight">{displayName}</h2>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                        <Shield size={10} />
                        {user || googleConnected ? 'Google Connected' : 'TradingView 2.0'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">{email}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSection('settings')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition"
                  >
                    <Settings size={13} />
                    <span>Open Settings</span>
                  </button>
                </div>
              </div>

              {/* 4-Column Career Telemetry */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[#232327]">
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-[10.5px] uppercase tracking-wider text-zinc-400 font-medium">Closed Trades</div>
                  <div className="font-mono text-lg font-semibold text-white mt-0.5">{qual?.total_trades ?? 0}</div>
                  <div className="text-[10.5px] text-zinc-500">{positionsCount} currently open</div>
                </div>
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-[10.5px] uppercase tracking-wider text-zinc-400 font-medium">Win Rate</div>
                  <div className="font-mono text-lg font-semibold text-white mt-0.5">
                    {qual ? `${qual.win_rate_pct}%` : '0%'}
                  </div>
                  <div className="text-[10.5px] text-zinc-500">PF {qual?.profit_factor ?? 0}</div>
                </div>
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-[10.5px] uppercase tracking-wider text-zinc-400 font-medium">Total Return</div>
                  <div
                    className={`font-mono text-lg font-semibold mt-0.5 tabular-nums ${
                      retPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {retPct >= 0 ? '+' : ''}
                    {retPct.toFixed(2)}%
                  </div>
                  <div className="text-[10.5px] text-zinc-500">Realized + Floating</div>
                </div>
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-[10.5px] uppercase tracking-wider text-zinc-400 font-medium">Saved Sessions</div>
                  <div className="font-mono text-lg font-semibold text-white mt-0.5">{sessionsCount}</div>
                  <div className="text-[10.5px] text-zinc-500">Bar Replay</div>
                </div>
              </div>
            </div>

            {/* Paper Trading Account Vault Card */}
            <div className="rounded-[22px] border border-[#232327] bg-[#111113] p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white">
                    <Wallet size={15} />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">Paper Trading Margin Vault</div>
                    <div className="text-[11.5px] text-zinc-400">Live &amp; historical simulation account</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 hover:text-white transition"
                >
                  <span>Capital settings</span>
                  <ChevronRight size={14} />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-zinc-400 text-[11px]">Balance</div>
                  <div className="font-mono font-semibold text-base text-white mt-1 tabular-nums">
                    ${(acc?.current_balance ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-zinc-400 text-[11px]">Equity</div>
                  <div className="font-mono font-semibold text-base text-white mt-1 tabular-nums">
                    ${(acc?.current_equity ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-zinc-400 text-[11px]">Available Margin</div>
                  <div className="font-mono font-semibold text-base text-emerald-400 mt-1 tabular-nums">
                    ${(acc?.available_margin ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="rounded-2xl bg-[#161619] border border-[#26262b] p-3.5">
                  <div className="text-zinc-400 text-[11px]">Used Margin</div>
                  <div className="font-mono font-semibold text-base text-orange-400 mt-1 tabular-nums">
                    ${(acc?.used_margin ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </div>
                </div>
              </div>
            </div>

            {/* Hands-Free "Orb" Voice Assistant Quick Card */}
            <div className="rounded-[22px] border border-[#232327] bg-[#111113] p-4 shadow-lg flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-full bg-orange-500/15 border border-orange-400/25 flex items-center justify-center text-orange-400 shrink-0 mt-0.5">
                <Sparkles size={16} />
              </div>
              <div className="space-y-1 text-xs">
                <div className="font-semibold text-white flex items-center gap-2">
                  <span>Hands-Free Voice Command: Say “Orb”</span>
                  <Mic size={12} className="text-orange-400" />
                </div>
                <p className="text-zinc-400 leading-relaxed">
                  Say <span className="text-white font-medium">“Orb, buy gold when it reaches 3500 with stop loss 3450 and take profit 3700”</span>,{' '}
                  <span className="text-white">“Orb, read me the fourth news”</span>, or{' '}
                  <span className="text-white">“Orb, open my journal”</span>.
                </p>
              </div>
            </div>

            {/* Workspace Quick-Access Menu Rows */}
            <div className="rounded-[22px] border border-[#232327] bg-[#111113] shadow-xl divide-y divide-[#1f1f23] overflow-hidden">
              {[
                ...(onOpenAnalytics
                  ? [{ icon: <BarChart3 size={17} className="text-emerald-400" />, label: 'Performance Analytics, Risk & Monte Carlo', onClick: onOpenAnalytics }]
                  : []),
                { icon: <FolderClock size={17} className="text-amber-400" />, label: 'Saved Bar Replay Sessions', onClick: onOpenSessions },
                { icon: <Database size={17} className="text-zinc-300" />, label: 'Historical Data & CSV/Parquet Importer', onClick: onOpenData },
                { icon: <Settings size={17} className="text-orange-400" />, label: 'Account Settings & Google SSO', onClick: () => setSection('settings') },
                { icon: <Wallet size={17} className="text-zinc-300" />, label: 'Paper Trading Capital Settings', onClick: onOpenSettings },
                {
                  icon: <HelpCircle size={17} className="text-zinc-300" />,
                  label: 'Keyboard Shortcuts & Voice Guide',
                  onClick: () => setShowHelp((v) => !v),
                },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onClick}
                  className="w-full flex items-center justify-between px-5 py-3.5 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-white/5 transition"
                >
                  <span className="flex items-center gap-3.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  <ChevronRight size={16} className="text-zinc-500" />
                </button>
              ))}
            </div>

            {showHelp && (
              <div className="rounded-[20px] border border-[#232327] bg-[#111113] p-4 text-xs text-zinc-400 space-y-2.5 shadow-lg">
                <div className="font-semibold text-white">TradingView 2.0 Keyboard &amp; Voice Shortcuts</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="rounded-xl bg-[#161619] border border-[#26262b] px-3 py-2">
                    <b className="text-orange-400">Say “Orb”:</b> Summon hands-free voice assistant
                  </div>
                  <div className="rounded-xl bg-[#161619] border border-[#26262b] px-3 py-2">
                    <b className="text-white">Shift + Down:</b> Play / Pause Bar Replay
                  </div>
                  <div className="rounded-xl bg-[#161619] border border-[#26262b] px-3 py-2">
                    <b className="text-white">Shift + Right / Left:</b> Step forward / backward
                  </div>
                  <div className="rounded-xl bg-[#161619] border border-[#26262b] px-3 py-2">
                    <b className="text-white">Home / Escape:</b> Restart replay / Close active tool
                  </div>
                </div>
              </div>
            )}

            {/* Google Auth Row */}
            <div className="rounded-[22px] border border-[#232327] bg-[#111113] shadow-lg overflow-hidden">
              {user || googleConnected ? (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.authLogout();
                    } catch {
                      // ignore offline
                    }
                    setUser(null);
                    setGoogleConnected(false);
                    onAuthChanged();
                    showToast('Signed out of TradingView 2.0');
                  }}
                  className="w-full flex items-center justify-between px-5 py-3.5 text-xs sm:text-sm font-semibold text-red-400 hover:bg-red-500/10 transition"
                >
                  <span className="flex items-center gap-3">
                    <LogOut size={17} />
                    <span>Sign out ({user?.username || email})</span>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setGoogleConnected(true);
                    showToast('Signed in with Google');
                    onAuthChanged();
                  }}
                  className="w-full flex items-center justify-between px-5 py-3.5 text-xs sm:text-sm font-medium text-zinc-100 hover:bg-white/5 transition"
                >
                  <span className="flex items-center gap-3">
                    <GoogleGlyph className="w-4 h-4" />
                    <span>Sign in / Sign up with Google</span>
                  </span>
                  <ChevronRight size={16} className="text-zinc-500" />
                </button>
              )}
            </div>
          </>
        )}

        {/* SETTINGS TAB (CONSOLIDATED INSIDE PROFILE) */}
        {section === 'settings' && (
          <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-6 items-start">
            <nav className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0" aria-label="Settings sections">
              {(
                [
                  ['profile', 'Profile Details', <User size={15} />],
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
                    onClick={() => setSettingsTab(id)}
                    className={`flex items-center gap-2.5 px-3.5 py-2 rounded-full text-[13px] font-medium whitespace-nowrap transition ${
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

            <div className="space-y-5">
              {(settingsTab === 'profile' || settingsTab === 'danger') && (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      showToast('Profile settings saved');
                    }}
                    className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 space-y-5"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <h3 className="text-[16px] font-semibold text-white">Profile Details</h3>
                        <p className="text-[12.5px] text-zinc-400 mt-0.5">
                          How you appear across TradingView 2.0.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="px-3.5 py-1.5 rounded-full bg-[#18181b] hover:bg-[#232327] border border-[#2d2d32] text-[12px] font-medium text-zinc-200 transition"
                      >
                        Capital Settings
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="w-14 h-14 rounded-full bg-white text-zinc-950 font-semibold text-lg flex items-center justify-center overflow-hidden shrink-0">
                        {avatarUrl ? (
                          <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                        ) : (
                          initials
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#18181b] hover:bg-[#232327] border border-[#2d2d32] text-[12.5px] font-medium text-white transition">
                          <Upload size={13} /> Upload photo
                          <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setAvatarUrl(null);
                            showToast('Photo removed');
                          }}
                          className="text-[12.5px] text-zinc-400 hover:text-zinc-200 transition"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[12.5px] font-medium text-zinc-200 mb-1.5">First name</label>
                        <input
                          type="text"
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          className="w-full rounded-full px-4 py-2 text-[13px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[12.5px] font-medium text-zinc-200 mb-1.5">Last name</label>
                        <input
                          type="text"
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          className="w-full rounded-full px-4 py-2 text-[13px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <label className="text-[12.5px] font-medium text-zinc-200">Google email</label>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10.5px] font-medium">
                          <Check size={11} /> Verified
                        </span>
                      </div>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full rounded-full px-4 py-2 text-[13px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[12.5px] font-medium text-zinc-200 mb-1.5">Username</label>
                        <div className="flex items-center rounded-full px-4 py-2 text-[13px] bg-[#161619] border border-[#2b2b30]">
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
                        <label className="block text-[12.5px] font-medium text-zinc-200 mb-1.5">Time zone</label>
                        <select
                          value={timezone}
                          onChange={(e) => setTimezone(e.target.value)}
                          className="w-full rounded-full px-4 py-2 text-[13px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500"
                        >
                          <option value="New York (UTC-05:00)">New York (UTC-05:00)</option>
                          <option value="London (UTC+00:00)">London (UTC+00:00)</option>
                          <option value="Berlin (UTC+01:00)">Berlin (UTC+01:00)</option>
                          <option value="Bengaluru (UTC+05:30)">Bengaluru (UTC+05:30)</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[12.5px] font-medium text-zinc-200 mb-1.5">Bio</label>
                      <textarea
                        rows={3}
                        maxLength={240}
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        className="w-full rounded-2xl px-4 py-2.5 text-[13px] bg-[#161619] border border-[#2b2b30] text-zinc-100 focus:outline-none focus:border-zinc-500 resize-y"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-full bg-white text-zinc-950 text-[13px] font-semibold hover:bg-zinc-200 transition"
                      >
                        Save changes
                      </button>
                    </div>
                  </form>

                  <div className="rounded-[20px] p-6 bg-[#111113] border border-red-900/70 space-y-4">
                    <div>
                      <h3 className="text-[16px] font-semibold text-red-400">Danger zone</h3>
                      <p className="text-[12.5px] text-zinc-400 mt-0.5">Permanent account actions.</p>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-[13.5px] font-medium text-white">Export account data</p>
                        <p className="text-[12px] text-zinc-400">Download your profile as JSON.</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="px-4 py-2 rounded-full bg-[#18181b] hover:bg-[#232327] border border-[#2d2d32] text-[12.5px] font-medium text-white transition"
                      >
                        Request export
                      </button>
                    </div>
                    <div className="border-t border-[#232327]" />
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-[13.5px] font-medium text-white">Delete account</p>
                        <p className="text-[12px] text-zinc-400">Signs you out of every device on TradingView 2.0.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeleteModalOpen(true)}
                        className="px-4 py-2 rounded-full bg-[#ef4444] hover:bg-[#dc2626] text-[12.5px] font-semibold text-white transition"
                      >
                        Delete account
                      </button>
                    </div>
                  </div>
                </>
              )}

              {settingsTab === 'notifications' && (
                <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 space-y-4">
                  <h3 className="text-[16px] font-semibold text-white">Notifications</h3>
                  {[
                    ['Order executions', 'Notify when a market or pending order triggers with SL/TP.'],
                    ['Price alerts', 'Alerts when Forex, Indices, or Metals hit target levels.'],
                    ['Security alerts', 'Alerts for new Google sign-ins.'],
                  ].map(([title, desc]) => (
                    <label key={title} className="flex items-center justify-between gap-4 cursor-pointer">
                      <div>
                        <p className="text-[13.5px] font-medium text-white">{title}</p>
                        <p className="text-[12px] text-zinc-400">{desc}</p>
                      </div>
                      <input type="checkbox" defaultChecked className="w-4 h-4 accent-white" />
                    </label>
                  ))}
                </div>
              )}

              {settingsTab === 'security' && (
                <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 space-y-4">
                  <h3 className="text-[16px] font-semibold text-white">Security</h3>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-[13.5px] font-medium text-white">Google Single Sign-On (SSO)</p>
                      <p className="text-[12px] text-zinc-400">Only Google Sign-In and Sign-Up are enabled.</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-[11.5px] font-medium">
                      Active
                    </span>
                  </div>
                </div>
              )}

              {settingsTab === 'appearance' && (
                <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 space-y-3">
                  <h3 className="text-[16px] font-semibold text-white">Appearance</h3>
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] text-zinc-300">Theme</span>
                    <span className="px-3 py-1 rounded-full bg-[#1d1d21] border border-[#2d2d32] text-[12px] text-zinc-200">
                      Obsidian Dark
                    </span>
                  </div>
                </div>
              )}

              {settingsTab === 'billing' && (
                <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 space-y-3">
                  <h3 className="text-[16px] font-semibold text-white">Billing</h3>
                  <div className="p-4 rounded-2xl bg-[#161619] border border-[#26262b] flex items-center justify-between">
                    <div>
                      <p className="text-[13.5px] font-semibold text-white">TradingView 2.0 Pro</p>
                      <p className="text-[12px] text-zinc-400">Full Orb voice control · Bar replay · Live markets</p>
                    </div>
                    <span className="text-[13.5px] font-semibold text-emerald-400">Free</span>
                  </div>
                </div>
              )}

              {settingsTab === 'integrations' && (
                <div className="bg-[#111113] border border-[#232327] rounded-[20px] p-6 space-y-4">
                  <h3 className="text-[16px] font-semibold text-white">Integrations</h3>
                  <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#161619] border border-[#26262b]">
                    <div className="flex items-center gap-3">
                      <GoogleGlyph className="w-5 h-5" />
                      <div>
                        <p className="text-[13.5px] font-medium text-white">Google Account</p>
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
        )}
      </div>

      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111113] border border-red-900/60 rounded-[22px] max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-[17px] font-semibold text-white">Delete your account?</h3>
            <p className="text-[13px] text-zinc-400">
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
                    onAuthChanged();
                  } catch {
                    // ignore offline
                  }
                  showToast('Account deleted — signed out');
                  setSection('overview');
                }}
                className="px-4 py-2 rounded-full bg-[#ef4444] hover:bg-[#dc2626] text-[13px] font-semibold text-white transition"
              >
                Delete account
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-12 right-5 z-50 px-3.5 py-2 rounded-xl bg-[#18181b]/95 border border-white/10 text-xs text-zinc-200 shadow-xl backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
};
