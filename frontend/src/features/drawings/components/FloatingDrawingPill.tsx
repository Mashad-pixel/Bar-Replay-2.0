import React from 'react';
import { GripVertical, TrendingUp, AlignJustify, ArrowUpSquare, ArrowDownSquare, Square, MousePointer2 } from 'lucide-react';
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
    ['cursor', 'Cursor / Pan', <MousePointer2 size={13} />],
    ['trendline', 'Trendline', <TrendingUp size={13} />],
    ['fib', 'Fibonacci', <AlignJustify size={13} />],
    ['long_pos', 'Long Position (R:R)', <ArrowUpSquare size={13} />],
    ['short_pos', 'Short Position (R:R)', <ArrowDownSquare size={13} />],
    ['rect', 'Rectangle / Zone', <Square size={13} />],
  ];
  return (
    <div style={{ left: pos.x, top: pos.y }} className="absolute z-30 flex items-center gap-0.5 bg-[#131823]/90 backdrop-blur border border-[#283144] text-[#cbd5e1] rounded-lg px-1 py-0.5 shadow-lg">
      <div
        onPointerDown={(e) => {
          const sx = e.clientX - pos.x, sy = e.clientY - pos.y;
          const move = (ev: PointerEvent) => onMove({ x: Math.max(6, ev.clientX - sx), y: Math.max(6, ev.clientY - sy) });
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
        className="cursor-grab text-[#64748b] hover:text-white px-0.5"
        title="Drag toolbar"
      >
        <GripVertical size={12} />
      </div>
      {tools.map(([id, title, icon]) => (
        <button
          key={id}
          onClick={() => onSelectTool(id)}
          title={title}
          className={`w-6 h-6 flex items-center justify-center rounded transition ${activeTool === id ? 'bg-[#2962ff] text-white' : 'hover:bg-[#1e2636] text-[#94a3b8] hover:text-white'}`}
        >
          {icon}
        </button>
      ))}
    </div>
  );
};
