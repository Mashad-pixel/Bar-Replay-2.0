import React from 'react';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Scissors, Shuffle, Save, X, Calendar } from 'lucide-react';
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
  onToggleCut: () => void;
  onFirstDay: () => void;
  onLatestBar?: () => void;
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

export const ReplayBar: React.FC<Props> = ({
  visible,
  isPlaying,
  cutMode,
  canStepBack,
  speed,
  timeframe,
  candleCount,
  rangeWindow,
  updateInterval,
  currentTs,
  onToggleCut,
  onFirstDay,
  onLatestBar,
  onRandomBar,
  onSelectDate,
  onChangeWindow,
  onChangeInterval,
  onStepBack,
  onTogglePlay,
  onStepForward,
  onRestart,
  onChangeSpeed,
  onSaveSession,
  onClose,
}) => {
  if (!visible) return null;

  const isShortTf = timeframe === '1m' || timeframe === '5m';
  const windows = isShortTf ? WINDOWS_6M : WINDOWS_3Y;
  const effWindow = isShortTf && !WINDOWS_6M.includes(rangeWindow) ? '6M' : rangeWindow;

  const currentDateValue = currentTs
    ? new Date(currentTs * 1000).toISOString().slice(0, 10)
    : '2026-12-18';
  const minDateValue = isShortTf ? '2026-06-19' : '2023-12-19';
  const clockLabel = currentTs
    ? `${new Date(currentTs * 1000).toISOString().replace('T', ' ').slice(0, 16)} UTC`
    : 'Ready';

  return (
    <div className="shrink-0 z-30 flex items-center gap-1.5 bg-[#131823] border-b border-[#252d3d] px-2.5 py-1.5 text-[11px] overflow-x-auto">
      <button
        onClick={onToggleCut}
        className={`flex items-center gap-1 px-2 py-1 rounded-lg whitespace-nowrap transition ${
          cutMode ? 'bg-[#f59e0b] text-black font-bold' : 'bg-[#1e2636] text-white hover:bg-[#2a3449]'
        }`}
        title="Click any candle on chart to start Bar Replay there"
      >
        <Scissors size={12} /> Select Bar
      </button>

      <button
        onClick={onFirstDay}
        className="px-2 py-1 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] text-white whitespace-nowrap"
        title={isShortTf ? 'Jump to start of 6-month history' : 'Jump to start of 3-year history'}
      >
        First Day
      </button>

      {onLatestBar && (
        <button
          onClick={onLatestBar}
          className="px-2 py-1 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] text-white whitespace-nowrap"
          title="Reveal full loaded history up to latest bar"
        >
          Full History
        </button>
      )}

      <button
        onClick={onRandomBar}
        className="p-1.5 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] text-white"
        title="Random Historical Bar"
      >
        <Shuffle size={12} />
      </button>

      <label className="flex items-center gap-1 bg-[#0c0f14] border border-[#2c3548] rounded-lg px-1.5 py-0.5 text-white">
        <Calendar size={11} className="text-[#94a3b8]" />
        <input
          type="date"
          min={minDateValue}
          max="2026-12-19"
          value={currentDateValue}
          onChange={(e) => e.target.value && onSelectDate(e.target.value)}
          className="bg-transparent text-[11px] text-white outline-none font-mono"
        />
      </label>

      <select
        value={effWindow}
        onChange={(e) => onChangeWindow(e.target.value)}
        title={isShortTf ? '1m & 5m history window (6M max)' : 'Replay History Window (up to 3Y)'}
        className="bg-[#0c0f14] border border-[#2c3548] rounded-lg px-1.5 py-1 text-white"
      >
        {windows.map((w) => (
          <option key={w} value={w}>{w}</option>
        ))}
      </select>

      <div className="h-4 w-px bg-[#2c3548] mx-0.5" />

      <button
        onClick={onStepBack}
        disabled={!canStepBack}
        className="p-1.5 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] text-white disabled:opacity-30"
        title="Step Backward (Shift+Left)"
      >
        <SkipBack size={13} />
      </button>

      <button
        onClick={onTogglePlay}
        className="px-2.5 py-1 rounded-lg bg-[#2962ff] hover:bg-[#1e53e5] text-white font-bold flex items-center gap-1 whitespace-nowrap"
        title="Play / Pause (Shift+Down)"
      >
        {isPlaying ? <Pause size={12} /> : <Play size={12} />}
        {isPlaying ? 'Pause' : 'Play'}
      </button>

      <button
        onClick={onStepForward}
        className="p-1.5 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] text-white"
        title="Step Forward (Shift+Right)"
      >
        <SkipForward size={13} />
      </button>

      <button
        onClick={onRestart}
        className="p-1.5 rounded-lg bg-[#1e2636] hover:bg-[#2a3449] text-white"
        title="Restart Replay (Home)"
      >
        <RotateCcw size={12} />
      </button>

      <select
        value={updateInterval}
        onChange={(e) => onChangeInterval(e.target.value as UpdateInterval)}
        title="Replay Update Interval"
        className="bg-[#0c0f14] border border-[#2c3548] rounded-lg px-1.5 py-1 text-white"
      >
        {INTERVALS.map((iv) => (
          <option key={iv} value={iv}>
            {iv === 'SAME_AS_TF' ? 'Step: TF' : `Step: ${iv}`}
          </option>
        ))}
      </select>

      <select
        value={speed}
        onChange={(e) => onChangeSpeed(Number(e.target.value))}
        title="Playback Speed"
        className="bg-[#0c0f14] border border-[#2c3548] rounded-lg px-1.5 py-1 text-white"
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>{s}x</option>
        ))}
      </select>

      <button
        onClick={onSaveSession}
        className="p-1.5 rounded-lg bg-[#089981] hover:bg-[#078570] text-white"
        title="Save Replay Session"
      >
        <Save size={12} />
      </button>

      <span className="ml-auto font-mono text-[11px] text-[#94a3b8] whitespace-nowrap pl-2">
        {candleCount > 0 ? `${candleCount.toLocaleString()} bars (${isShortTf ? '6M max' : '3Y'}) · ` : ''}
        {clockLabel}
      </span>

      <button onClick={onClose} className="p-1 text-gray-400 hover:text-white" title="Hide Replay Bar">
        <X size={13} />
      </button>
    </div>
  );
};
