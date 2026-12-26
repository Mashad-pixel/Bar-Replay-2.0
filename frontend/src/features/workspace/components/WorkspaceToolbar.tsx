import React, { useCallback, useRef, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { LayoutId, WorkspaceState, WorkspaceSync } from '../../../types/workspace';
import { LAYOUT_LABELS } from '../../../types/workspace';
import { LayoutsMenu } from './LayoutsMenu';
import { FloatingPanel } from './FloatingPanel';

const LAYOUTS: { id: LayoutId; label: string; glyph: React.ReactNode }[] = [
  { id: '1', label: 'Single chart', glyph: <Glyph cells={[[0, 0, 1, 1]]} /> },
  { id: '2H', label: 'Two charts side by side', glyph: <Glyph cells={[[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]]} /> },
  { id: '2V', label: 'Two charts stacked', glyph: <Glyph cells={[[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]]} /> },
  { id: '4', label: 'Four charts', glyph: <Glyph cells={[[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]} /> },
];

const SYNC_ITEMS: { key: keyof WorkspaceSync; label: string; title: string }[] = [
  { key: 'crosshair', label: 'Crosshair', title: 'Show the same time on every chart when the pointer moves over one' },
  { key: 'time_axis', label: 'Time axis', title: 'Zooming one chart zooms the others to the same time span' },
  { key: 'scroll', label: 'Scroll', title: 'Panning one chart pans the others to the same time' },
  { key: 'replay', label: 'Replay sync', title: 'Charts that are Synced move to the replay position of the replay clock' },
];

/** Small inline glyph showing the chart arrangement. Plain shapes, no emoji. */
function Glyph({ cells }: { cells: number[][] }) {
  return (
    <svg width="12" height="10" viewBox="0 0 12 10" aria-hidden>
      {cells.map(([x, y, w, h], i) => (
        <rect key={i} x={x * 12 + 0.6} y={y * 10 + 0.6} width={w * 12 - 1.2} height={h * 10 - 1.2} fill="none" stroke="currentColor" strokeWidth="1" />
      ))}
    </svg>
  );
}

export interface WorkspaceToolbarProps {
  workspace: WorkspaceState;
  onLayout: (layout: LayoutId) => void;
  onToggleSync: (key: keyof WorkspaceSync) => void;
  onCompare: () => void;
  onApply: (ws: WorkspaceState, keepPrevious: boolean) => void;
  onBuiltInDefault: () => WorkspaceState;
  replayInstrument: string;
  modeBadge?: { label: string; tone: 'live' | 'replay' | 'done' } | null;
}

export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  workspace, onLayout, onToggleSync, onCompare, onApply, onBuiltInDefault, replayInstrument, modeBadge,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const multi = workspace.layout !== '1';

  return (
    <div className="h-7 shrink-0 flex items-center gap-1 px-2 bg-[#0e1219] border-b border-[#1a2130] text-[10.5px] overflow-x-auto">
      <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Chart layout">
        {LAYOUTS.map((l) => (
          <button
            key={l.id}
            onClick={() => onLayout(l.id)}
            title={LAYOUT_LABELS[l.id] + ' (' + l.label + ')'}
            aria-pressed={workspace.layout === l.id}
            className={`h-5 px-1.5 rounded flex items-center gap-1 font-semibold transition ${
              workspace.layout === l.id ? 'bg-[#2962ff] text-white' : 'text-[#94a3b8] hover:bg-[#1a2130] hover:text-white'
            }`}
          >
            {l.glyph}
            <span>{l.id}</span>
          </button>
        ))}
      </div>

      {multi && (
        <div className="flex items-center gap-0.5 pl-2 ml-1 border-l border-[#1f2738] shrink-0" role="group" aria-label="Synchronization">
          {SYNC_ITEMS.map((s) => (
            <button
              key={s.key}
              onClick={() => onToggleSync(s.key)}
              title={s.title}
              aria-pressed={workspace.sync[s.key]}
              className={`h-5 px-1.5 rounded font-semibold transition ${
                workspace.sync[s.key] ? 'bg-[#089981]/20 text-[#34d399] border border-[#089981]/50' : 'text-[#7c879b] hover:bg-[#1a2130] hover:text-white border border-transparent'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      <div className="ml-auto flex items-center gap-1 shrink-0 pl-2">
        {modeBadge && (
          <span
            className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold tracking-wide text-white ${
              modeBadge.tone === 'live' ? 'bg-[#089981]' : modeBadge.tone === 'done' ? 'bg-[#089981]' : 'bg-[#2962ff]'
            }`}
          >
            {modeBadge.label}
          </span>
        )}
        {multi && (
          <span className="text-[#64748b] hidden md:inline" title="Trading and Bar Replay run on the replay instrument">
            Replay instrument: <span className="font-mono text-[#94a3b8]">{replayInstrument}</span>
          </span>
        )}
        <button
          onClick={onCompare}
          className="h-5 px-2 rounded font-semibold text-[#cbd5e1] bg-[#171d2a] border border-[#242e42] hover:bg-[#1f2738] flex items-center gap-1"
          title="Compare instruments over a common period"
        >
          <BarChart3 size={11} aria-hidden />
          Compare
        </button>
        <div className="relative">
          <button
            ref={menuBtnRef}
            onClick={() => setMenuOpen((v) => !v)}
            className={`h-5 px-2 rounded font-semibold border ${menuOpen ? 'bg-[#1e2636] text-white border-[#2c3548]' : 'bg-[#171d2a] text-[#cbd5e1] border-[#242e42] hover:bg-[#1f2738]'}`}
            aria-expanded={menuOpen}
            title="Save, load and manage workspace layouts"
          >
            Layouts
          </button>
          {menuOpen && (
            <FloatingPanel anchor={menuBtnRef.current} align="right" onClose={closeMenu}>
              <LayoutsMenu
                getCurrent={() => workspace}
                onApply={(ws, keep) => {
                  setMenuOpen(false);
                  onApply(ws, keep);
                }}
                onBuiltInDefault={onBuiltInDefault}
                onClose={closeMenu}
              />
            </FloatingPanel>
          )}
        </div>
      </div>
    </div>
  );
};
