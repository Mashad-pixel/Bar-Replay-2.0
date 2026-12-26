import React, { useEffect, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, Sparkles, Square, Volume2, VolumeX, X } from 'lucide-react';
import { Shdr18 } from '../ui/shdr-18';
import { useVoiceOrb } from '../../hooks/useVoiceOrb';
import { VOICE_PRESETS, type VoicePresetId } from '../../lib/orb-voices';
import {
  evaluateWebsiteVoiceQuery,
  type VoiceActionResult,
  type WebsiteVoiceContext,
} from '../../lib/voiceAssistant';

interface VoiceOrbAssistantProps {
  context: WebsiteVoiceContext;
  onExecuteResult: (result: VoiceActionResult) => void;
}

const QUICK_SUGGESTIONS = [
  'Is there any trades which have been taken?',
  'Check my stats',
  'Open my journal',
  'What is my account balance?',
  'What is the current price?',
  'Open backtest',
];

export const VoiceOrbAssistant: React.FC<VoiceOrbAssistantProps> = ({
  context,
  onExecuteResult,
}) => {
  const [open, setOpen] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [skipMicPrompt, setSkipMicPrompt] = useState(false);

  const voice = useVoiceOrb({
    onTranscript: (text) => evaluateWebsiteVoiceQuery(text, context),
    onNavigate: (_path, result) => {
      onExecuteResult(result);
    },
    defaultVoice: 'atlas',
  });

  // Allow closing the Siri HUD cleanly with Escape when open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        voice.stopMic();
        voice.stopSpeaking();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, voice]);

  const handleFloatingOrbClick = async () => {
    if (!open) {
      setOpen(true);
      if (voice.micPermission === 'granted' && voice.speechSupported) {
        await voice.startListening();
      }
      return;
    }

    if (voice.micPermission === 'prompt' && !skipMicPrompt) {
      const granted = await voice.requestMicPermission();
      if (granted && voice.speechSupported) {
        await voice.startListening();
      }
      return;
    }

    if (voice.orbState === 'speaking') {
      voice.stopSpeaking();
      if (voice.micPermission === 'granted' && voice.speechSupported) {
        await voice.startListening();
      }
      return;
    }

    await voice.startListening();
  };

  const handleAllowMicAndTalk = async () => {
    if (voice.speechSupported) {
      await voice.startListening();
      return;
    }
    await voice.requestMicPermission();
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    const query = textInput.trim();
    setTextInput('');
    await voice.submitQuery(query);
  };

  const statusLabel = voice.listening
    ? 'Listening…'
    : voice.orbState === 'thinking'
    ? 'Thinking…'
    : voice.orbState === 'speaking'
    ? 'Speaking…'
    : 'Ask ReplayDesk';

  // Position cleanly clear of the Y-axis price scale on Chart view and above the bottom dock when expanded
  const bottomClass =
    context.activeView === 'chart'
      ? context.dockOpen
        ? 'bottom-[292px]'
        : 'bottom-[68px]'
      : 'bottom-10';
  const rightClass = context.activeView === 'chart' ? 'right-[76px]' : 'right-5';

  const needsPermissionGate =
    voice.micPermission === 'prompt' && !skipMicPrompt;

  return (
    <div className={`fixed ${bottomClass} ${rightClass} z-50 flex flex-col items-end pointer-events-none select-none`}>
      {/* Expanded Siri-Style Glass Assistant Card */}
      {open && (
        <div
          role="dialog"
          aria-label="ReplayDesk Siri Voice Assistant"
          className="pointer-events-auto mb-3 w-[340px] sm:w-[368px] rounded-3xl border border-white/15 bg-[#0b101b]/95 text-white shadow-[0_24px_70px_rgba(0,0,0,0.75)] backdrop-blur-xl overflow-hidden transition-all"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-gradient-to-r from-[#11192b] via-[#0d1424] to-[#11192b]">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles size={14} className="text-cyan-400 shrink-0" />
              <span className="text-xs font-semibold tracking-tight text-white truncate">
                ReplayDesk Siri
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-400/25">
                Website Only
              </span>
            </div>

            <div className="flex items-center gap-1">
              <select
                aria-label="Assistant voice preset"
                value={voice.voiceId}
                onChange={(e) => voice.setVoiceId(e.target.value as VoicePresetId)}
                className="h-6 rounded-lg bg-[#151e30] border border-white/10 px-1.5 text-[10px] text-[#cbd5e1] outline-none focus:border-cyan-400/60 cursor-pointer"
                title="Choose Assistant Voice"
              >
                {VOICE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.gender === 'male' ? '♂' : '♀'} {p.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  const next = !voice.muted;
                  voice.setMuted(next);
                  if (next) voice.stopSpeaking();
                }}
                className="w-6 h-6 rounded-lg flex items-center justify-center text-[#94a3b8] hover:text-white hover:bg-white/10 transition"
                title={voice.muted ? 'Unmute voice output' : 'Mute voice output'}
                aria-label={voice.muted ? 'Unmute voice output' : 'Mute voice output'}
              >
                {voice.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  voice.stopMic();
                  voice.stopSpeaking();
                  setOpen(false);
                }}
                className="w-6 h-6 rounded-lg flex items-center justify-center text-[#94a3b8] hover:text-white hover:bg-white/10 transition"
                title="Minimize Assistant"
                aria-label="Close voice assistant"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Step 1: Explicit Microphone Access Permission Gate */}
          {needsPermissionGate ? (
            <div className="p-5 flex flex-col items-center text-center space-y-3.5">
              <div className="relative flex items-center justify-center">
                <div className="absolute w-28 h-28 rounded-full bg-cyan-400/20 blur-2xl pointer-events-none" />
                <Shdr18
                  size={104}
                  state="idle"
                  volumes={voice.volumes}
                  wrapper="glass"
                  ariaLabel="ReplayDesk Voice Orb"
                />
              </div>

              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                  <ShieldCheck size={15} className="text-cyan-400" />
                  <span>Allow Microphone Access</span>
                </div>
                <p className="text-[11.5px] leading-relaxed text-[#94a3b8]">
                  ReplayDesk Assistant works like Siri strictly for this website. Allow microphone access so you can ask about your trades, open your journal, check stats, or control charts by voice.
                </p>
              </div>

              {voice.micError && (
                <div className="w-full rounded-xl border border-[#f23645]/40 bg-[#f23645]/10 px-3 py-2 text-[11px] text-[#fca5a5]">
                  {voice.micError}
                </div>
              )}

              <button
                type="button"
                onClick={handleAllowMicAndTalk}
                className="w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-[#2962ff] to-[#06b6d4] hover:opacity-95 text-white text-xs font-semibold shadow-lg flex items-center justify-center gap-2 transition"
              >
                <Mic size={14} />
                <span>Allow Microphone &amp; Start Talking</span>
              </button>

              <button
                type="button"
                onClick={() => setSkipMicPrompt(true)}
                className="text-[11px] text-[#7c879b] hover:text-[#cbd5e1] transition"
              >
                Use quick commands or text without microphone
              </button>
            </div>
          ) : (
            /* Step 2: Active Siri Orb Stage, Transcript, Reply & Quick Prompts */
            <div className="p-4 space-y-3">
              {/* Live Interactive SHDR-18 Orb Stage */}
              <div className="flex flex-col items-center justify-center pt-1">
                <div className="relative flex items-center justify-center">
                  <div
                    className={`absolute w-32 h-32 rounded-full blur-2xl transition-all duration-300 pointer-events-none ${
                      voice.listening
                        ? 'bg-cyan-400/35 scale-110'
                        : voice.orbState === 'thinking'
                        ? 'bg-indigo-400/35 scale-105'
                        : voice.orbState === 'speaking'
                        ? 'bg-amber-400/35 scale-110'
                        : 'bg-blue-500/20 scale-95'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (voice.orbState === 'speaking') {
                        voice.stopSpeaking();
                      } else {
                        void voice.startListening();
                      }
                    }}
                    className={`relative rounded-full transition-transform active:scale-95 focus:outline-none ${
                      voice.listening ? 'ring-2 ring-cyan-400/80 ring-offset-2 ring-offset-[#0b101b]' : ''
                    }`}
                    title={
                      voice.listening
                        ? 'Tap to stop listening'
                        : voice.orbState === 'speaking'
                        ? 'Tap to stop speaking'
                        : 'Tap orb to talk'
                    }
                    aria-label={voice.listening ? 'Stop listening' : 'Tap orb to speak'}
                  >
                    <Shdr18
                      size={112}
                      state={voice.orbState}
                      volumes={voice.volumes}
                      wrapper="glass"
                      ariaLabel="ReplayDesk Siri Orb"
                    />
                  </button>
                </div>

                {/* Live State & Mic Control Pill */}
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (voice.micPermission === 'denied') {
                        void handleAllowMicAndTalk();
                      } else if (voice.orbState === 'speaking') {
                        voice.stopSpeaking();
                      } else {
                        void voice.startListening();
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition ${
                      voice.listening
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 animate-pulse'
                        : voice.orbState === 'thinking'
                        ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/40'
                        : voice.orbState === 'speaking'
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                        : voice.micPermission === 'denied'
                        ? 'bg-[#f23645]/20 text-[#fca5a5] border border-[#f23645]/40'
                        : 'bg-white/10 hover:bg-white/15 text-[#e2e8f0] border border-white/10'
                    }`}
                  >
                    {voice.listening ? (
                      <>
                        <Square size={10} fill="currentColor" />
                        <span>Listening… Tap to stop</span>
                      </>
                    ) : voice.orbState === 'thinking' ? (
                      <span>Thinking…</span>
                    ) : voice.orbState === 'speaking' ? (
                      <>
                        <Square size={10} fill="currentColor" />
                        <span>Speaking… Tap to stop</span>
                      </>
                    ) : voice.micPermission === 'denied' ? (
                      <>
                        <MicOff size={12} />
                        <span>Retry Microphone Access</span>
                      </>
                    ) : (
                      <>
                        <Mic size={12} className="text-cyan-400" />
                        <span>Tap to Talk</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Error Banner (if mic denied or browser lacks SpeechRecognition) */}
              {voice.micError && (
                <div className="rounded-xl border border-[#f59e0b]/35 bg-[#f59e0b]/10 px-3 py-2 text-[11px] text-[#fde68a]">
                  {voice.micError}
                </div>
              )}

              {/* User Spoken Transcript & Siri Reply Bubble */}
              <div className="space-y-2 max-h-[168px] overflow-y-auto pr-0.5">
                {voice.transcript && (
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-tr-sm bg-[#2962ff]/25 border border-[#2962ff]/40 px-3 py-1.5 text-[11.5px] text-[#dbeafe]">
                      “{voice.transcript}”
                    </div>
                  </div>
                )}

                {voice.orbState === 'thinking' && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl rounded-tl-sm bg-white/5 border border-white/10 px-3 py-2 text-[11.5px] text-indigo-200 flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-ping" />
                      <span>Checking your ReplayDesk workspace…</span>
                    </div>
                  </div>
                )}

                {voice.reply && voice.orbState !== 'thinking' && (
                  <div className="flex justify-start">
                    <div className="max-w-[95%] rounded-2xl rounded-tl-sm bg-[#131c2e] border border-white/10 px-3 py-2 text-[11.5px] leading-relaxed text-[#e2e8f0]">
                      {voice.reply}
                    </div>
                  </div>
                )}

                {!voice.transcript && !voice.reply && voice.orbState === 'idle' && (
                  <p className="text-center text-[11px] text-[#8b9bb4]">
                    Try saying <span className="text-white">“Is there any trades which have been taken?”</span>,{' '}
                    <span className="text-white">“Check my stats”</span>, or{' '}
                    <span className="text-white">“Open my journal”</span>.
                  </p>
                )}
              </div>

              {/* One-Tap Quick Website Commands */}
              <div className="flex flex-wrap gap-1">
                {QUICK_SUGGESTIONS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      void voice.submitQuery(prompt);
                    }}
                    className="px-2 py-1 rounded-lg bg-[#151e30] hover:bg-[#1e2a42] border border-white/10 text-[10px] text-[#cbd5e1] hover:text-white transition truncate max-w-full"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {/* Text Input Fallback / Direct Ask Bar */}
              <form onSubmit={handleTextSubmit} className="flex items-center gap-1.5 pt-0.5">
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Ask ReplayDesk anything on this site…"
                  className="flex-1 h-8 rounded-xl bg-[#070b12] border border-white/15 px-3 text-[11.5px] text-white placeholder-[#64748b] outline-none focus:border-cyan-400/70"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim()}
                  className="w-8 h-8 rounded-xl bg-[#2962ff] hover:bg-[#1e53e5] disabled:opacity-40 text-white flex items-center justify-center transition shrink-0"
                  aria-label="Send command"
                >
                  <Send size={13} />
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Always-Available Floating Siri Orb Pill */}
      <button
        type="button"
        onClick={() => {
          void handleFloatingOrbClick();
        }}
        aria-label="ReplayDesk Siri Voice Assistant"
        title="Talk to ReplayDesk Siri Assistant"
        className={`pointer-events-auto group flex items-center gap-2 rounded-full p-1 pr-3 border backdrop-blur-xl shadow-[0_10px_32px_rgba(0,0,0,0.6)] transition-all hover:scale-[1.03] active:scale-95 ${
          voice.listening
            ? 'bg-[#0c1629]/95 border-cyan-400/70 ring-2 ring-cyan-400/30'
            : voice.orbState === 'thinking'
            ? 'bg-[#0f162b]/95 border-indigo-400/60'
            : voice.orbState === 'speaking'
            ? 'bg-[#1a1520]/95 border-amber-400/60'
            : 'bg-[#0d1320]/90 border-white/15 hover:border-cyan-400/50'
        }`}
      >
        <Shdr18
          size={40}
          state={voice.orbState}
          volumes={voice.volumes}
          wrapper="glass"
          pauseOffscreen={false}
        />
        <div className="flex flex-col items-start text-left">
          <span className="text-[11px] font-semibold leading-tight text-white flex items-center gap-1">
            {voice.listening && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />}
            {statusLabel}
          </span>
          <span className="text-[9.5px] leading-tight text-[#8b9bb4] group-hover:text-[#cbd5e1]">
            {voice.micPermission === 'granted' ? 'Voice ready' : 'Tap to enable mic'}
          </span>
        </div>
      </button>
    </div>
  );
};
