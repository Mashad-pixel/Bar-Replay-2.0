import React from 'react';
import { GripVertical, TrendingUp, AlignJustify, ArrowUpSquare, ArrowDownSquare, Square, LineChart } from 'lucide-react';
import { DrawingTool } from '../../../types/simulator';

interface Props {
  visible: boolean;
  pos: { x: number; y: number };
  activeTool: DrawingTool;
  onMove: (next: { x: number; y: number }) => void;
  onSelectTool: (t: DrawingTool) => void;
}

export const FloatingDrawingPill: React.FC<Props> = ({ visible, pos, activeTool, onMove, onSelectTool }) => {
  if (!visible) return null;
  const tools: [DrawingTool, string, React.ReactNode][] = [
    ['trendline', 'Trendline', <TrendingUp size={16} />],
    ['fib', 'Fibonacci', <AlignJustify size={16} />],
    ['long_pos', 'Long Position (R:R)', <ArrowUpSquare size={16} />],
    ['short_pos', 'Short Position (R:R)', <ArrowDownSquare size={16} />],
    ['rect', 'Rectangle / Zone', <Square size={16} />],
    ['cursor', 'Cursor / Pan', <LineChart size={16} />],
  ];
  return (
    <div style={{ left: pos.x, top: pos.y }} className="absolute z-30 flex items-center gap-1 bg-white text-[#131722] rounded-xl px-2 py-1.5 shadow-[0_8px_28px_rgba(0,0,0,0.55)]">
      <div
        onPointerDown={(e) => {
          const sx = e.clientX - pos.x, sy = e.clientY - pos.y;
          const move = (ev: PointerEvent) => onMove({ x: Math.max(8, ev.clientX - sx), y: Math.max(8, ev.clientY - sy) });
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
        className="cursor-grab text-gray-400 pr-0.5"
        title="Drag toolbar"
      >
        <GripVertical size={15} />
      </div>
      {tools.map(([id, title, icon]) => (
        <button key={id} onClick={() => onSelectTool(id)} title={title} className={`p-1.5 rounded-lg transition ${activeTool === id ? 'bg-[#2962ff] text-white' : 'hover:bg-gray-100 text-[#131722]'}`}>
          {icon}
        </button>
      ))}
    </div>
  );
};
