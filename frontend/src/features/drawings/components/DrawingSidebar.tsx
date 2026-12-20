import React from 'react';
import {
  MousePointer2, TrendingUp, Minus, SeparatorVertical, MoveUpRight,
  Square, Circle, ArrowUpRight, AlignJustify, Columns2,
  ArrowUpSquare, ArrowDownSquare, Layers, Box,
  Ruler, Type, SlidersHorizontal, Trash2, Eye, EyeOff
} from 'lucide-react';
import { DrawingTool } from '../../../types/simulator';

const TOOLS: { id: DrawingTool; label: string; icon: React.ReactNode }[] = [
  { id: 'cursor', label: 'Cursor / Select', icon: <MousePointer2 size={14} /> },
  { id: 'trendline', label: 'Trendline', icon: <TrendingUp size={14} /> },
  { id: 'hline', label: 'Horizontal Line', icon: <Minus size={14} /> },
  { id: 'vline', label: 'Vertical Line', icon: <SeparatorVertical size={14} /> },
  { id: 'ray', label: 'Ray', icon: <MoveUpRight size={14} /> },
  { id: 'rect', label: 'Rectangle', icon: <Square size={14} /> },
  { id: 'circle', label: 'Circle', icon: <Circle size={14} /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight size={14} /> },
  { id: 'fib', label: 'Fibonacci Retracement', icon: <AlignJustify size={14} /> },
  { id: 'parallel_channel', label: 'Parallel Channel', icon: <Columns2 size={14} /> },
  { id: 'long_pos', label: 'Long Position Tool', icon: <ArrowUpSquare size={14} /> },
  { id: 'short_pos', label: 'Short Position Tool', icon: <ArrowDownSquare size={14} /> },
  { id: 'sr_zone', label: 'Support / Resistance Zone', icon: <Layers size={14} /> },
  { id: 'order_block', label: 'Order Block', icon: <Box size={14} /> },
  { id: 'fvg', label: 'Fair Value Gap', icon: <Ruler size={14} className="rotate-90" /> },
  { id: 'measure', label: 'Price / Bar Measurement', icon: <Ruler size={14} /> },
  { id: 'text', label: 'Text Annotation', icon: <Type size={14} /> },
];

interface Props {
  activeTool: DrawingTool;
  orderOpen: boolean;
  drawingsHidden: boolean;
  drawingCount: number;
  onToggleOrder: () => void;
  onSelectTool: (t: DrawingTool) => void;
  onToggleHideAll: () => void;
  onClearAll: () => void;
}

export const DrawingSidebar: React.FC<Props> = ({
  activeTool,
  orderOpen,
  drawingsHidden,
  drawingCount,
  onToggleOrder,
  onSelectTool,
  onToggleHideAll,
  onClearAll,
}) => (
  <aside className="w-[46px] shrink-0 bg-[#131823] border-r border-[#242b3a] flex flex-col items-center py-1.5 gap-0.5 overflow-y-auto select-none z-30">
    <button
      onClick={onToggleOrder}
      title={orderOpen ? 'Close Order Ticket' : 'Open Paper Order Ticket'}
      className={`w-8 h-8 mb-1 rounded-md flex items-center justify-center border transition ${
        orderOpen
          ? 'bg-[#2962ff] border-[#2962ff] text-white'
          : 'bg-[#0c1018] border-[#2c3548] text-[#cbd5e1] hover:border-[#2962ff] hover:text-white'
      }`}
    >
      <SlidersHorizontal size={14} />
    </button>

    <div className="w-6 h-px bg-[#242b3a] my-0.5" />

    {TOOLS.map((t) => (
      <button
        key={t.id}
        onClick={() => onSelectTool(t.id)}
        title={t.label}
        className={`w-8 h-7 rounded flex items-center justify-center transition ${
          activeTool === t.id
            ? 'bg-[#2962ff] text-white'
            : 'text-[#8b9bb4] hover:bg-[#1e2636] hover:text-white'
        }`}
      >
        {t.icon}
      </button>
    ))}

    <div className="mt-auto pt-1 border-t border-[#242b3a] flex flex-col items-center gap-1">
      <button
        onClick={onToggleHideAll}
        title={drawingsHidden ? 'Show All Drawings' : 'Hide All Drawings'}
        className="w-8 h-7 rounded flex items-center justify-center text-[#8b9bb4] hover:bg-[#1e2636] hover:text-white"
      >
        {drawingsHidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
      {drawingCount > 0 && (
        <button
          onClick={onClearAll}
          title={`Delete All Drawings (${drawingCount})`}
          className="w-8 h-7 rounded flex items-center justify-center text-[#f23645] hover:bg-[#f23645]/15"
        >
          <Trash2 size={14} />
        </button>
      )}
    </div>
  </aside>
);
