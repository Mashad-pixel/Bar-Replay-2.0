import React from 'react';
import { Pause, Play, RotateCcw, Save, Scissors, Shuffle, SkipBack, SkipForward, X } from 'lucide-react';
import { Timeframe, UpdateInterval } from '../../../types/simulator';

const SPEEDS = [0.25, 0.5, 1, 2, 3, 5, 10, 20, 50];
const WINDOWS_3Y = ['1M', '3M', '6M', '1Y', '2Y', '3Y'];
const WINDOWS_6M = ['1M', '3M', '6M'];
const INTERVALS: UpdateInterval[] = ['SAME_AS_TF', '1m', '5m', '15m', '30m', '45m', '1h', '2h', '4h', '1D'];

interface Props {
  visible: boolean;
  isPlaying: boolean;
  cutMode: boolean;
  canStepBack: boolean;
  speed: number;
  timeframe: Timeframe;
  candleCount: number;
  rangeWindow: string;
  updateInterval: UpdateInterval;
  currentTs?: number;
  minDate?: string;
  maxDate?: string;
  onStartSelectBar: () => void;
  onFirstDay: () => void;
  onFullHistory: () => void;
  onRandomBar: () => void;
  onSelectDate: (isoDate: string) => void;
  onChangeWindow: (w: string) => void;
  onChangeInterval: (iv: UpdateInterval) => void;
  onStepBack: () => void;
  onTogglePlay: () => void;
  onStepForward: () => void;
  onRestart: () => void;
  onChangeSpeed: (s: number) => void;
  onSaveSession: () => void;
  onClose: () => void;
}

const iconBtn = 'h-7 w-7 flex items-center justify-center rounded-md text-[#cbd5e1] hover:bg-[#1e2636] disabled:opacity-30 transition';
const textBtn = 'h-7 px-2 rounded-md text-[#cbd5e1] hover:bg-[#1e2636] whitespace-nowrap transition';
const field = 'h-7 rounded-md border border-[#2c3548] bg-[#0c0f14] px-1.5 text-[11px] text-white outline-none';
const sep = 'h-4 w-px bg-[#2c3548] mx-1 shrink-0';
const sepDesktop = 'hidden sm:block h-4 w-px bg-[#2c3548] mx-1 shrink-0';

export const ReplayBar: React.FC<Props> = ({
  visible, isPlaying, cutMode, canStepBack, speed, timeframe, candleCount, rangeWindow, updateInterval, currentTs,
  minDate, maxDate, onStartSelectBar, onFirstDay, onFullHistory, onRandomBar, onSelectDate, onChangeWindow,
  onChangeInterval, onStepBack, onTogglePlay, onStepForward, onRestart, onChangeSpeed, onSaveSession, onClose,
}) => {
  if (!visible) return null;

  const isShortTf = timeframe === '1m' || timeframe === '5m';
  const windows = isShortTf ? WINDOWS_6M : WINDOWS_3Y;
  const effWindow = isShortTf && !WINDOWS_6M.includes(rangeWindow) ? '6M' : rangeWindow;
  const currentDate = currentTs ? new Date(currentTs * 1000).toISOString().slice(0, 10) : maxDate ?? '';

  return (
    <div className="shrink-0 flex items-center gap-1 h-11 px-3 border-b border-[#1e2636] bg-[#0c1018] text-[11px] overflow-x-auto [scrollbar-width:none]">
      <button
        type="button"
        onClick={onStartSelectBar}
        className={`h-7 px-2.5 rounded-md flex items-center gap-1.5 whitespace-nowrap font-semibold ${cutMode ? 'bg-[#2962ff] text-white' : 'bg-[#1e2636] text-white hover:bg-[#2a3449]'}`}
        title="Click a candle to start Bar Replay from it"
      >
        <Scissors size={12} /> Select Bar
      </button>
      <button type="button" onClick={onFirstDay} className={`${textBtn} hidden sm:block`} title="Start from the first available bar">First Day</button>
      <button type="button" onClick={onFullHistory} className={textBtn} title="Show full history up to the latest bar">Full History</button>
      <button type="button" onClick={onRandomBar} className={`${iconBtn} hidden sm:flex`} title="Random bar"><Shuffle size={13} /></button>

      <div className={sepDesktop} />

      <input
        type="date"
        min={minDate}
        max={maxDate}
        value={currentDate}
        onChange={(e) => e.target.value && onSelectDate(e.target.value)}
        title="Jump to a date"
        className={`${field} hidden sm:block font-mono w-[124px]`}
      />
      <select value={effWindow} onChange={(e) => onChangeWindow(e.target.value)} title="History window" className={`${field} hidden sm:block`}>
        {windows.map((w) => <option key={w} value={w}>{w}</option>)}
      </select>

      <div className={sep} />

      <button type="button" onClick={onStepBack} disabled={!canStepBack} className={iconBtn} title="Step backward (Shift+Left)">
        <SkipBack size={13} />
      </button>
      <button
        type="button"
        onClick={onTogglePlay}
        className="h-7 px-3 rounded-md bg-[#2962ff] hover:bg-[#1e53e5] text-white font-semibold flex items-center gap-1.5 whitespace-nowrap"
        title="Play / Pause (Shift+Down)"
      >
        {isPlaying ? <Pause size={12} /> : <Play size={12} />}
        {isPlaying ? 'Pause' : 'Play'}
      </button>
      <button type="button" onClick={onStepForward} className={iconBtn} title="Step forward (Shift+Right)">
        <SkipForward size={13} />
      </button>
      <button type="button" onClick={onRestart} className={`${iconBtn} hidden sm:flex`} title="Restart replay">
        <RotateCcw size={13} />
      </button>

      <div className={sepDesktop} />

      <select
        value={updateInterval}
        onChange={(e) => onChangeInterval(e.target.value as UpdateInterval)}
        title="Replay step"
        className={`${field} hidden sm:block`}
      >
        {INTERVALS.map((iv) => <option key={iv} value={iv}>{iv === 'SAME_AS_TF' ? 'Step: TF' : `Step: ${iv}`}</option>)}
      </select>
      <select value={speed} onChange={(e) => onChangeSpeed(Number(e.target.value))} title="Playback speed" className={field}>
        {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
      </select>
      <button type="button" onClick={onSaveSession} className={`${iconBtn} hidden sm:flex`} title="Save session">
        <Save size={13} />
      </button>

      <div className="ml-auto pl-3 flex items-center gap-2 shrink-0">
        <span className="hidden sm:inline font-mono text-[#94a3b8] whitespace-nowrap">{candleCount.toLocaleString()} bars ({effWindow})</span>
        <button type="button" onClick={onClose} className={iconBtn} title="Exit Bar Replay" aria-label="Exit Bar Replay">
          <X size={13} />
        </button>
      </div>
    </div>
  );
};
