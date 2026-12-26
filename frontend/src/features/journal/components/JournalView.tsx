import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  Download,
  FileText,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { api } from '../../../services/api/client';
import { AnalyticsPayload, OpenPosition, TradeRecord } from '../../../types/simulator';

interface Props {
  trades: TradeRecord[];
  positions?: OpenPosition[];
  analytics?: AnalyticsPayload;
  notes: any[];
  activeSymbol: string;
  activeSessionId?: string;
  activeReplayTs?: number;
  onSaveNote: (note: {
    session_id?: string;
    instrument: string;
    strategy_name: string;
    replay_ts?: number;
    observations: string;
    mistakes: string;
    lessons: string;
  }) => Promise<void>;
  onJumpToTimestamp: (symbol: string, ts: number) => void;
}

export const JournalView: React.FC<Props> = ({
  trades,
  positions = [],
  analytics,
  notes,
  activeSymbol,
  activeSessionId,
  activeReplayTs,
  onSaveNote,
  onJumpToTimestamp,
}) => {
  const [filterDir, setFilterDir] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
  const [filterOutcome, setFilterOutcome] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');
  const [strategy, setStrategy] = useState('');
  const [obs, setObs] = useState('');
  const [lessons, setLessons] = useState('');

  const filtered = useMemo(
    () =>
      trades.filter((t) => {
        if (filterDir !== 'ALL' && t.direction !== filterDir) return false;
        if (filterOutcome === 'WIN' && t.net_pnl <= 0) return false;
        if (filterOutcome === 'LOSS' && t.net_pnl > 0) return false;
        return true;
      }),
    [trades, filterDir, filterOutcome]
  );

  const acc = analytics?.account;
  const qual = analytics?.quality;
  const risk = analytics?.risk;
  const curve = analytics?.visual?.balance_curve || [];

  const renderEquityCurve = () => {
    if (curve.length < 2) {
      return (
        <div className="h-[116px] flex items-center justify-center rounded-xl border border-dashed border-[#1e2a40] bg-[#090d16] text-xs text-[#7c8da6]">
          Complete at least 1 closed trade to plot your realized equity curve.
        </div>
      );
    }
    const w = 640;
    const h = 116;
    const vals = curve.map((c) => c.balance);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(1, maxV - minV);
    const coords = curve.map((c, idx) => {
      const x = (idx / (curve.length - 1)) * (w - 24) + 12;
      const y = h - 14 - ((c.balance - minV) / span) * (h - 28);
      return [x, y] as const;
    });
    const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const area = `${line} L${coords[coords.length - 1][0].toFixed(1)},${h - 2} L${coords[0][0].toFixed(1)},${h - 2} Z`;
    const up = vals[vals.length - 1] >= vals[0];
    const stroke = up ? '#10b981' : '#f43f5e';

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[116px] rounded-xl bg-[#090d16] border border-[#192336]">
        <defs>
          <linearGradient id="journalEqGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#journalEqGrad)" />
        <path d={line} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#080c14] text-[#e2e8f0] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3 rounded-2xl border border-[#1c2638] bg-gradient-to-r from-[#0e1626] via-[#0c1320] to-[#0f172a] p-5 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <BookOpen size={19} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">Trade Journal &amp; Playbook</h1>
              <p className="text-xs text-[#8b9bb4] mt-0.5">
                Live open positions, historical execution ledger, equity curve, and bar-linked strategy notes
              </p>
            </div>
          </div>

          <button
            onClick={() => api.exportTradesCsv()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-300 text-xs font-semibold transition"
          >
            <Download size={14} /> Export Ledger CSV
          </button>
        </div>

        {/* Performance KPI Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            {
              label: 'Account Balance',
              val: `$${(acc?.current_balance ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
              sub: `Start $${(acc?.initial_capital ?? 100000).toLocaleString()}`,
              tone: 'text-white',
            },
            {
              label: 'Live Equity',
              val: `$${(acc?.current_equity ?? 100000).toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
              sub: `Unrealized ${(acc?.unrealized_pnl ?? 0) >= 0 ? '+' : ''}$${(acc?.unrealized_pnl ?? 0).toFixed(2)}`,
              tone: (acc?.unrealized_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400',
            },
            {
              label: 'Net Return',
              val: `${(acc?.return_percentage ?? 0) >= 0 ? '+' : ''}${(acc?.return_percentage ?? 0).toFixed(2)}%`,
              sub: `${(acc?.net_pnl ?? 0) >= 0 ? '+' : ''}$${(acc?.net_pnl ?? 0).toFixed(2)} net`,
              tone: (acc?.return_percentage ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400',
            },
            {
              label: 'Win Rate',
              val: `${qual?.win_rate_pct ?? 0}%`,
              sub: `${qual?.winning_trades ?? 0}W / ${qual?.losing_trades ?? 0}L`,
              tone: 'text-cyan-300',
            },
            {
              label: 'Profit Factor',
              val: String(qual?.profit_factor ?? 0),
              sub: `${qual?.total_trades ?? trades.length} closed trades`,
              tone: 'text-white',
            },
            {
              label: 'Max Drawdown',
              val: `${risk?.max_drawdown_pct ?? 0}%`,
              sub: `$${(risk?.max_drawdown_usd ?? 0).toLocaleString()}`,
              tone: 'text-amber-300',
            },
          ].map((k) => (
            <div key={k.label} className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-3.5 shadow">
              <div className="text-[10.5px] uppercase tracking-wider text-[#7c8da6] font-semibold">{k.label}</div>
              <div className={`font-mono font-bold text-base mt-1 tabular-nums ${k.tone}`}>{k.val}</div>
              <div className="text-[10.5px] font-mono text-[#64748b] mt-0.5 truncate">{k.sub}</div>
            </div>
          ))}
        </div>

        {/* Live Open Positions Strip (if user currently has open trades!) */}
        {positions.length > 0 && (
          <div className="rounded-2xl border border-emerald-500/30 bg-[#0d1624] p-4 shadow-lg space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Activity size={14} className="text-emerald-400" />
                <span>Active Open Positions ({positions.length})</span>
              </div>
              <span className="text-[11px] font-mono text-emerald-300">Live Mark-to-Market</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {positions.map((p) => (
                <div
                  key={p.position_id}
                  className="flex items-center justify-between rounded-xl bg-[#090e18] border border-[#1c283d] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          p.direction === 'LONG'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {p.direction}
                      </span>
                      <span className="font-bold text-white">{p.symbol}</span>
                      <span className="font-mono text-[#8b9bb4]">
                        {p.lots.toFixed(2)} lots · {p.leverage}x
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#7c8da6] mt-0.5">
                      Entry {p.entry_price} → Mark {p.mark_price}
                    </div>
                  </div>
                  <div
                    className={`font-mono text-sm font-bold tabular-nums ${
                      p.unrealized_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {p.unrealized_pnl >= 0 ? '+' : ''}${p.unrealized_pnl.toFixed(2)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Equity Curve Card */}
        <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 shadow-lg space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs uppercase tracking-wider font-bold text-[#8b9bb4] flex items-center gap-1.5">
              <Award size={14} className="text-cyan-400" />
              <span>Realized Balance Curve</span>
            </h2>
            <span className="text-[11px] font-mono text-[#7c8da6]">{curve.length} data points</span>
          </div>
          {renderEquityCurve()}
        </div>

        {/* Executed Trade History Table */}
        <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 shadow-lg space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white">Executed Trade History ({filtered.length})</h2>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl bg-[#090d16] border border-[#1b2436] p-0.5 text-[11px]">
                {(['ALL', 'LONG', 'SHORT'] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setFilterDir(d)}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                      filterDir === d ? 'bg-[#2962ff] text-white' : 'text-[#8b9bb4] hover:text-white'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-xl bg-[#090d16] border border-[#1b2436] p-0.5 text-[11px]">
                {(['ALL', 'WIN', 'LOSS'] as const).map((o) => (
                  <button
                    key={o}
                    onClick={() => setFilterOutcome(o)}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                      filterOutcome === o ? 'bg-[#1d283d] text-white' : 'text-[#8b9bb4] hover:text-white'
                    }`}
                  >
                    {o === 'ALL' ? 'All' : o === 'WIN' ? 'Winners' : 'Losers'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
              <thead>
                <tr className="text-[10.5px] uppercase tracking-wider text-[#73849e] border-b border-[#1b2436]">
                  <th className="py-2.5 px-2.5">Date</th>
                  <th className="py-2.5 px-2.5">Instrument</th>
                  <th className="py-2.5 px-2.5">Side</th>
                  <th className="py-2.5 px-2.5">Entry → Exit</th>
                  <th className="py-2.5 px-2.5">Lots / Lev</th>
                  <th className="py-2.5 px-2.5">Fees</th>
                  <th className="py-2.5 px-2.5">Net P&amp;L</th>
                  <th className="py-2.5 px-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#151e30]">
                {filtered.map((t) => (
                  <tr key={t.trade_id} className="hover:bg-[#131c2e]/70 transition">
                    <td className="py-2.5 px-2.5 font-mono text-[#94a3b8]">{t.replay_date}</td>
                    <td className="py-2.5 px-2.5 font-bold text-white">{t.instrument}</td>
                    <td className="py-2.5 px-2.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          t.direction === 'LONG'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                        }`}
                      >
                        {t.direction === 'LONG' ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                        {t.direction}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 font-mono text-[#cbd5e1] tabular-nums">
                      {t.entry_price} → {t.exit_price}
                    </td>
                    <td className="py-2.5 px-2.5 font-mono text-[#94a3b8]">
                      {Number(t.lot_size ?? 0).toFixed(2)} · {t.leverage}x
                    </td>
                    <td className="py-2.5 px-2.5 font-mono text-[#64748b] tabular-nums">
                      -${(t.opening_fees + t.closing_fees).toFixed(2)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 font-mono font-bold tabular-nums ${
                        t.net_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {t.net_pnl >= 0 ? '+' : ''}${t.net_pnl.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-2.5">
                      <span className="px-2 py-0.5 rounded bg-[#162033] text-[#94a3b8] text-[10.5px] font-mono">
                        {t.closing_reason}
                      </span>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#7c8da6]">
                      No closed trades match this filter yet. Place orders on the Live or Replay chart to build your ledger.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Strategy Notes & Replay Timestamp Bookmarks */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 shadow-lg space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <FileText size={15} className="text-cyan-400" />
              <span>Add Strategy Note ({activeSymbol})</span>
            </h2>
            <input
              placeholder="Setup / Strategy Name (e.g., London Breakout, VWAP Reclaim)"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value)}
              className="w-full bg-[#080c14] border border-[#222e45] rounded-xl px-3 py-2 text-xs text-white placeholder-[#64748b] outline-none focus:border-cyan-400/70"
            />
            <textarea
              rows={3}
              placeholder="Market structure & price action observations…"
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              className="w-full bg-[#080c14] border border-[#222e45] rounded-xl px-3 py-2 text-xs text-white placeholder-[#64748b] outline-none focus:border-cyan-400/70"
            />
            <input
              placeholder="Key takeaway / execution lesson"
              value={lessons}
              onChange={(e) => setLessons(e.target.value)}
              className="w-full bg-[#080c14] border border-[#222e45] rounded-xl px-3 py-2 text-xs text-white placeholder-[#64748b] outline-none focus:border-cyan-400/70"
            />
            <button
              onClick={async () => {
                if (!obs.trim()) return;
                await onSaveNote({
                  session_id: activeSessionId,
                  instrument: activeSymbol,
                  strategy_name: strategy,
                  replay_ts: activeReplayTs,
                  observations: obs,
                  mistakes: '',
                  lessons,
                });
                setStrategy('');
                setObs('');
                setLessons('');
              }}
              className="px-4 py-2 rounded-xl bg-[#2962ff] hover:bg-[#1e53e5] text-white text-xs font-semibold transition"
            >
              Save Strategy Note
            </button>
          </div>

          <div className="rounded-2xl border border-[#1c2638] bg-[#0e1421] p-4 shadow-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Saved Playbook Notes ({notes.length})</h2>
              <span className="text-[11px] text-[#7c8da6]">Click Jump to revisit candle</span>
            </div>
            <div className="space-y-2.5 max-h-[250px] overflow-y-auto pr-1">
              {notes.map((n) => (
                <div
                  key={n.note_id}
                  className="rounded-xl bg-[#090d16] border border-[#182235] p-3.5 flex justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="font-bold text-white">{n.strategy_name || n.instrument}</div>
                    <div className="text-[#94a3b8] leading-relaxed">{n.observations}</div>
                    {n.lessons && (
                      <div className="text-emerald-400 font-medium">Lesson: {n.lessons}</div>
                    )}
                  </div>
                  {n.replay_ts && (
                    <button
                      onClick={() => onJumpToTimestamp(n.instrument, n.replay_ts)}
                      className="shrink-0 self-start px-3 py-1 rounded-lg bg-[#182338] hover:bg-[#2962ff] border border-[#273654] text-white text-[11px] font-semibold transition"
                    >
                      Jump →
                    </button>
                  )}
                </div>
              ))}
              {notes.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#1e2a40] py-8 text-center text-xs text-[#7c8da6]">
                  No strategy notes saved yet. Record observations during Live or Replay sessions to build your playbook.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
