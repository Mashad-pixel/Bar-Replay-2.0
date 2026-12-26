import { useEffect, useState, type FC } from 'react';
import { api } from '../../../services/api/client';
import type { CustomCondition, CustomIndicatorName, CustomOp, CustomOperand, CustomPreview, CustomSignalConfig, SavedCustomIndicator } from '../../../types/phase3';
import {
  CUSTOM_OPS,
  CUSTOM_OUTPUTS,
  CUSTOM_PARAM_SPECS,
  MAX_CUSTOM_CONDITIONS,
  MAX_CUSTOM_NAME,
  configKey,
  describeCustomConfig,
  indicatorOperand,
  newCustomCondition,
  newCustomConfig,
  operandOfKind,
  validateCustomDraft,
} from '../../phase3/utils/logic';

interface Props {
  // configKey() of every saved configuration currently applied to the chart.
  appliedKeys: string[];
  onApply: (saved: SavedCustomIndicator) => void;
  onUnapply: (saved: SavedCustomIndicator) => void;
}

const INDICATORS = Object.keys(CUSTOM_OUTPUTS) as CustomIndicatorName[];

const selectCls = 'bg-[#0b0e14] border border-[#2a3344] rounded px-2 py-1';

const OperandEditor: FC<{ label: string; value: CustomOperand; allowConstant: boolean; onChange: (o: CustomOperand) => void }> = ({ label, value, allowConstant, onChange }) => (
  <div className="flex flex-col gap-1 min-w-[190px]">
    <span className="text-[#7c879b]">{label}</span>
    <div className="flex flex-wrap gap-1">
      <select value={value.kind} onChange={(e) => onChange(operandOfKind(e.target.value as CustomOperand['kind'], value))} className={selectCls}>
        <option value="price">Price (close)</option>
        <option value="indicator">Indicator</option>
        {allowConstant && <option value="value">Constant</option>}
      </select>
      {value.kind === 'indicator' && (
        <>
          <select value={value.indicator} onChange={(e) => onChange(indicatorOperand(e.target.value as CustomIndicatorName))} className={selectCls}>
            {INDICATORS.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
          <select value={value.output} onChange={(e) => onChange({ ...value, output: e.target.value })} className={selectCls}>
            {CUSTOM_OUTPUTS[value.indicator].map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          {CUSTOM_PARAM_SPECS[value.indicator].map((p) => (
            <label key={p.key} className="flex items-center gap-1 text-[#7c879b]">
              {p.label}
              <input
                inputMode="decimal"
                value={value.params[p.key] ?? p.def}
                onChange={(e) => onChange({ ...value, params: { ...value.params, [p.key]: Number(e.target.value) } })}
                className="w-[60px] bg-[#0b0e14] border border-[#2a3344] rounded px-1.5 py-1 text-[#d1d4dc]"
              />
            </label>
          ))}
        </>
      )}
      {value.kind === 'value' && (
        <input
          inputMode="decimal"
          value={value.value}
          onChange={(e) => onChange({ kind: 'value', value: Number(e.target.value) })}
          className="w-[110px] bg-[#0b0e14] border border-[#2a3344] rounded px-1.5 py-1 text-[#d1d4dc]"
        />
      )}
    </div>
  </div>
);

export const CustomIndicatorBuilder: FC<Props> = ({ appliedKeys, onApply, onUnapply }) => {
  const [saved, setSaved] = useState<SavedCustomIndicator[]>([]);
  const [editId, setEditId] = useState<string | null>(null);
  const [cfg, setCfg] = useState<CustomSignalConfig | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [preview, setPreview] = useState<CustomPreview | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      setSaved((await api.listCustomIndicators()).indicators);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Could not load saved indicators']);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const startNew = () => {
    setEditId(null);
    setCfg(newCustomConfig());
    setErrors([]);
    setPreview(null);
  };

  const startEdit = (s: SavedCustomIndicator) => {
    setEditId(s.id);
    setCfg(JSON.parse(JSON.stringify(s.config)));
    setErrors([]);
    setPreview(null);
  };

  const close = () => {
    setCfg(null);
    setEditId(null);
    setErrors([]);
    setPreview(null);
  };

  const updateCondition = (i: number, patch: Partial<CustomCondition>) => {
    if (!cfg) return;
    setCfg({ ...cfg, conditions: cfg.conditions.map((c, idx) => (idx === i ? { ...c, ...patch } : c)) });
    setPreview(null);
  };

  const check = (): boolean => {
    if (!cfg) return false;
    const e = validateCustomDraft(cfg);
    setErrors(e);
    return e.length === 0;
  };

  const runPreview = async () => {
    if (!cfg || !check()) return;
    setBusy(true);
    try {
      setPreview(await api.previewCustomIndicator(cfg));
      setErrors([]);
    } catch (err) {
      setPreview(null);
      setErrors([err instanceof Error ? err.message : 'Preview failed']);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!cfg || !check()) return;
    setBusy(true);
    try {
      if (editId) {
        const old = saved.find((s) => s.id === editId);
        const wasApplied = !!old && appliedKeys.includes(configKey(old.config));
        const updated = await api.updateCustomIndicator(editId, cfg);
        // An applied indicator is swapped for its new version so the chart shows the edited rule.
        if (old && wasApplied) {
          onUnapply(old);
          onApply(updated);
        }
      } else {
        await api.saveCustomIndicator(cfg);
      }
      close();
      await refresh();
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Could not save']);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: SavedCustomIndicator) => {
    if (!window.confirm(`Delete "${s.name}"?`)) return;
    setBusy(true);
    try {
      if (appliedKeys.includes(configKey(s.config))) onUnapply(s);
      await api.deleteCustomIndicator(s.id);
      if (editId === s.id) close();
      await refresh();
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Could not delete']);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 text-[12px] text-[#d1d4dc]">
      <div className="flex items-center justify-between">
        <div className="text-[11px] uppercase tracking-wider text-[#7c879b]">Custom indicators</div>
        <button onClick={startNew} disabled={busy} className="px-2 py-1 rounded bg-[#2962ff] text-white disabled:opacity-50">New indicator</button>
      </div>

      <div className="text-[#5f6b7e]">
        Build a signal from up to {MAX_CUSTOM_CONDITIONS} conditions. The chart shows 1 while the rule holds and 0 when it does not. Rules are declarative: no code is run.
      </div>

      {saved.length === 0 && !cfg && <div className="text-[#7c879b]">No saved indicators yet.</div>}
      <div className="flex flex-col gap-2">
        {saved.map((s) => {
          const applied = appliedKeys.includes(configKey(s.config));
          return (
            <div key={s.id} className="rounded border border-[#19202e] bg-[#0b0e14] p-2 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white truncate">{s.name}</span>
                {applied && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[#1d4d46] text-[#26a69a]">On chart</span>}
              </div>
              <div className="text-[#7c879b] truncate" title={describeCustomConfig(s.config)}>{describeCustomConfig(s.config)}</div>
              <div className="flex gap-2 pt-1">
                <button disabled={busy} onClick={() => (applied ? onUnapply(s) : onApply(s))} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">
                  {applied ? 'Remove from chart' : 'Apply to chart'}
                </button>
                <button disabled={busy} onClick={() => startEdit(s)} className="px-2 py-0.5 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">Edit</button>
                <button disabled={busy} onClick={() => remove(s)} className="px-2 py-0.5 rounded border border-[#5c1f25] text-[#f23645] hover:bg-[#1a0b0d]">Delete</button>
              </div>
            </div>
          );
        })}
      </div>

      {cfg && (
        <div className="rounded border border-[#2a3344] bg-[#0b0e14] p-3 flex flex-col gap-3">
          <div className="text-[#8b9bb4]">{editId ? 'Edit indicator' : 'New indicator'}</div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Name</span>
              <input value={cfg.name} maxLength={MAX_CUSTOM_NAME} onChange={(e) => { setCfg({ ...cfg, name: e.target.value }); setPreview(null); }} className="bg-[#0c0f14] border border-[#2a3344] rounded px-2 py-1 w-[220px]" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[#7c879b]">Combine conditions</span>
              <select value={cfg.logic} onChange={(e) => { setCfg({ ...cfg, logic: e.target.value as 'AND' | 'OR' }); setPreview(null); }} className={selectCls}>
                <option value="AND">All must hold (AND)</option>
                <option value="OR">Any may hold (OR)</option>
              </select>
            </label>
          </div>

          {cfg.conditions.map((c, i) => (
            <div key={i} className="rounded border border-[#19202e] p-2 flex flex-col gap-2">
              <div className="flex flex-wrap items-end gap-2">
                <OperandEditor label={`Condition ${i + 1} · left`} value={c.lhs} allowConstant={false} onChange={(lhs) => updateCondition(i, { lhs })} />
                <label className="flex flex-col gap-1">
                  <span className="text-[#7c879b]">Operator</span>
                  <select value={c.op} onChange={(e) => updateCondition(i, { op: e.target.value as CustomOp })} className={selectCls}>
                    {CUSTOM_OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                <OperandEditor label="right" value={c.rhs} allowConstant onChange={(rhs) => updateCondition(i, { rhs })} />
                {cfg.conditions.length > 1 && (
                  <button onClick={() => { setCfg({ ...cfg, conditions: cfg.conditions.filter((_, idx) => idx !== i) }); setPreview(null); }} className="px-2 py-1 rounded border border-[#5c1f25] text-[#f23645]">Remove</button>
                )}
              </div>
            </div>
          ))}
          {cfg.conditions.length < MAX_CUSTOM_CONDITIONS && (
            <button onClick={() => { setCfg({ ...cfg, conditions: [...cfg.conditions, newCustomCondition()] }); setPreview(null); }} className="self-start px-2 py-1 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white">
              Add condition
            </button>
          )}

          {errors.length > 0 && (
            <ul className="rounded border border-[#5c1f25] bg-[#1a0b0d] px-3 py-2 text-[#f23645] list-disc pl-6">
              {errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}

          {preview && (
            <div className="rounded border border-[#19202e] px-3 py-2 text-[#8b9bb4]">
              Over {preview.bars} closed bars on {preview.symbol} {preview.timeframe}: fired {preview.signal_count} time{preview.signal_count === 1 ? '' : 's'}
              {preview.last_signal_time ? `, last ${new Date(preview.last_signal_time * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}.
              {' '}Currently: {preview.current_state === 'HOLDS' ? 'rule holds' : preview.current_state === 'NOT_HOLDING' ? 'rule does not hold' : 'not enough data yet'}.
              {preview.warmup_bars > 0 && <> The first {preview.warmup_bars} bars are indicator warm-up and are not counted.</>}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button onClick={close} className="px-3 py-1 rounded border border-[#2a3344] text-[#8b9bb4]">Cancel</button>
            <button onClick={runPreview} disabled={busy} className="px-3 py-1 rounded border border-[#2a3344] text-[#8b9bb4] hover:text-white disabled:opacity-50">Preview on chart</button>
            <button onClick={save} disabled={busy} className="px-3 py-1 rounded bg-[#2962ff] text-white disabled:opacity-50">{editId ? 'Save changes' : 'Save indicator'}</button>
          </div>
        </div>
      )}
    </div>
  );
};
