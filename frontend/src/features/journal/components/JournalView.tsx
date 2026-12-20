import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../../../services/api/client';
import { AnalyticsPayload, TradeRecord } from '../../../types/simulator';

interface Props {
  trades: TradeRecord[];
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
  analytics,
  notes,
  activeSymbol,
  activeSessionId,
  activeReplayTs,
  onSaveNote,
  onJumpToTimestamp,
}) => {
  const [filterDir, setFilterDir] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
  const [strategy, setStrategy] = useState('');
  const [obs, setObs] = useState('');
  const [lessons, setLessons] = useState('');

  const filtered = trades.filter((t) => filterDir === 'ALL' || t.direction === filterDir);
  const acc = analytics?.account;
  const qual = analytics?.quality;
  const risk = analytics?.risk;

  return (
    <div className="flex-1 overflow-y-auto bg-[#f7f8fa] text-[#131722] p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h1 className="text-lg font-bold text-[#131722]">Trade Journal &amp; Notes</h1>
            <p className="text-xs text-[#64748b]">Historical simulation ledger, performance stats, and strategy review</p>
          </div>
          <button
            onClick={() => api.exportTradesCsv()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#089981] text-white text-xs font-semibold hover:opacity-90"
          >
            <Download size={14} /> Export CSV
          </button>
        </div>

        {/* Summary Metrics */}
        {acc && qual && risk && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Current Balance', `$${acc.current_balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}`],
              ['Win Rate', `${qual.win_rate_pct}% (${qual.winning_trades}W / ${qual.losing_trades}L)`],
              ['Profit Factor', String(qual.profit_factor)],
              ['Max Drawdown', `$${risk.max_drawdown_usd} (${risk.max_drawdown_pct}%)`],
            ].map(([label, val]) => (
              <div key={label} className="bg-white border border-gray-200 rounded-2xl p-3.5 shadow-sm">
                <div className="text-[11px] text-[#64748b]">{label}</div>
                <div className="font-mono font-bold text-sm text-[#131722] mt-1">{val}</div>
              </div>
            ))}
          </div>
        )}

        {/* Executed Trade History Table */}
        <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#131722]">Executed Trades ({filtered.length})</h2>
            <select
              value={filterDir}
              onChange={(e) => setFilterDir(e.target.value as any)}
              className="text-xs bg-[#f7f8fa] border border-gray-200 rounded-lg px-2 py-1"
            >
              <option value="ALL">All Sides</option>
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse whitespace-nowrap">
              <thead className="text-[#64748b] border-b border-gray-200">
                <tr>
                  <th className="py-2 px-2">Date</th>
                  <th className="py-2 px-2">Instrument</th>
                  <th className="py-2 px-2">Side</th>
                  <th className="py-2 px-2">Entry -&gt; Exit</th>
                  <th className="py-2 px-2">Leverage</th>
                  <th className="py-2 px-2">Fees</th>
                  <th className="py-2 px-2">Net P&amp;L</th>
                  <th className="py-2 px-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((t) => (
                  <tr key={t.trade_id}>
                    <td className="py-2 px-2 font-mono">{t.replay_date}</td>
                    <td className="py-2 px-2 font-bold">{t.instrument}</td>
                    <td className={`py-2 px-2 font-bold ${t.direction === 'LONG' ? 'text-[#089981]' : 'text-[#f23645]'}`}>{t.direction}</td>
                    <td className="py-2 px-2 font-mono">{t.entry_price} -&gt; {t.exit_price}</td>
                    <td className="py-2 px-2 font-mono">{t.leverage}x</td>
                    <td className="py-2 px-2 font-mono text-[#64748b]">-${(t.opening_fees + t.closing_fees).toFixed(2)}</td>
                    <td className={`py-2 px-2 font-mono font-bold ${t.net_pnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                      {t.net_pnl >= 0 ? '+' : ''}${t.net_pnl.toFixed(2)}
                    </td>
                    <td className="py-2 px-2 text-[11px]">{t.closing_reason}</td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[#64748b]">
                      No trades recorded in this session yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Strategy Notes */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-2.5">
            <h2 className="text-sm font-bold text-[#131722]">Add Strategy Note ({activeSymbol})</h2>
            <input
              placeholder="Setup / Strategy Name"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value)}
              className="w-full bg-[#f7f8fa] border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#2962ff]"
            />
            <textarea
              rows={3}
              placeholder="Price action observations at current replay timestamp..."
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              className="w-full bg-[#f7f8fa] border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#2962ff]"
            />
            <input
              placeholder="Lesson learned"
              value={lessons}
              onChange={(e) => setLessons(e.target.value)}
              className="w-full bg-[#f7f8fa] border border-gray-200 rounded-xl px-3 py-2 text-xs outline-none focus:border-[#2962ff]"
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
              className="px-4 py-2 rounded-xl bg-[#2962ff] text-white text-xs font-semibold hover:bg-[#1e53e5]"
            >
              Save Note
            </button>
          </div>

          <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-2.5">
            <h2 className="text-sm font-bold text-[#131722]">Saved Notes ({notes.length})</h2>
            <div className="space-y-2 max-h-[240px] overflow-y-auto">
              {notes.map((n) => (
                <div key={n.note_id} className="border border-gray-100 rounded-xl p-3 flex justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-[#131722]">{n.strategy_name || n.instrument}</div>
                    <div className="text-[#475569] mt-0.5">{n.observations}</div>
                    {n.lessons && <div className="text-[#089981] mt-1 font-medium">Lesson: {n.lessons}</div>}
                  </div>
                  {n.replay_ts && (
                    <button
                      onClick={() => onJumpToTimestamp(n.instrument, n.replay_ts)}
                      className="shrink-0 self-start px-2.5 py-1 rounded-lg bg-[#131722] text-white text-[11px] font-semibold"
                    >
                      Jump
                    </button>
                  )}
                </div>
              ))}
              {notes.length === 0 && <p className="text-xs text-[#64748b] py-6 text-center">No notes recorded yet.</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
