import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { BacktestMeta } from '../../../types/backtest';
import { ConditionDraft, newCondition } from '../utils/strategy';

interface Props {
  title: string;
  meta: BacktestMeta;
  logic: 'AND' | 'OR';
  onLogic: (logic: 'AND' | 'OR') => void;
  conditions: ConditionDraft[];
  onChange: (next: ConditionDraft[]) => void;
  disabled?: boolean;
}

const input = 'bg-[#0c1018] border border-[#242b3a] rounded px-1.5 py-1 text-[11px] text-[#e2e8f0] focus:outline-none focus:border-[#2962ff]';

export const ConditionEditor: React.FC<Props> = ({ title, meta, logic, onLogic, conditions, onChange, disabled }) => {
  const [pickType, setPickType] = React.useState<string>(Object.keys(meta.conditions)[0] ?? '');

  const update = (id: string, patch: Partial<ConditionDraft>) =>
    onChange(conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const setParam = (id: string, key: string, value: string) => {
    const c = conditions.find((x) => x.id === id);
    if (c) update(id, { params: { ...c.params, [key]: value } });
  };

  const changeType = (id: string, type: string) => {
    const fresh = newCondition(type, meta);
    update(id, { type, mode: fresh.mode, params: fresh.params });
  };

  return (
    <div className="rounded border border-[#242b3a] bg-[#0c1018] p-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold text-[#94a3b8]">{title}</div>
        <div className="flex items-center rounded border border-[#242b3a] overflow-hidden text-[10px] font-bold">
          {(['AND', 'OR'] as const).map((l) => (
            <button
              key={l}
              type="button"
              disabled={disabled}
              onClick={() => onLogic(l)}
              className={`px-2 py-0.5 ${logic === l ? 'bg-[#2962ff] text-white' : 'text-[#7c879b] hover:text-white'}`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {conditions.length === 0 && <div className="text-[10px] text-[#738299]">No conditions.</div>}

      {conditions.map((c) => {
        const cat = meta.conditions[c.type];
        return (
          <div key={c.id} className="space-y-1 rounded bg-[#131823] p-1.5">
            <div className="flex items-center gap-1.5">
              <select className={`${input} flex-1 min-w-0`} value={c.type} disabled={disabled} onChange={(e) => changeType(c.id, e.target.value)}>
                {Object.entries(meta.conditions).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
              <select className={input} value={c.mode} disabled={disabled} onChange={(e) => update(c.id, { mode: e.target.value })}>
                {cat.modes.map((m) => (
                  <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(conditions.filter((x) => x.id !== c.id))}
                className="p-1 rounded text-[#7c879b] hover:text-[#f23645]"
                aria-label="Remove condition"
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {cat.params.map((p) => (
                <label key={p.key} className="flex items-center gap-1 text-[10px] text-[#738299]">
                  {p.label}
                  <input
                    type="number"
                    className={`${input} w-20`}
                    value={c.params[p.key] ?? ''}
                    min={p.min}
                    max={p.max}
                    step={p.int ? 1 : 'any'}
                    disabled={disabled}
                    onChange={(e) => setParam(c.id, p.key, e.target.value)}
                  />
                </label>
              ))}
            </div>
            <div className="text-[9px] text-[#5f6b80]">{cat.mode_help}</div>
          </div>
        );
      })}

      <div className="flex items-center gap-1.5 pt-1">
        <select className={`${input} flex-1`} value={pickType} disabled={disabled} onChange={(e) => setPickType(e.target.value)}>
          {Object.entries(meta.conditions).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
        <button
          type="button"
          disabled={disabled || !pickType}
          onClick={() => onChange([...conditions, newCondition(pickType, meta)])}
          className="flex items-center gap-1 px-2 py-1 rounded bg-[#1b2232] hover:bg-[#252e42] text-[11px] text-[#cbd5e1] disabled:opacity-50"
        >
          <Plus size={12} /> Add
        </button>
      </div>
    </div>
  );
};
