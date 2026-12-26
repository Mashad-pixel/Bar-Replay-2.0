import React, { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Download, Upload, Trash2, ArrowLeftRight } from 'lucide-react';
import { api } from '../../services/api/client';
import { AnalyticsPayload, InstrumentSpec, OpenPosition, PendingOrder, TradeRecord } from '../../types/simulator';
import { RiskAttributionPanel } from '../../features/risk/components/RiskAttributionPanel';
import { RiskAlertsPanel } from '../../features/risk/components/RiskAlertsPanel';
import { MonteCarloPanel } from '../../features/risk/components/MonteCarloPanel';

export type DockTab = 'positions' | 'orders' | 'journal' | 'analytics' | 'data' | 'sessions' | 'notes' | 'alerts' | 'volume' | 'indicators';

interface Props {
  open: boolean;
  tab: DockTab;
  // Phase 3 panels: extra tabs appended to the bar, and the content rendered for each.
  extraTabs?: { id: DockTab; label: string }[];
  extraPanels?: Partial<Record<DockTab, ReactNode>>;
  positions: OpenPosition[];
  pendingOrders: PendingOrder[];
  trades: TradeRecord[];
  analytics?: AnalyticsPayload;
  instruments: InstrumentSpec[];
  sessions: { session_id: string; name: string; symbol: string; current_ts: number; updated_at: string }[];
  notes: any[];
  activeSymbol: string;
  activeSessionId?: string;
  activeReplayTs?: number;
  onToggleOpen: () => void;
  onSelectTab: (t: DockTab) => void;
  onModifyPosition: (id: string, body: any) => void;
  onReversePosition: (id: string) => void;
  onClosePosition: (id: string, fraction: number) => void;
  onModifyOrder: (id: string, body: any) => void;
  onCancelOrder: (id: string) => void;
  onImportFile: (symbol: string, file: File, incremental: boolean) => Promise<void>;
  onRestoreSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onSaveNote: (note: any) => Promise<void>;
  onJumpToTimestamp: (symbol: string, ts: number) => void;
}

export const BottomWorkspaceDock: React.FC<Props> = ({
  open,
  extraTabs = [],
  extraPanels = {},
  tab,
  positions,
  pendingOrders,
  trades,
  analytics,
  instruments,
  sessions,
  notes,
  activeSymbol,
  activeSessionId,
  activeReplayTs,
  onToggleOpen,
  onSelectTab,
  onModifyPosition,
  onReversePosition,
  onClosePosition,
  onModifyOrder,
  onCancelOrder,
  onImportFile,
  onRestoreSession,
  onDeleteSession,
  onSaveNote,
  onJumpToTimestamp,
}) => {
  const [filterDir, setFilterDir] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
  const [filterRes, setFilterRes] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');
  const [incrementalImport, setIncrementalImport] = useState(false);
  const [noteStrategy, setNoteStrategy] = useState('');
  const [noteObs, setNoteObs] = useState('');
  const [noteLessons, setNoteLessons] = useState('');

  const filteredTrades = trades.filter((t) => {
    if (filterDir !== 'ALL' && t.direction !== filterDir) return false;
    if (filterRes === 'WIN' && t.net_pnl <= 0) return false;
    if (filterRes === 'LOSS' && t.net_pnl > 0) return false;
    return true;
  });

  const tabs: { id: DockTab; label: string }[] = [
    { id: 'positions', label: `Positions (${positions.length})` },
    { id: 'orders', label: `Orders (${pendingOrders.length})` },
    { id: 'journal', label: `Trade History (${trades.length})` },
    { id: 'analytics', label: 'Analytics' },
    { id: 'data', label: 'Historical Data' },
    { id: 'sessions', label: `Saved Sessions (${sessions.length})` },
    { id: 'notes', label: `Notes (${notes.length})` },
    ...extraTabs,
  ];

  // Equity curve SVG path builder
  const renderEquitySvg = () => {
    const curve = analytics?.visual.balance_curve || [];
    if (curve.length < 2) return <div className="text-[#738299] text-[11px] py-4 text-center">Complete at least 1 trade to render equity curve.</div>;
    const w = 420, h = 92;
    const vals = curve.map((c) => c.balance);
    const minV = Math.min(...vals), maxV = Math.max(...vals);
    const span = Math.max(1, maxV - minV);
    const pts = curve
      .map((c, i) => `${((i / (curve.length - 1)) * (w - 16) + 8).toFixed(1)},${(h - 10 - ((c.balance - minV) / span) * (h - 20)).toFixed(1)}`)
      .join(' ');
    const lastUp = vals[vals.length - 1] >= vals[0];
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[96px] bg-[#0c1018] border border-[#242b3a] rounded">
        <polyline fill="none" stroke={lastUp ? '#089981' : '#f23645'} strokeWidth="2" points={pts} />
      </svg>
    );
  };

  return (
    <footer className={`${open ? 'h-[248px]' : 'h-[34px]'} shrink-0 bg-[#131823] border-t border-[#242b3a] flex flex-col text-xs transition-all`}>
      <div className="flex items-center justify-between px-2.5 h-[34px] shrink-0 border-b border-[#242b3a]">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => onSelectTab(t.id)}
              className={`px-2.5 py-1.5 font-medium whitespace-nowrap border-b-2 transition ${
                open && tab === t.id ? 'border-[#2962ff] text-white' : 'border-transparent text-[#8b9bb4] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {open && tab === 'journal' && (
            <button onClick={() => api.exportTradesCsv()} className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#089981] text-white font-semibold hover:opacity-90">
              <Download size={12} /> CSV
            </button>
          )}
          <button onClick={onToggleOpen} className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#1b2232] hover:bg-[#252e42] text-[#cbd5e1]">
            {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            <span className="hidden sm:inline">{open ? 'Collapse' : 'Expand'}</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="flex-1 overflow-auto p-2.5">
          {tab === 'positions' && analytics?.account && (
            <div className="grid grid-cols-4 gap-2 mb-2.5">
              {[
                { label: 'Account Balance', value: analytics.account.current_balance, tone: '' },
                { label: 'Unrealized P&L', value: analytics.account.unrealized_pnl, tone: 'pnl' },
                { label: 'Equity', value: analytics.account.current_equity, tone: '' },
                { label: 'Net P&L', value: analytics.account.net_pnl, tone: 'pnl' },
              ].map((c) => (
                <div key={c.label} className="rounded-lg border border-[#242b3a] bg-[#0c1018] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#738299]">{c.label}</div>
                  <div className={`font-mono text-[13px] font-semibold ${c.tone === 'pnl' ? (c.value >= 0 ? 'text-[#089981]' : 'text-[#f23645]') : 'text-white'}`}>
                    {c.value >= 0 && c.tone === 'pnl' ? '+' : ''}${Number(c.value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
              ))}
            </div>
          )}
          {tab === 'positions' && (
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead className="text-[11px] text-[#738299] border-b border-[#242b3a]">
                <tr>
                  <th className="py-1 px-2">Instrument</th>
                  <th className="py-1 px-2">Side</th>
                  <th className="py-1 px-2">Lots</th>
                  <th className="py-1 px-2">Units</th>
                  <th className="py-1 px-2">Entry</th>
                  <th className="py-1 px-2">Mark</th>
                  <th className="py-1 px-2">Lev / Mode</th>
                  <th className="py-1 px-2">SL / TP</th>
                  <th className="py-1 px-2">Sim. Liq</th>
                  <th className="py-1 px-2">Unrealized P&amp;L</th>
                  <th className="py-1 px-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => (
                  <tr key={p.position_id} className="border-b border-[#1c2333] hover:bg-[#19202e]">
                    <td className="py-1.5 px-2 font-semibold text-white">{p.symbol}</td>
                    <td className={`py-1.5 px-2 font-bold ${p.direction === 'LONG' ? 'text-[#089981]' : 'text-[#f23645]'}`}>{p.direction}</td>
                    <td className="py-1.5 px-2 font-mono text-white">{p.lots.toFixed(4)}</td>
                    <td className="py-1.5 px-2 font-mono text-[#cbd5e1]">{p.base_units.toFixed(2)}</td>
                    <td className="py-1.5 px-2 font-mono">{p.entry_price}</td>
                    <td className="py-1.5 px-2 font-mono">{p.mark_price}</td>
                    <td className="py-1.5 px-2 font-mono">{p.leverage}x ({p.margin_mode})</td>
                    <td className="py-1.5 px-2 font-mono">{p.stop_loss ?? '--'} / {p.take_profit ?? '--'}</td>
                    <td className="py-1.5 px-2 font-mono text-[#f59e0b]">{p.liquidation_price !== null ? p.liquidation_price : 'Not reachable'}</td>
                    <td className={`py-1.5 px-2 font-mono font-bold ${p.unrealized_pnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                      {p.unrealized_pnl >= 0 ? '+' : ''}${p.unrealized_pnl.toFixed(2)}
                    </td>
                    <td className="py-1.5 px-2 text-right space-x-1">
                      <button onClick={() => onModifyPosition(p.position_id, { breakeven: true })} className="px-2 py-0.5 rounded bg-[#232b3b] hover:bg-[#2f394e] text-white">BE</button>
                      <button onClick={() => onReversePosition(p.position_id)} className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-[#232b3b] hover:bg-[#2f394e] text-white" title="Reverse Position">
                        <ArrowLeftRight size={11} /> Rev
                      </button>
                      <button onClick={() => onClosePosition(p.position_id, 0.5)} className="px-2 py-0.5 rounded bg-[#232b3b] hover:bg-[#2f394e] text-white">50%</button>
                      <button onClick={() => onClosePosition(p.position_id, 1.0)} className="px-2 py-0.5 rounded bg-[#f23645] hover:bg-[#d92d3b] text-white font-semibold">Close</button>
                    </td>
                  </tr>
                ))}
                {positions.length === 0 && (
                  <tr><td colSpan={11} className="py-8 text-center text-[#738299]">No open positions. Use Buy / Sell in the compact toolbar or open the Order Ticket.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {tab === 'orders' && (
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead className="text-[11px] text-[#738299] border-b border-[#242b3a]">
                <tr>
                  <th className="py-1 px-2">Instrument</th>
                  <th className="py-1 px-2">Type</th>
                  <th className="py-1 px-2">Side</th>
                  <th className="py-1 px-2">Trigger</th>
                  <th className="py-1 px-2">SL / TP</th>
                  <th className="py-1 px-2">Size / Lev</th>
                  <th className="py-1 px-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pendingOrders.map((o) => (
                  <tr key={o.order_id} className="border-b border-[#1c2333]">
                    <td className="py-1.5 px-2 font-semibold text-white">{o.symbol}</td>
                    <td className="py-1.5 px-2">{o.order_type}</td>
                    <td className={`py-1.5 px-2 font-bold ${o.direction === 'LONG' ? 'text-[#089981]' : 'text-[#f23645]'}`}>{o.direction}</td>
                    <td className="py-1.5 px-2 font-mono">{o.trigger_price}{o.limit_price ? ` / ${o.limit_price}` : ''}</td>
                    <td className="py-1.5 px-2 font-mono">{o.stop_loss ?? '--'} / {o.take_profit ?? '--'}</td>
                    <td className="py-1.5 px-2 font-mono">{o.size_value} ({o.sizing_mode}) · {o.leverage}x</td>
                    <td className="py-1.5 px-2 text-right space-x-1">
                      <button
                        onClick={() => {
                          const np = window.prompt('New Trigger Price:', String(o.trigger_price));
                          if (np && Number(np) > 0) onModifyOrder(o.order_id, { trigger_price: Number(np) });
                        }}
                        className="px-2 py-0.5 rounded bg-[#232b3b] text-white"
                      >
                        Edit Price
                      </button>
                      <button onClick={() => onCancelOrder(o.order_id)} className="px-2 py-0.5 rounded bg-[#f23645]/20 text-[#f23645] font-semibold">Cancel</button>
                    </td>
                  </tr>
                ))}
                {pendingOrders.length === 0 && (
                  <tr><td colSpan={7} className="py-8 text-center text-[#738299]">No pending Limit, Stop, or Stop-Limit orders.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {tab === 'journal' && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <select value={filterDir} onChange={(e) => setFilterDir(e.target.value as any)} className="bg-[#0c1018] border border-[#2c3548] rounded px-2 py-0.5 text-white">
                  <option value="ALL">All Directions</option>
                  <option value="LONG">LONG</option>
                  <option value="SHORT">SHORT</option>
                </select>
                <select value={filterRes} onChange={(e) => setFilterRes(e.target.value as any)} className="bg-[#0c1018] border border-[#2c3548] rounded px-2 py-0.5 text-white">
                  <option value="ALL">All Outcomes</option>
                  <option value="WIN">Winners</option>
                  <option value="LOSS">Losers</option>
                </select>
              </div>
              <table className="w-full text-left border-collapse whitespace-nowrap">
                <thead className="text-[11px] text-[#738299] border-b border-[#242b3a]">
                  <tr>
                    <th className="py-1 px-2">Date</th>
                    <th className="py-1 px-2">Instrument</th>
                    <th className="py-1 px-2">Side</th>
                    <th className="py-1 px-2">Type</th>
                    <th className="py-1 px-2">Entry -&gt; Exit</th>
                    <th className="py-1 px-2">Lev / Margin</th>
                    <th className="py-1 px-2">Gross P&amp;L</th>
                    <th className="py-1 px-2">Fees</th>
                    <th className="py-1 px-2">Net P&amp;L</th>
                    <th className="py-1 px-2">Duration</th>
                    <th className="py-1 px-2">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrades.map((t) => (
                    <tr key={t.trade_id} className="border-b border-[#1c2333]">
                      <td className="py-1 px-2">{t.replay_date}</td>
                      <td className="py-1 px-2 font-semibold text-white">{t.instrument}</td>
                      <td className={`py-1 px-2 font-bold ${t.direction === 'LONG' ? 'text-[#089981]' : 'text-[#f23645]'}`}>{t.direction}</td>
                      <td className="py-1 px-2">{t.order_type}</td>
                      <td className="py-1 px-2 font-mono">{t.entry_price} -&gt; {t.exit_price}</td>
                      <td className="py-1 px-2 font-mono">{t.leverage}x / ${t.margin_used.toFixed(2)}</td>
                      <td className="py-1 px-2 font-mono">${t.gross_pnl.toFixed(2)}</td>
                      <td className="py-1 px-2 font-mono text-[#738299]">-${(t.opening_fees + t.closing_fees).toFixed(2)}</td>
                      <td className={`py-1 px-2 font-mono font-bold ${t.net_pnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>{t.net_pnl >= 0 ? '+' : ''}${t.net_pnl.toFixed(2)}</td>
                      <td className="py-1 px-2 font-mono">{Math.round(t.trade_duration / 60)}m</td>
                      <td className="py-1 px-2 text-[10px]">{t.closing_reason}</td>
                    </tr>
                  ))}
                  {filteredTrades.length === 0 && (
                    <tr><td colSpan={11} className="py-8 text-center text-[#738299]">No completed trades recorded.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'analytics' && analytics && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ['Starting Balance', `$${analytics.account.initial_capital.toLocaleString()}`],
                  ['Current Balance', `$${analytics.account.current_balance.toLocaleString()}`],
                  ['Account Equity', `$${analytics.account.current_equity.toLocaleString()}`],
                  ['Return', `${analytics.account.return_percentage >= 0 ? '+' : ''}${analytics.account.return_percentage}%`],
                  ['Win Rate', `${analytics.quality.win_rate_pct}% (${analytics.quality.winning_trades}W/${analytics.quality.losing_trades}L)`],
                  ['Profit Factor', String(analytics.quality.profit_factor)],
                  ['Avg Win / Loss', `$${analytics.profitability.average_winning_trade} / $${analytics.profitability.average_losing_trade}`],
                  ['Max Drawdown', `$${analytics.risk.max_drawdown_usd} (${analytics.risk.max_drawdown_pct}%)`],
                  ['Total Fees', `$${analytics.account.total_trading_fees}`],
                  ['Total Trades', String(analytics.quality.total_trades)],
                  ['Margin Level', analytics.account.margin_level_pct ? `${analytics.account.margin_level_pct}%` : 'N/A'],
                  ['Liquidations', String(analytics.risk.liquidation_count)],
                ].map(([k, v]) => (
                  <div key={k} className="bg-[#0c1018] border border-[#242b3a] rounded p-2">
                    <div className="text-[10px] text-[#738299]">{k}</div>
                    <div className="font-mono font-bold text-white mt-0.5">{v}</div>
                  </div>
                ))}
              </div>
              <div>
                <div className="text-[11px] font-semibold text-[#94a3b8] mb-1">Realized Balance Curve</div>
                {renderEquitySvg()}
              </div>
              <div className="lg:col-span-3 border-t border-[#242b3a] pt-3">
                <RiskAttributionPanel replayTs={activeReplayTs} />
              </div>
              <div className="lg:col-span-1 border-t border-[#242b3a] pt-3">
                <RiskAlertsPanel replayTs={activeReplayTs} />
              </div>
              <div className="lg:col-span-2 border-t border-[#242b3a] pt-3">
                <MonteCarloPanel />
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-[#94a3b8]">Import local historical CSV or Parquet files per instrument (missing data is never fabricated).</span>
                <label className="flex items-center gap-1.5 text-[#cbd5e1]">
                  <input type="checkbox" checked={incrementalImport} onChange={(e) => setIncrementalImport(e.target.checked)} />
                  Incremental Merge
                </label>
              </div>
              <table className="w-full text-left border-collapse whitespace-nowrap">
                <thead className="text-[11px] text-[#738299] border-b border-[#242b3a]">
                  <tr>
                    <th className="py-1 px-2">Symbol</th>
                    <th className="py-1 px-2">Name</th>
                    <th className="py-1 px-2">Status</th>
                    <th className="py-1 px-2">Bars</th>
                    <th className="py-1 px-2">Resolution</th>
                    <th className="py-1 px-2">Date Range (UTC)</th>
                    <th className="py-1 px-2 text-right">Upload CSV / Parquet</th>
                  </tr>
                </thead>
                <tbody>
                  {instruments.map((inst) => {
                    const av = inst.availability;
                    return (
                      <tr key={inst.symbol} className="border-b border-[#1c2333]">
                        <td className="py-1 px-2 font-bold text-white">{inst.symbol}</td>
                        <td className="py-1 px-2 text-[#94a3b8]">{inst.display_name}</td>
                        <td className={`py-1 px-2 font-semibold ${av?.available ? 'text-[#089981]' : 'text-[#f59e0b]'}`}>
                          {av?.available ? 'Available' : 'Not Loaded'}
                        </td>
                        <td className="py-1 px-2 font-mono">{av?.bar_count?.toLocaleString() ?? 0}</td>
                        <td className="py-1 px-2 font-mono">{av?.detected_resolution_sec ? `${av.detected_resolution_sec}s` : '--'}</td>
                        <td className="py-1 px-2 font-mono text-[11px]">
                          {av?.start_ts && av?.end_ts
                            ? `${new Date(av.start_ts * 1000).toISOString().slice(0, 10)} -> ${new Date(av.end_ts * 1000).toISOString().slice(0, 10)}`
                            : '--'}
                        </td>
                        <td className="py-1 px-2 text-right">
                          <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#232b3b] hover:bg-[#2962ff] text-white cursor-pointer">
                            <Upload size={11} /> Import
                            <input
                              type="file"
                              accept=".csv,.txt,.parquet,.pq"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (f) await onImportFile(inst.symbol, f, incrementalImport);
                              }}
                            />
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'sessions' && (
            <div className="space-y-1.5">
              {sessions.map((s) => (
                <div key={s.session_id} className="flex items-center justify-between bg-[#0c1018] border border-[#242b3a] rounded px-3 py-1.5">
                  <div>
                    <span className="font-semibold text-white">{s.name}</span>
                    <span className="text-[#8b9bb4] ml-2 font-mono">
                      {s.symbol} · {new Date(s.current_ts * 1000).toISOString().replace('T', ' ').slice(0, 16)} UTC
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => onRestoreSession(s.session_id)} className="px-2.5 py-1 rounded bg-[#2962ff] hover:bg-[#1d52e0] text-white font-semibold">
                      Continue Session
                    </button>
                    <button onClick={() => onDeleteSession(s.session_id)} className="p-1 rounded hover:bg-[#f23645]/20 text-[#f23645]" title="Delete Session">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
              {sessions.length === 0 && <div className="py-8 text-center text-[#738299]">No saved replay sessions yet. Click Save in the replay bar.</div>}
            </div>
          )}

          {tab === 'notes' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5 bg-[#0c1018] border border-[#242b3a] rounded p-2.5">
                <div className="font-semibold text-white">Add Bar Replay Note ({activeSymbol})</div>
                <input placeholder="Strategy / Setup Name" value={noteStrategy} onChange={(e) => setNoteStrategy(e.target.value)} className="w-full bg-[#131823] border border-[#2c3548] rounded px-2 py-1 text-white" />
                <textarea rows={2} placeholder="Market observations..." value={noteObs} onChange={(e) => setNoteObs(e.target.value)} className="w-full bg-[#131823] border border-[#2c3548] rounded px-2 py-1 text-white" />
                <input placeholder="Key lesson / takeaway" value={noteLessons} onChange={(e) => setNoteLessons(e.target.value)} className="w-full bg-[#131823] border border-[#2c3548] rounded px-2 py-1 text-white" />
                <button
                  onClick={async () => {
                    if (!noteObs.trim()) return;
                    await onSaveNote({
                      session_id: activeSessionId,
                      instrument: activeSymbol,
                      strategy_name: noteStrategy,
                      replay_ts: activeReplayTs,
                      observations: noteObs,
                      mistakes: '',
                      lessons: noteLessons,
                    });
                    setNoteStrategy('');
                    setNoteObs('');
                    setNoteLessons('');
                  }}
                  className="px-3 py-1 rounded bg-[#2962ff] text-white font-semibold"
                >
                  Save Note at Current Timestamp
                </button>
              </div>
              <div className="space-y-1.5 max-h-[180px] overflow-auto">
                {notes.map((n) => (
                  <div key={n.note_id} className="bg-[#0c1018] border border-[#242b3a] rounded p-2 flex justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white">{n.strategy_name || n.instrument}</div>
                      <div className="text-[#cbd5e1]">{n.observations}</div>
                      {n.lessons && <div className="text-[#089981] text-[11px] mt-0.5">Lesson: {n.lessons}</div>}
                    </div>
                    {n.replay_ts && (
                      <button
                        onClick={() => onJumpToTimestamp(n.instrument, n.replay_ts)}
                        className="shrink-0 self-start px-2 py-0.5 rounded bg-[#232b3b] hover:bg-[#2962ff] text-white text-[10px]"
                      >
                        Jump
                      </button>
                    )}
                  </div>
                ))}
                {notes.length === 0 && <div className="text-[#738299] text-center py-6">No strategy notes recorded yet.</div>}
              </div>
            </div>
          )}
          {tab === 'alerts' && extraPanels.alerts && <div className="p-2">{extraPanels.alerts}</div>}
          {tab === 'volume' && extraPanels.volume && <div className="p-2">{extraPanels.volume}</div>}
          {tab === 'indicators' && extraPanels.indicators && <div className="p-2">{extraPanels.indicators}</div>}
        </div>
      )}
    </footer>
  );
};
