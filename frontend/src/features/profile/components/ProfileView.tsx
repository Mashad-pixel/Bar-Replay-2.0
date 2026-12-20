import React, { useEffect, useState } from 'react';
import { ChevronRight, Database, FolderClock, HelpCircle, LogOut, Settings, Wallet } from 'lucide-react';
import { api } from '../../../services/api/client';
import { AnalyticsPayload } from '../../../types/simulator';

interface Props {
  analytics?: AnalyticsPayload;
  sessionsCount: number;
  onOpenSettings: () => void;
  onOpenSessions: () => void;
  onOpenData: () => void;
  onAuthChanged: () => void;
}

export const ProfileView: React.FC<Props> = ({
  analytics,
  sessionsCount,
  onOpenSettings,
  onOpenSessions,
  onOpenData,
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

  return (
    <div className="flex-1 overflow-y-auto bg-[#f7f8fa] text-[#131722] p-4 sm:p-6">
      <div className="max-w-xl mx-auto space-y-4">
        <h1 className="text-xl font-bold tracking-tight text-[#131722]">Profile</h1>

        {/* Card 1: Trader Identity & Real Replay Stats */}
        <div className="bg-white border border-gray-200/80 rounded-2xl p-5 shadow-sm space-y-5">
          <button
            onClick={onOpenSettings}
            className="w-full flex items-center justify-between text-left group"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-full bg-[#6d8c54] text-white text-2xl font-medium flex items-center justify-center">
                {initial}
              </div>
              <div>
                <div className="text-lg font-bold text-[#131722]">{displayName}</div>
                <div className="text-xs text-[#64748b]">
                  {user ? 'Authenticated Session' : 'Local Paper Trading Mode'}
                </div>
              </div>
            </div>
            <ChevronRight size={18} className="text-[#94a3b8] group-hover:text-[#131722]" />
          </button>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <div className="text-base font-bold font-mono text-[#131722]">{qual?.total_trades ?? 0}</div>
              <div className="text-xs text-[#64748b]">Total Trades</div>
            </div>
            <div>
              <div className="text-base font-bold font-mono text-[#131722]">{qual ? `${qual.win_rate_pct}%` : '0%'}</div>
              <div className="text-xs text-[#64748b]">Win Rate</div>
            </div>
            <div>
              <div className="text-base font-bold font-mono text-[#131722]">{sessionsCount}</div>
              <div className="text-xs text-[#64748b]">Saved Sessions</div>
            </div>
          </div>
        </div>

        {/* Card 2: Paper Trading Account Summary */}
        <div className="bg-white border border-gray-200/80 rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet size={18} className="text-[#2962ff]" />
              <span className="text-base font-bold text-[#131722]">Paper Account</span>
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-[#089981]">
              Free &amp; Open Simulator
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs pt-1">
            <div className="bg-[#f8fafc] rounded-xl p-3">
              <div className="text-[#64748b]">Current Balance</div>
              <div className="font-mono font-bold text-base text-[#131722] mt-0.5">
                ${(acc?.current_balance ?? 100000).toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-[#f8fafc] rounded-xl p-3">
              <div className="text-[#64748b]">Account Equity</div>
              <div className="font-mono font-bold text-base text-[#131722] mt-0.5">
                ${(acc?.current_equity ?? 100000).toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>
          <button
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#131722] hover:text-[#2962ff]"
          >
            <span>Configure starting capital &amp; reset</span>
            <ChevronRight size={14} />
          </button>
        </div>

        {/* Card 3: Functional Menu Rows */}
        <div className="bg-white border border-gray-200/80 rounded-2xl shadow-sm divide-y divide-gray-100 overflow-hidden">
          {[
            { icon: <FolderClock size={18} />, label: 'Saved Bar Replay Sessions', onClick: onOpenSessions },
            { icon: <Database size={18} />, label: 'Historical Data & Importer', onClick: onOpenData },
            { icon: <Settings size={18} />, label: 'Account & Simulator Settings', onClick: onOpenSettings },
            { icon: <HelpCircle size={18} />, label: 'Keyboard Shortcuts & Bar Replay Guide', onClick: () => setShowHelp((v) => !v) },
          ].map((item) => (
            <button
              key={item.label}
              onClick={item.onClick}
              className="w-full flex items-center justify-between px-5 py-3.5 text-sm font-medium text-[#131722] hover:bg-[#f8fafc] transition"
            >
              <span className="flex items-center gap-3.5 text-[#131722]">
                <span className="text-[#334155]">{item.icon}</span>
                <span>{item.label}</span>
              </span>
              <ChevronRight size={16} className="text-[#94a3b8]" />
            </button>
          ))}
        </div>

        {showHelp && (
          <div className="bg-white border border-gray-200 rounded-2xl p-4 text-xs text-[#334155] space-y-2 shadow-sm">
            <div className="font-bold text-[#131722]">ReplayDesk Shortcuts &amp; Data Notes</div>
            <ul className="list-disc pl-4 space-y-1">
              <li><b>Shift + Down:</b> Play / Pause replay</li>
              <li><b>Shift + Right / Left:</b> Step one replay update forward / backward</li>
              <li><b>Home:</b> Restart current replay session</li>
              <li><b>Escape:</b> Exit active drawing tool or close open drawers</li>
              <li><b>1-Minute Data:</b> Run <code>scripts/download_dukascopy.bat</code> (Windows) or <code>scripts/download_dukascopy.sh</code> (Mac/Linux) to fetch 3-year 1-minute history locally.</li>
            </ul>
          </div>
        )}

        {/* Card 4: Sign In / Log Out */}
        <div className="bg-white border border-gray-200/80 rounded-2xl shadow-sm overflow-hidden">
          {user ? (
            <button
              onClick={async () => {
                await api.authLogout();
                setUser(null);
                onAuthChanged();
              }}
              className="w-full flex items-center gap-3.5 px-5 py-3.5 text-sm font-medium text-[#131722] hover:bg-red-50 hover:text-[#f23645] transition"
            >
              <LogOut size={18} />
              <span>Log out ({user.username})</span>
            </button>
          ) : (
            <button
              onClick={onOpenSettings}
              className="w-full flex items-center justify-between px-5 py-3.5 text-sm font-medium text-[#131722] hover:bg-[#f8fafc] transition"
            >
              <span className="flex items-center gap-3.5">
                <LogOut size={18} />
                <span>Sign in or create isolated account</span>
              </span>
              <ChevronRight size={16} className="text-[#94a3b8]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
