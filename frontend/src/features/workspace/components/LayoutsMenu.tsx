import React, { useEffect, useState } from 'react';
import { Check, Pencil, Star, Trash2, X } from 'lucide-react';
import { api } from '../../../services/api/client';
import type { LayoutMeta, WorkspaceState } from '../../../types/workspace';
import { LAYOUT_LABELS } from '../../../types/workspace';
import { sanitizeWorkspace } from '../state/workspaceState';

export interface LayoutsMenuProps {
  getCurrent: () => WorkspaceState;
  /** Applies a workspace. keepPrevious is true when the call restores the previous snapshot itself. */
  onApply: (ws: WorkspaceState, keepPrevious: boolean) => void;
  onBuiltInDefault: () => WorkspaceState;
  onClose: () => void;
}

const inputCls = 'h-6 px-1.5 rounded bg-[#0c0f14] border border-[#242e42] text-[11px] text-white outline-none focus:border-[#2962ff] min-w-0';
const actionCls = 'h-6 px-2 rounded text-[10.5px] font-semibold transition';

/** Saved layouts for the signed-in user: save, load, overwrite, rename, delete, default arrangement, restore previous. */
export const LayoutsMenu: React.FC<LayoutsMenuProps> = ({ getCurrent, onApply, onBuiltInDefault, onClose }) => {
  const [layouts, setLayouts] = useState<LayoutMeta[]>([]);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = async () => {
    try {
      setLayouts(await api.listLayouts());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not load layouts');
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      if (ok) setMessage(ok);
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  const saveAs = () =>
    run(async () => {
      const name = newName.trim();
      if (!name) throw new Error('Enter a name for the layout.');
      await api.createLayout(name, getCurrent());
      setNewName('');
    }, 'Layout saved.');

  const load = (id: string) =>
    run(async () => {
      const layout = await api.getLayout(id);
      const ws = sanitizeWorkspace(layout.workspace);
      if (!ws) throw new Error('This layout cannot be loaded.');
      onApply(ws, false);
    });

  const restorePrevious = () =>
    run(async () => {
      const snap = await api.getSnapshot('previous');
      const ws = sanitizeWorkspace(snap.workspace);
      if (!ws) throw new Error('There is no previous workspace yet.');
      onApply(ws, true);
    });

  const resetToDefault = () =>
    run(async () => {
      const def = await api.getDefaultLayout();
      const ws = sanitizeWorkspace(def?.workspace ?? null) ?? onBuiltInDefault();
      onApply(ws, false);
    });

  return (
    <div className="w-[320px] bg-[#131823] border border-[#283144] rounded-xl shadow-2xl p-2.5 text-[11px] text-[#e2e8f0]">
      <div className="flex items-center justify-between pb-1.5 border-b border-[#222a3a]">
        <span className="font-semibold">Layouts</span>
        <button onClick={onClose} className="p-0.5 rounded hover:bg-[#1e2636] text-[#94a3b8] hover:text-white" aria-label="Close layouts">
          <X size={13} />
        </button>
      </div>

      <div className="mt-2 space-y-1">
        <div className="text-[10px] font-semibold text-[#94a3b8]">Save current workspace</div>
        <div className="flex gap-1">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveAs();
            }}
            placeholder="Layout name"
            maxLength={80}
            className={`${inputCls} flex-1`}
            aria-label="New layout name"
          />
          <button disabled={busy} onClick={() => void saveAs()} className={`${actionCls} bg-[#2962ff] hover:bg-[#1e53e5] text-white disabled:opacity-40`}>
            Save
          </button>
        </div>
      </div>

      <div className="mt-2.5 space-y-1 max-h-[210px] overflow-y-auto pr-0.5">
        <div className="text-[10px] font-semibold text-[#94a3b8]">Saved layouts</div>
        {layouts.length === 0 && <div className="text-[#64748b] py-1">No saved layouts yet.</div>}
        {layouts.map((l) => (
          <div key={l.layout_id} className="rounded-lg bg-[#1a2130] px-2 py-1.5">
            {renaming?.id === l.layout_id ? (
              <div className="flex gap-1">
                <input
                  autoFocus
                  value={renaming.name}
                  maxLength={80}
                  onChange={(e) => setRenaming({ id: l.layout_id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const name = renaming.name.trim();
                      setRenaming(null);
                      if (name) void run(() => api.updateLayout(l.layout_id, { name }).then(() => undefined), 'Renamed.');
                    }
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  className={`${inputCls} flex-1`}
                  aria-label="Rename layout"
                />
                <button onClick={() => setRenaming(null)} className="p-1 text-[#94a3b8] hover:text-white" aria-label="Cancel rename">
                  <X size={12} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{l.name}</div>
                  <div className="text-[10px] text-[#64748b]">
                    {LAYOUT_LABELS[l.layout]} · {l.pane_count} chart{l.pane_count === 1 ? '' : 's'}{l.is_default ? ' · default' : ''}
                  </div>
                </div>
                <button disabled={busy} onClick={() => void load(l.layout_id)} className={`${actionCls} bg-[#242d40] hover:bg-[#2c3750] text-[#e2e8f0]`}>
                  Load
                </button>
                <button
                  disabled={busy}
                  onClick={() => void run(() => api.updateLayout(l.layout_id, { workspace: getCurrent() }).then(() => undefined), 'Layout updated with the current workspace.')}
                  className={`${actionCls} bg-[#242d40] hover:bg-[#2c3750] text-[#e2e8f0]`}
                  title="Overwrite this layout with the current workspace"
                >
                  Update
                </button>
                <button
                  onClick={() => void run(() => api.updateLayout(l.layout_id, { is_default: !l.is_default }).then(() => undefined), l.is_default ? 'No longer the default.' : 'Set as default.')}
                  className={`p-1 rounded ${l.is_default ? 'text-[#f59e0b]' : 'text-[#64748b] hover:text-white'}`}
                  title={l.is_default ? 'Default arrangement (click to clear)' : 'Use as default arrangement'}
                  aria-label={l.is_default ? 'Clear default' : 'Set as default'}
                >
                  <Star size={12} fill={l.is_default ? 'currentColor' : 'none'} />
                </button>
                <button onClick={() => setRenaming({ id: l.layout_id, name: l.name })} className="p-1 text-[#64748b] hover:text-white" title="Rename" aria-label="Rename">
                  <Pencil size={12} />
                </button>
                <button
                  onClick={() => void run(() => api.deleteLayout(l.layout_id).then(() => undefined), 'Layout deleted.')}
                  className="p-1 text-[#64748b] hover:text-[#f23645]"
                  title="Delete layout"
                  aria-label="Delete layout"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-2.5 pt-2 border-t border-[#222a3a] flex gap-1.5">
        <button disabled={busy} onClick={() => void restorePrevious()} className={`${actionCls} flex-1 bg-[#1a2130] hover:bg-[#242d40] text-[#cbd5e1]`}>
          Restore previous
        </button>
        <button disabled={busy} onClick={() => void resetToDefault()} className={`${actionCls} flex-1 bg-[#1a2130] hover:bg-[#242d40] text-[#cbd5e1]`}>
          Reset to default
        </button>
      </div>
      {message && (
        <div className="mt-2 flex items-center gap-1 text-[10.5px] text-[#94a3b8]">
          <Check size={11} className="text-[#089981] shrink-0" aria-hidden />
          <span className="truncate">{message}</span>
        </div>
      )}
    </div>
  );
};
