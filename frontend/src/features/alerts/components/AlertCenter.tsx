import { useCallback, useEffect, useMemo, useState, type FC } from 'react';
import { api } from '../../../services/api/client';
import type { AlertEvent, ConditionType, PriceAlert } from '../../../types/phase3';
import type { InstrumentSpec } from '../../../types/simulator';
import {
  ALERT_CONDITION_SPECS,
  TIMEFRAMES,
  alertValuesFrom,
  buildAlertCondition,
  defaultAlertValues,
  describeAlertCondition,
  fmtPrice,
  fmtUtc,
  monitoringTone,
} from '../../phase3/utils/logic';

interface Props {
  symbol: string;
  timeframe: string;
  instruments: InstrumentSpec[];
  // Events delivered by the latest replay step or live poll. Merged with the stored history.
  liveEvents: AlertEvent[];
}

interface Draft {
  name: string;
  symbol: string;
  timeframe: string;
  type: ConditionType;
  values: Record<string, string>;
  cooldownMin: string;
  expiresHours: string;
  repeat: boolean;
}

const TONE_CLASS: Record<'ok' | 'warn' | 'muted' | 'bad', string> = {
  ok: 'text-[#26a69a] border-[#1d4d46]',
  warn: 'text-[#f0b90b] border-[#5c4a14]',
  muted: 'text-[#7c879b] border-[#2a3344]',
  bad: 'text-[#f23645] border-[#5c1f25]',
};

const CONDITION_TYPES = Object.keys(ALERT_CONDITION_SPECS) as ConditionType[];

function blankDraft(symbol: string, timeframe: string): Draft {
  return {
    name: '',
    symbol,
    timeframe,
    type: 'PRICE_CROSS_ABOVE',
    values: defaultAlertValues('PRICE_CROSS_ABOVE'),
    cooldownMin: '0',
    expiresHours: '',
    repeat: true,
  };
}

function draftFrom(a: PriceAlert): Draft {
  return {
    name: a.name,
    symbol: a.symbol,
    timeframe: a.timeframe,
    type: a.condition.type,
    values: alertValuesFrom(a.condition),
    cooldownMin: String(Math.round(a.cooldown_sec / 60)),
    expiresHours: '',
    repeat: a.repeat_alert,
  };
}

export const AlertCenter: FC<Props> = ({ symbol, timeframe, instruments, liveEvents }) => {
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [history, setHistory] = useState<AlertEvent[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<PriceAlert | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => blankDraft(symbol, timeframe));

  const refresh = useCallback(async () => {
    try {
      const [a, e] = await Promise.all([api.listAlerts(), api.listAlertEvents(50)]);
      setAlerts(a.alerts);
      setUnread(e.unread);
      setHistory(e.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load alerts');
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // A new replay step or live poll may have produced events: pull the stored list again.
  useEffect(() => {
    if (liveEvents.length > 0) refresh();
  }, [liveEvents, refresh]);

  const feed = useMemo(() => {
    const seen = new Map<string, AlertEvent>();
    for (const e of [...liveEvents, ...history]) if (!seen.has(e.event_id)) seen.set(e.event_id, e);
    return [...seen.values()].sort((x, y) => y.created_at - x.created_at || y.bar_time - x.bar_time).slice(0, 50);
  }, [liveEvents, history]);

  const notMonitored = alerts.some((a) => a.status === 'ACTIVE' && a.monitoring.state === 'NOT_MONITORED');

  const openNew = () => {
    setEditing(null);
    setDraft(blankDraft(symbol, timeframe));
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (a: PriceAlert) => {
    setEditing(a);
    setDraft(draftFrom(a));
    setError(null);
    setFormOpen(true);
  };

  const submit = async () => {
    setError(null);
    if (!draft.name.trim()) return setError('Give the alert a name');
    const parsed = buildAlertCondition(draft.type, draft.values);
    if (!parsed.ok) return setError(parsed.error);
    const cooldownMin = Number(draft.cooldownMin || 0);
    if (!Number.isFinite(cooldownMin) || cooldownMin < 0) return setError('Cooldown must be zero or more minutes');
    const expires = draft.expiresHours.trim() === '' ? null : Number(draft.expiresHours);
    if (expires !== null && (!Number.isFinite(expires) || expires <= 0)) return setError('Expiry must be more than zero hours');

    const body = {
      name: draft.name.trim(),
      symbol: draft.symbol,
      timeframe: draft.timeframe,
      condition: parsed.condition,
      cooldown_sec: Math.round(cooldownMin * 60),
      repeat_alert: draft.repeat,
      expires_in_hours: expires,
    };
    setBusy(true);
    try {
      if (editing) {
        await api.updateAlert(editing.id, { ...body, clear_expiry: expires === null && editing.expires_at !== null });
      } else {
        await api.createAlert(body);
      }
      setFormOpen(false);
      setEditing(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save alert');
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const markAllRead = () => act(() => api.markAlertEventsRead());

  const spec = ALERT_CONDITION_SPECS[draft.type];

  return (
    <div className="flex flex-col gap-3 text-[12px] text-[#d1d4dc]">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">
          Price alerts <span className="text-[#5b8cff]">· {unread} unread</span>
        </div>
        <div className="flex gap-2">
          <button onClick={markAllRead} disabled={busy || unread === 0} className="px-2 py-1 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white disabled:opacity-40">
            Mark read
          </button>
          <button onClick={openNew} className="px-2 py-1 rounded bg-[#2962ff] text-white hover:bg-[#1e53e5]">
            New alert
          </button>
        </div>
      </div>

      {notMonitored && (
        <div className="rounded border border-[#5c4a14] bg-[#1a1608] px-3 py-2 text-[#f0b90b]">
          Alerts are not being checked right now. Open Bar Replay or the live chart to evaluate them. Alerts are never checked in the background.
        </div>
      )}

      {error && <div className="rounded border border-[#5c1f25] bg-[#1a0b0d] px-3 py-2 text-[#f23645]">{error}</div>}

      {formOpen && (
        <div className="rounded border border-[#2a3344] bg-[#0b0e14] p-3 flex flex-col gap-2">
          <div className="text-[#8b9bb4]">{editing ? `Editing ${editing.name}` : 'New alert'}</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Name</span>
              <input value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Instrument</span>
              <select value={draft.symbol} disabled={!!editing} onChange={(e) => setDraft({ ...draft, symbol: e.target.value })} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1">
                {instruments.map((i) => (
                  <option key={i.symbol} value={i.symbol}>{i.symbol}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Timeframe</span>
              <select value={draft.timeframe} disabled={!!editing} onChange={(e) => setDraft({ ...draft, timeframe: e.target.value })} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1">
                {TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf}>{tf}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Condition</span>
              <select
                value={draft.type}
                disabled={!!editing}
                onChange={(e) => {
                  const type = e.target.value as ConditionType;
                  setDraft({ ...draft, type, values: defaultAlertValues(type) });
                }}
                className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1"
              >
                {CONDITION_TYPES.map((t) => (
                  <option key={t} value={t}>{ALERT_CONDITION_SPECS[t].label}</option>
                ))}
              </select>
            </label>
            {spec.fields.map((f) =>
              f.kind === 'choice' ? (
                <label key={f.key} className="flex flex-col gap-1">
                  <span className="text-[#7c879b]">{f.label}</span>
                  <select value={draft.values[f.key] ?? f.def} onChange={(e) => setDraft({ ...draft, values: { ...draft.values, [f.key]: e.target.value } })} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1">
                    {f.options.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <label key={f.key} className="flex flex-col gap-1">
                  <span className="text-[#7c879b]">{f.label}</span>
                  <input inputMode="decimal" value={draft.values[f.key] ?? ''} onChange={(e) => setDraft({ ...draft, values: { ...draft.values, [f.key]: e.target.value } })} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1" />
                </label>
              )
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Cooldown (minutes)</span>
              <input inputMode="decimal" value={draft.cooldownMin} onChange={(e) => setDraft({ ...draft, cooldownMin: e.target.value })} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Expires after (hours, optional)</span>
              <input inputMode="decimal" value={draft.expiresHours} placeholder="Never" onChange={(e) => setDraft({ ...draft, expiresHours: e.target.value })} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-[#8b9bb4]">
            <input type="checkbox" checked={draft.repeat} onChange={(e) => setDraft({ ...draft, repeat: e.target.checked })} />
            Repeat each time the condition triggers (otherwise it stops after the first trigger)
          </label>
          <div className="text-[#7c879b]">Expiry and cooldown are measured on the chart's timeline: the replay cursor in replay, the wall clock when live.</div>
          <div className="flex justify-end gap-2">
            <button onClick={() => { setFormOpen(false); setEditing(null); }} className="px-3 py-1 rounded border border-[#2a3344] text-[#8b9bb4]">Cancel</button>
            <button onClick={submit} disabled={busy} className="px-3 py-1 rounded bg-[#2962ff] text-white disabled:opacity-50">{editing ? 'Save changes' : 'Create alert'}</button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Alerts ({alerts.length})</div>
        {alerts.length === 0 && <div className="text-[#7c879b]">No alerts yet. Create one to be notified when a level or indicator condition triggers.</div>}
        {alerts.map((a) => (
          <div key={a.id} className="rounded border border-[#19202e] bg-[#0b0e14] p-2 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-white truncate">{a.name}</div>
              <span className={`text-[10px] px-1.5 py-0.5 rounded border ${TONE_CLASS[monitoringTone(a.monitoring.state)]}`} title={a.monitoring.detail}>
                {a.monitoring.label}
              </span>
            </div>
            <div className="text-[#8b9bb4]">{a.symbol} · {a.timeframe} · {describeAlertCondition(a.condition)}</div>
            <div className="text-[#7c879b]">
              {a.fired_count} trigger{a.fired_count === 1 ? '' : 's'}
              {a.last_fired_at ? ` · last ${fmtUtc(a.last_fired_at)}` : ''}
              {a.expires_at ? ` · expires ${fmtUtc(a.expires_at)}` : ''}
              {a.cooldown_sec > 0 ? ` · cooldown ${Math.round(a.cooldown_sec / 60)} min` : ''}
            </div>
            <div className="text-[#5f6b7e] text-[11px]">{a.monitoring.detail}</div>
            <div className="flex gap-2 pt-1">
              {a.status === 'ACTIVE' && <button disabled={busy} onClick={() => act(() => api.pauseAlert(a.id))} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">Pause</button>}
              {a.status === 'PAUSED' && <button disabled={busy} onClick={() => act(() => api.resumeAlert(a.id))} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">Resume</button>}
              <button disabled={busy} onClick={() => openEdit(a)} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">Edit</button>
              <button
                disabled={busy}
                onClick={() => window.confirm(`Delete alert "${a.name}"?`) && act(() => api.deleteAlert(a.id))}
                className="px-2 py-0.5 rounded border border-[#5c1f25] text-[#f23645] hover:bg-[#1a0b0d]"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Notifications</div>
        {feed.length === 0 && <div className="text-[#7c879b]">No triggered alerts yet.</div>}
        {feed.map((e) => (
          <div key={e.event_id} className={`rounded border px-2 py-1.5 ${e.read ? 'border-[#19202e] text-[#7c879b]' : 'border-[#2a3f6b] bg-[#0d1424] text-[#d1d4dc]'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{e.alert_name}</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded border ${e.mode === 'LIVE' ? TONE_CLASS.ok : TONE_CLASS.warn}`}>
                {e.mode === 'LIVE' ? 'Live data' : 'Replay only'}
              </span>
            </div>
            <div>{e.description}</div>
            <div className="text-[#7c879b] text-[11px]">{e.symbol} {e.timeframe} · bar {fmtUtc(e.bar_time)} · {fmtPrice(e.price)}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
