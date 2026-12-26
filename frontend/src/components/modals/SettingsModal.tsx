import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../services/api/client';

interface Props {
  open: boolean;
  currentInitialCapital: number;
  onClose: () => void;
  onCreateAccount: (capital: number, name: string) => Promise<void>;
  onAuthChanged?: () => void;
}

const PRESETS = [1000, 5000, 10000, 25000, 50000, 100000, 200000];

export const SettingsModal: React.FC<Props> = ({ open, currentInitialCapital, onClose, onCreateAccount, onAuthChanged }) => {
  const [capital, setCapital] = useState(String(currentInitialCapital || 100000));
  const [accName, setAccName] = useState('TradingView 2.0 Account');
  const [err, setErr] = useState<string | null>(null);

  const [authUser, setAuthUser] = useState<{ user_id: string; username: string } | null>(null);
  const [authMsg, setAuthMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    api.authMe().then((r) => setAuthUser(r.user)).catch(() => {});
  }, [open]);

  if (!open) return null;

  const handleSave = async () => {
    const val = Number(capital);
    if (isNaN(val) || val < 1000) {
      setErr('Minimum starting balance is $1,000 USD.');
      return;
    }
    setErr(null);
    await onCreateAccount(val, accName.trim() || 'TradingView 2.0 Account');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 text-xs">
      <div className="bg-[#131823] border border-[#2c3548] rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto p-4 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#242b3a] pb-2">
          <h3 className="text-sm font-bold text-white">Account &amp; Simulator Settings</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-[#232b3b] text-[#94a3b8]"><X size={15} /></button>
        </div>

        {/* Google Sign-In Only */}
        <div className="space-y-2 border-b border-[#242b3a] pb-3">
          <div className="font-semibold text-white">Google Account (Sign In / Sign Up)</div>
          {authUser ? (
            <div className="flex items-center justify-between bg-[#0c1018] border border-[#242b3a] rounded px-3 py-2">
              <span className="text-[#cbd5e1]">Signed in as <b className="text-white">{authUser.username}</b></span>
              <button
                onClick={async () => {
                  await api.authLogout();
                  setAuthUser(null);
                  setAuthMsg('Signed out.');
                  onAuthChanged?.();
                }}
                className="px-2.5 py-1 rounded bg-[#f23645]/20 text-[#f23645] font-semibold"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[#94a3b8] text-[11px]">
                TradingView 2.0 uses Google sign-in and sign-up only.
              </p>
              <button
                type="button"
                onClick={() => {
                  setAuthMsg('Continuing with Google Sign-In...');
                  onAuthChanged?.();
                }}
                className="w-full py-2 rounded bg-white hover:bg-zinc-200 text-zinc-950 font-semibold flex items-center justify-center gap-2 transition"
              >
                Continue with Google
              </button>
            </div>
          )}
          {authMsg && <div className="text-[#94a3b8]">{authMsg}</div>}
        </div>

        {/* Paper Trading Starting Capital */}
        <div className="space-y-2">
          <label className="block text-[#94a3b8] font-medium">Paper Account Name</label>
          <input value={accName} onChange={(e) => setAccName(e.target.value)} className="w-full bg-[#0c1018] border border-[#2c3548] rounded px-2.5 py-1.5 text-white" />
          <label className="block text-[#94a3b8] font-medium pt-1">Starting Capital (Minimum $1,000 USD)</label>
          <input type="number" min="1000" step="100" value={capital} onChange={(e) => setCapital(e.target.value)} className="w-full bg-[#0c1018] border border-[#2c3548] rounded px-2.5 py-1.5 text-white font-mono" />
          <div className="grid grid-cols-7 gap-1">
            {PRESETS.map((p) => (
              <button key={p} type="button" onClick={() => setCapital(String(p))} className="py-1 rounded bg-[#0c1018] border border-[#242b3a] hover:border-[#2962ff] text-[10px] text-white">
                ${p >= 1000 ? `${p / 1000}k` : p}
              </button>
            ))}
          </div>
          {err && <div className="text-[#f23645]">{err}</div>}
          <button onClick={handleSave} className="w-full py-2 mt-1 rounded bg-[#2962ff] hover:bg-[#1d52e0] text-white font-semibold">
            Apply Capital &amp; Reset Paper Account
          </button>
        </div>

        <div className="border-t border-[#242b3a] pt-3 space-y-1.5">
          <div className="font-semibold text-white">Keyboard Shortcuts</div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[#94a3b8]">
            <div><kbd className="bg-[#0c1018] px-1.5 py-0.5 rounded border border-[#2c3548] text-white">Shift + Down</kbd> Play / Pause</div>
            <div><kbd className="bg-[#0c1018] px-1.5 py-0.5 rounded border border-[#2c3548] text-white">Shift + Right</kbd> Step Forward</div>
            <div><kbd className="bg-[#0c1018] px-1.5 py-0.5 rounded border border-[#2c3548] text-white">Shift + Left</kbd> Step Backward</div>
            <div><kbd className="bg-[#0c1018] px-1.5 py-0.5 rounded border border-[#2c3548] text-white">Home</kbd> Restart Bar Replay</div>
            <div><kbd className="bg-[#0c1018] px-1.5 py-0.5 rounded border border-[#2c3548] text-white">Escape</kbd> Exit Active Tool / Modal</div>
          </div>
        </div>
      </div>
    </div>
  );
};
