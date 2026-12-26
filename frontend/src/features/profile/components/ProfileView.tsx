import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  ChevronRight,
  Database,
  FolderClock,
  HelpCircle,
  LogOut,
  Mic,
  Settings,
  Shield,
  Sparkles,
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
  const [user, setUser] = useState<{ user_id: string; username: string } | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    api.authMe().then((r) => setUser(r.user)).catch(() => {});
  }, []);

  const displayName = user?.username || 'Local Trader';
  const initial = displayName.slice(0, 1).toUpperCase();
  const acc = analytics?.account;
  const qual = analytics?.quality;
  const retPct = acc?.return_percentage ?? 0;

  return (
    <div className="flex-1 overflow-y-auto bg-[#080c14] text-[#e2e8f0] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Trader Hero Identity Card */}
        <div className="relative overflow-hidden rounded-2xl border border-[#1c2638] bg-gradient-to-br from-[#10192c] via-[#0c1322] to-[#0a0f1a] p-5 sm:p-6 shadow-2xl space-y-5">
          <div className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-cyan-500/10 blur-3xl" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#2962ff] to-[#06b6d4] p-[2px] shadow-[0_8px_28px_rgba(6,182,212,0.3)]">
                <div className="w-full h-full rounded-[14px] bg-[#0b111e] flex items-center justify-center text-2xl font-bold text-white">
                  {initial}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-xl font-bold text-white tracking-tight">{displayName}</h1>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                    <Shield size={10} />
                    {user ? 'Isolated Cloud Desk' : 'Local Paper Desk'}
                  </span>
                </div>
                <p className="text-xs text-[#8b9bb4] mt-1">
                  Real-time leveraged paper execution, historical Bar Replay, and hands-free “Orb” voice control
                </p>
              </div>
            </div>

            <button
              onClick={onOpenSettings}
              className="self-start sm:self-center inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#162136] hover:bg-[#1f2e4a] border border-[#273757] text-xs font-semibold text-white transition"
            >
              <Settings size={13} className="text-cyan-400" />
              <span>Desk Settings</span>
            </button>
          </div>

          {/* 4-Column Career Telemetry */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#1b2538]">
            <div className="rounded-xl bg-[#090e17] border border-[#172133] p-3">
              <div className="text-[10.5px] uppercase tracking-wider text-[#7c8da6] font-semibold">Closed Trades</div>
              <div className="font-mono text-lg font-bold text-white mt-0.5">{qual?.total_trades ?? 0}</div>
              <div className="text-[10.5px] text-[#64748b]">{positionsCount} currently open</div>
            </div>
            <div className="rounded-xl bg-[#090e17] border border-[#172133] p-3">
              <div className="text-[10.5px] uppercase tracking-wider text-[#7c8da6] font-semibold">Win Rate</div>
              <div className="font-mono text-lg font-bold text-cyan-300 mt-0.5">
                {qual ? `${qual.win_rate_pct}%` : '0%'}
              </div>
              <div className="text-[10.5px] text-[#64748b]">PF {qual?.profit_factor ?? 0}</div>
            </div>
            <div className="rounded-xl bg-[#090e17] border border-[#172133] p-3">
              <div className="text-[10.5px] uppercase tracking-wider text-[#7c8da6] font-semibold">Total Return</div>
              <div
                className={`font-mono text-lg font-bold mt-0.5 tabular-nums ${
                  retPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {retPct >= 0 ? '+' : ''}
                {retPct.toFixed(2)}%
              </div>
              <div className="text-[10.5px] text-[#64748b]">Realized + Floating</div>
            </div>
            <div className="rounded-xl bg-[#090e17] border border-[#172133] p-3">
              <div className="text-[10.5px] uppercase tracking-wider text-[#7c8da6] font-semibold">Saved Sessions</div>
              <div className="font-mono text-lg font-bold text-white mt-0.5">{sessionsCount}</div>
              <div className="text-[10.5px] text-[#64748b]">10+ day retention</div>
            </div>
          </div>
        </div>

        {/* Paper Trading Account Vault Card */}
        <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-5 shadow-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#2962ff]/20 border border-[#2962ff]/40 flex items-center justify-center text-[#6da0ff]">
                <Wallet size={16} />
              </div>
              <div>
                <div className="text-sm font-bold text-white">Paper Trading Margin Vault</div>
                <div className="text-[11px] text-[#7c8da6]">Zero-API-key live &amp; historical simulation account</div>
              </div>
            </div>
            <button
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200 transition"
            >
              <span>Reset or change capital</span>
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#090d16] border border-[#182235] p-3.5">
              <div className="text-[#7c8da6] text-[11px]">Current Balance</div>
              <div className="font-mono font-bold text-base text-white mt-1 tabular-nums">
                ${(acc?.current_balance ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>
            <div className="rounded-xl bg-[#090d16] border border-[#182235] p-3.5">
              <div className="text-[#7c8da6] text-[11px]">Live Equity</div>
              <div className="font-mono font-bold text-base text-white mt-1 tabular-nums">
                ${(acc?.current_equity ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>
            <div className="rounded-xl bg-[#090d16] border border-[#182235] p-3.5">
              <div className="text-[#7c8da6] text-[11px]">Available Margin</div>
              <div className="font-mono font-bold text-base text-emerald-400 mt-1 tabular-nums">
                ${(acc?.available_margin ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>
            <div className="rounded-xl bg-[#090d16] border border-[#182235] p-3.5">
              <div className="text-[#7c8da6] text-[11px]">Used Margin</div>
              <div className="font-mono font-bold text-base text-amber-300 mt-1 tabular-nums">
                ${(acc?.used_margin ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        </div>

        {/* Hands-Free "Orb" Voice Assistant Quick Card */}
        <div className="rounded-2xl border border-cyan-500/25 bg-gradient-to-r from-[#0d1829] to-[#0e1422] p-4 shadow-lg flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
            <Sparkles size={16} />
          </div>
          <div className="space-y-1 text-xs">
            <div className="font-bold text-white flex items-center gap-2">
              <span>Hands-Free Siri Voice Command: Say “Orb”</span>
              <Mic size={12} className="text-cyan-400" />
            </div>
            <p className="text-[#94a3b8] leading-relaxed">
              Once microphone permission is enabled, just say <span className="text-cyan-300 font-semibold">“Orb”</span> anytime to summon the SHDR-18 crystal assistant—ask if any trades have been taken, say <span className="text-white">“Orb, check my stats”</span>, <span className="text-white">“Orb, open my journal”</span>, or switch instruments hands-free.
            </p>
          </div>
        </div>

        {/* Workspace Quick-Access Menu Rows */}
        <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] shadow-xl divide-y divide-[#172033] overflow-hidden">
          {[
            ...(onOpenAnalytics
              ? [{ icon: <BarChart3 size={17} className="text-emerald-400" />, label: 'Performance Analytics, Risk & Monte Carlo', onClick: onOpenAnalytics }]
              : []),
            { icon: <FolderClock size={17} className="text-amber-400" />, label: 'Saved Bar Replay Sessions', onClick: onOpenSessions },
            { icon: <Database size={17} className="text-cyan-400" />, label: 'Historical Data & CSV/Parquet Importer', onClick: onOpenData },
            { icon: <Settings size={17} className="text-[#6da0ff]" />, label: 'Account Capital & Simulator Settings', onClick: onOpenSettings },
            {
              icon: <HelpCircle size={17} className="text-purple-400" />,
              label: 'Keyboard Shortcuts & Trading Guide',
              onClick: () => setShowHelp((v) => !v),
            },
          ].map((item) => (
            <button
              key={item.label}
              onClick={item.onClick}
              className="w-full flex items-center justify-between px-5 py-3.5 text-xs sm:text-sm font-medium text-[#e2e8f0] hover:bg-[#141d30] transition"
            >
              <span className="flex items-center gap-3.5">
                {item.icon}
                <span>{item.label}</span>
              </span>
              <ChevronRight size={16} className="text-[#64748b]" />
            </button>
          ))}
        </div>

        {showHelp && (
          <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 text-xs text-[#94a3b8] space-y-2.5 shadow-lg">
            <div className="font-bold text-white">ReplayDesk Keyboard &amp; Voice Shortcuts</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-lg bg-[#090d16] border border-[#182235] px-3 py-2">
                <b className="text-cyan-300">Say “Orb”:</b> Summon hands-free voice assistant
              </div>
              <div className="rounded-lg bg-[#090d16] border border-[#182235] px-3 py-2">
                <b className="text-white">Shift + Down:</b> Play / Pause Bar Replay
              </div>
              <div className="rounded-lg bg-[#090d16] border border-[#182235] px-3 py-2">
                <b className="text-white">Shift + Right / Left:</b> Step forward / backward
              </div>
              <div className="rounded-lg bg-[#090d16] border border-[#182235] px-3 py-2">
                <b className="text-white">Home / Escape:</b> Restart replay / Close active tool
              </div>
            </div>
          </div>
        )}

        {/* Authentication / Account Isolation Card */}
        <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] shadow-lg overflow-hidden">
          {user ? (
            <button
              onClick={async () => {
                await api.authLogout();
                setUser(null);
                onAuthChanged();
              }}
              className="w-full flex items-center justify-between px-5 py-3.5 text-xs sm:text-sm font-semibold text-rose-400 hover:bg-rose-500/10 transition"
            >
              <span className="flex items-center gap-3">
                <LogOut size={17} />
                <span>Sign out ({user.username})</span>
              </span>
              <ChevronRight size={16} />
            </button>
          ) : (
            <button
              onClick={onOpenSettings}
              className="w-full flex items-center justify-between px-5 py-3.5 text-xs sm:text-sm font-medium text-[#e2e8f0] hover:bg-[#141d30] transition"
            >
              <span className="flex items-center gap-3">
                <LogOut size={17} className="text-cyan-400" />
                <span>Sign in or register an isolated trader account</span>
              </span>
              <ChevronRight size={16} className="text-[#64748b]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
