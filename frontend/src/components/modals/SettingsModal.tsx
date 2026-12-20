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
  const [accName, setAccName] = useState('ReplayDesk Account');
  const [err, setErr] = useState<string | null>(null);

  const [authUser, setAuthUser] = useState<{ user_id: string; username: string } | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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
    await onCreateAccount(val, accName.trim() || 'ReplayDesk Account');
    onClose();
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg(null);
    try {
      const res = authMode === 'register' ? await api.authRegister(username, password) : await api.authLogin(username, password);
      setAuthUser({ user_id: res.user_id, username: res.username });
      setUsername('');
      setPassword('');
      setAuthMsg(`Signed in as ${res.username}`);
      onAuthChanged?.();
    } catch (ex) {
      setAuthMsg(ex instanceof Error ? ex.message : 'Authentication failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 text-xs">
      <div className="bg-[#131823] border border-[#2c3548] rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto p-4 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#242b3a] pb-2">
          <h3 className="text-sm font-bold text-white">Account &amp; Simulator Settings</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-[#232b3b] text-[#94a3b8]"><X size={15} /></button>
        </div>

        {/* User Account Isolation (Auth) */}
        <div className="space-y-2 border-b border-[#242b3a] pb-3">
          <div className="font-semibold text-white">User Account (Session Isolation)</div>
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
            <form onSubmit={handleAuth} className="space-y-2">
              <div className="grid grid-cols-2 gap-1 bg-[#0c1018] p-0.5 rounded border border-[#242b3a]">
                <button type="button" onClick={() => setAuthMode('login')} className={`py-1 rounded font-semibold ${authMode === 'login' ? 'bg-[#2962ff] text-white' : 'text-[#8b9bb4]'}`}>Sign In</button>
                <button type="button" onClick={() => setAuthMode('register')} className={`py-1 rounded font-semibold ${authMode === 'register' ? 'bg-[#2962ff] text-white' : 'text-[#8b9bb4]'}`}>Register</button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input required minLength={3} placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} className="bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1.5 text-white" />
                <input required minLength={8} type="password" placeholder="Password (8+ chars)" value={password} onChange={(e) => setPassword(e.target.value)} className="bg-[#0c1018] border border-[#2c3548] rounded px-2 py-1.5 text-white" />
              </div>
              <button type="submit" className="w-full py-1.5 rounded bg-[#089981] hover:bg-[#078570] text-white font-semibold">
                {authMode === 'register' ? 'Create Account & Sign In' : 'Sign In'}
              </button>
            </form>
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
