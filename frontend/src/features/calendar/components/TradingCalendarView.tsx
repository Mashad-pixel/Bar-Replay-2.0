import { useEffect, useMemo, useState, type FC } from 'react';
import { api } from '../../../services/api/client';
import type { CalendarDay, CalendarFilters, CalendarMonth } from '../../../types/phase3';
import type { InstrumentSpec } from '../../../types/simulator';
import {
  buildMonthGrid,
  fmtMoney,
  fmtPct,
  fmtPrice,
  fmtUnsignedPct,
  fmtUtc,
  pnlTone,
  shiftMonth,
} from '../../phase3/utils/logic';

interface Props {
  instruments: InstrumentSpec[];
}

const TONE: Record<string, string> = {
  pos: 'text-[#26a69a]',
  neg: 'text-[#f23645]',
  flat: 'text-[#8b9bb4]',
  none: 'text-[#5f6b7e]',
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function nowUtc(): { year: number; month: number } {
  const d = new Date();
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export const TradingCalendarView: FC<Props> = ({ instruments }) => {
  const [period, setPeriod] = useState(nowUtc);
  const [instrument, setInstrument] = useState('');
  const [strategy, setStrategy] = useState('');
  const [filters, setFilters] = useState<CalendarFilters>({ instruments: [], strategies: [] });
  const [month, setMonth] = useState<CalendarMonth | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [day, setDay] = useState<CalendarDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.calendarFilters().then(setFilters).catch(() => setFilters({ instruments: [], strategies: [] }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .calendarMonth(period.year, period.month, { instrument: instrument || undefined, strategy: strategy || undefined })
      .then((m) => !cancelled && setMonth(m))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the calendar'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [period, instrument, strategy]);

  useEffect(() => {
    if (!selected) return setDay(null);
    let cancelled = false;
    api
      .calendarDay(selected, { instrument: instrument || undefined, strategy: strategy || undefined })
      .then((d) => !cancelled && setDay(d))
      .catch(() => !cancelled && setDay(null));
    return () => {
      cancelled = true;
    };
  }, [selected, instrument, strategy]);

  const weeks = useMemo(() => buildMonthGrid(period.year, period.month), [period]);
  const monthLabel = new Date(Date.UTC(period.year, period.month - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const s = month?.summary;

  const move = (delta: number) => {
    setSelected(null);
    setPeriod((p) => shiftMonth(p.year, p.month, delta));
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0c0f14] text-[12px] text-[#d1d4dc] overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-[#19202e]">
        <button onClick={() => move(-1)} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">‹</button>
        <div className="min-w-[150px] text-center font-semibold text-white">{monthLabel}</div>
        <button onClick={() => move(1)} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">›</button>
        <button onClick={() => { setSelected(null); setPeriod(nowUtc()); }} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">Today</button>
        <select value={instrument} onChange={(e) => setInstrument(e.target.value)} className="bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1">
          <option value="">All instruments</option>
          {(filters.instruments.length ? filters.instruments : instruments.map((i) => i.symbol)).map((sym) => (
            <option key={sym} value={sym}>{sym}</option>
          ))}
        </select>
        <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1">
          <option value="">All strategies</option>
          {filters.strategies.map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
        {loading && <span className="text-[#7c879b]">Loading…</span>}
      </div>

      {s && (
        <div className="flex flex-wrap gap-4 px-4 py-2 border-b border-[#19202e] text-[#8b9bb4]">
          <span>Realized P&amp;L <b className={TONE[pnlTone(s.net_pnl)]}>{fmtMoney(s.net_pnl)}</b></span>
          <span>Return <b className={TONE[pnlTone(s.return_pct)]}>{fmtPct(s.return_pct)}</b></span>
          <span>Trades <b className="text-white">{s.trades}</b></span>
          <span>Win rate <b className="text-white">{fmtUnsignedPct(s.win_rate_pct)}</b></span>
          <span>Trading days <b className="text-white">{s.trading_days}</b></span>
          <span>Worst daily drawdown <b className="text-[#f23645]">{s.max_daily_drawdown_pct === null ? '—' : `−${s.max_daily_drawdown_pct.toFixed(2)}%`}</b></span>
          {s.best_day && <span>Best day <b className="text-[#26a69a]">{s.best_day.date.slice(5)} {fmtMoney(s.best_day.net_pnl)}</b></span>}
          {s.worst_day && <span>Worst day <b className="text-[#f23645]">{s.worst_day.date.slice(5)} {fmtMoney(s.worst_day.net_pnl)}</b></span>}
        </div>
      )}

      {error && <div className="mx-4 mt-3 rounded border border-[#5c1f25] bg-[#1a0b0d] px-3 py-2 text-[#f23645]">{error}</div>}

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-4 p-4 overflow-auto">
        <div className="flex-1 min-w-0">
          <div className="grid grid-cols-7 gap-1 mb-1 text-[10px] uppercase tracking-wider text-[#5f6b7e]">
            {WEEKDAYS.map((w) => (
              <div key={w} className="text-center">{w}</div>
            ))}
          </div>
          <div className="flex flex-col gap-1">
            {weeks.map((week, wi) => (
              <div key={wi} className="grid grid-cols-7 gap-1">
                {week.map((date, di) => {
                  if (!date) return <div key={di} className="min-h-[64px]" />;
                  const stats = month?.days[date];
                  const isSel = selected === date;
                  return (
                    <button
                      key={date}
                      onClick={() => setSelected(isSel ? null : date)}
                      className={`min-h-[64px] rounded border p-1.5 text-left flex flex-col justify-between ${
                        isSel ? 'border-[#5b8cff] bg-[#111a2e]' : 'border-[#19202e] bg-[#0b0e14] hover:border-[#2a3344]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] text-[#5f6b7e]">
                        <span>{Number(date.slice(8))}</span>
                        {stats && <span>{stats.trades}t</span>}
                      </div>
                      {stats ? (
                        <>
                          <div className={`font-semibold ${TONE[pnlTone(stats.net_pnl)]}`}>{fmtMoney(stats.net_pnl, 0)}</div>
                          <div className="text-[10px] text-[#7c879b]">{fmtPct(stats.return_pct)} · W {fmtUnsignedPct(stats.win_rate_pct, 0)}</div>
                        </>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {month && month.summary.trades === 0 && (
            <div className="mt-4 text-[#7c879b]">
              No closed trades in this month for the current filters. Open positions are not counted until they close.
            </div>
          )}
          <div className="mt-3 text-[11px] text-[#5f6b7e]">
            Realized P&amp;L only. Days are UTC. Return and drawdown are measured against the account&apos;s equity at the start of each day.
          </div>
        </div>

        <div className="lg:w-[420px] shrink-0 rounded border border-[#19202e] bg-[#0b0e14] p-3 flex flex-col gap-3">
          {!selected && <div className="text-[#7c879b]">Select a day to see its trades and performance.</div>}
          {selected && !day && <div className="text-[#7c879b]">Loading {selected}…</div>}
          {selected && day && (
            <>
              <div className="flex items-center justify-between">
                <div className="font-semibold text-white">{day.date} (UTC)</div>
                <button onClick={() => setSelected(null)} className="text-[#7c879b] hover:text-white">Close</button>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                <span className="text-[#7c879b]">Net P&amp;L</span><span className={TONE[pnlTone(day.stats.net_pnl)]}>{fmtMoney(day.stats.net_pnl)}</span>
                <span className="text-[#7c879b]">Return</span><span>{fmtPct(day.stats.return_pct)}</span>
                <span className="text-[#7c879b]">Trades</span><span>{day.stats.trades}</span>
                <span className="text-[#7c879b]">Winning / losing</span><span>{day.stats.wins} / {day.stats.losses}{day.stats.breakeven ? ` / ${day.stats.breakeven} flat` : ''}</span>
                <span className="text-[#7c879b]">Win rate</span><span>{fmtUnsignedPct(day.stats.win_rate_pct)}</span>
                <span className="text-[#7c879b]">Drawdown</span><span className="text-[#f23645]">{day.stats.drawdown_pct === null ? '—' : `−${day.stats.drawdown_pct.toFixed(2)}%`}</span>
                <span className="text-[#7c879b]">Start equity</span><span>{fmtPrice(day.stats.start_equity)}</span>
              </div>
              <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Trades</div>
              {day.trades.length === 0 && <div className="text-[#7c879b]">No closed trades on this day.</div>}
              <div className="flex flex-col gap-2">
                {day.trades.map((t) => (
                  <div key={t.trade_id} className="rounded border border-[#19202e] p-2">
                    <div className="flex justify-between">
                      <span className="font-semibold text-white">{t.instrument} {t.direction}</span>
                      <span className={TONE[pnlTone(t.net_pnl)]}>{fmtMoney(t.net_pnl)}</span>
                    </div>
                    <div className="text-[#7c879b]">{fmtUtc(t.exit_timestamp)} · {t.strategy} · {t.closing_reason}</div>
                    <div className="text-[#7c879b]">{fmtPrice(t.entry_price)} → {fmtPrice(t.exit_price)}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
