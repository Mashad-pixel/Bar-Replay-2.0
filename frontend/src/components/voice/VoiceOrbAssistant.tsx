import React, { useEffect, useState } from 'react';
import {
  Ear,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Shdr18 } from '../ui/shdr-18';
import { useVoiceOrb } from '../../hooks/useVoiceOrb';
import { VOICE_PRESETS, type VoicePresetId } from '../../lib/orb-voices';
import {
  evaluateWebsiteVoiceQuery,
  WAKE_WORD_DISPLAY,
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
  const [textInput, setTextInput] = useState('');
  const [permPromptMinimized, setPermPromptMinimized] = useState(false);

  const voice = useVoiceOrb({
    onTranscript: (text) => evaluateWebsiteVoiceQuery(text, context),
    onNavigate: (_path, result) => {
      onExecuteResult(result);
    },
    defaultVoice: 'atlas',
    wakePhraseEnabled: true,
  });

  // Allow dismissing the visible Siri Orb cleanly with Escape
  const { orbVisible, dismissOrb } = voice;
  useEffect(() => {
    if (!orbVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissOrb();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [orbVisible, dismissOrb]);

  const handleAllowMicForWakeWord = async () => {
    const granted = await voice.requestMicPermission();
    if (granted) {
      setPermPromptMinimized(true);
    }
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    const query = textInput.trim();
    setTextInput('');
    await voice.submitQuery(query);
  };

  // Position clear of the Y-axis price scale on Chart view and above the bottom dock when expanded
  const bottomClass =
    context.activeView === 'chart'
      ? context.dockOpen
        ? 'bottom-[292px]'
        : 'bottom-[66px]'
      : 'bottom-9';
  const rightClass = context.activeView === 'chart' ? 'right-[76px]' : 'right-5';

  const showInitialPermissionCard =
    !voice.orbVisible &&
    voice.micPermission === 'prompt' &&
    !permPromptMinimized;

  return (
    <div
      className={`fixed ${bottomClass} ${rightClass} z-50 flex flex-col items-end pointer-events-none select-none`}
    >
      {/* 1. First-Time Microphone Permission Card (enables hands-free "Hey, help me" wake command) */}
      {showInitialPermissionCard && (
        <div
          role="dialog"
          aria-label="Enable ReplayDesk Voice Assistant Microphone"
          className="pointer-events-auto w-[316px] rounded-2xl border border-cyan-400/30 bg-[#0b101b]/95 text-white p-4 shadow-[0_20px_60px_rgba(0,0,0,0.75)] backdrop-blur-xl space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-cyan-400 shrink-0" />
              <span className="text-xs font-bold tracking-tight text-white">
                Allow Microphone Access
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPermPromptMinimized(true)}
              className="w-5 h-5 rounded-md flex items-center justify-center text-[#8b9bb4] hover:text-white hover:bg-white/10"
              aria-label="Minimize permission prompt"
            >
              <X size={13} />
            </button>
          </div>

          <p className="text-[11.5px] leading-relaxed text-[#94a3b8]">
            Allow microphone access once so you can summon the ReplayDesk Siri Orb anytime while working just by saying{' '}
            <span className="text-cyan-300 font-semibold">“{WAKE_WORD_DISPLAY}”</span>.
          </p>

          {voice.micError && (
            <div className="rounded-xl border border-[#f23645]/40 bg-[#f23645]/10 px-2.5 py-1.5 text-[11px] text-[#fca5a5]">
              {voice.micError}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void handleAllowMicForWakeWord();
              }}
              className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-[#2962ff] to-[#06b6d4] hover:opacity-95 text-white text-[11.5px] font-semibold shadow flex items-center justify-center gap-1.5 transition"
            >
              <Mic size={13} />
              <span>Allow Microphone</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPermPromptMinimized(true);
                void voice.summonOrb(false);
              }}
              className="py-2 px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-[#cbd5e1] transition"
            >
              Text mode
            </button>
          </div>
        </div>
      )}

      {/* 2. Summoned Siri Orb HUD (Appears when the user says "Hey, help me"!) */}
      {voice.orbVisible && (
        <div
          role="dialog"
          aria-label="ReplayDesk Siri Voice Assistant"
          className="pointer-events-auto w-[340px] sm:w-[368px] rounded-3xl border border-white/15 bg-[#0b101b]/95 text-white shadow-[0_24px_70px_rgba(0,0,0,0.8)] backdrop-blur-xl overflow-hidden transition-all"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-gradient-to-r from-[#11192b] via-[#0d1424] to-[#11192b]">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles size={14} className="text-cyan-400 shrink-0" />
              <span className="text-xs font-semibold tracking-tight text-white truncate">
                ReplayDesk Orb
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-400/25">
                “{WAKE_WORD_DISPLAY}”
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
                onClick={() => voice.dismissOrb()}
                className="w-6 h-6 rounded-lg flex items-center justify-center text-[#94a3b8] hover:text-white hover:bg-white/10 transition"
                title={`Hide orb (say "${WAKE_WORD_DISPLAY}" to summon again)`}
                aria-label="Hide voice assistant orb"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Active SHDR-18 Orb Centerpiece, Live Transcript, Reply & Controls */}
          <div className="p-4 space-y-3">
            <div className="flex flex-col items-center justify-center pt-1">
              <div className="relative flex items-center justify-center">
                <div
                  className={`absolute w-32 h-32 rounded-full blur-2xl transition-all duration-300 pointer-events-none ${
                    voice.listening
                      ? 'bg-cyan-400/40 scale-110'
                      : voice.orbState === 'thinking'
                      ? 'bg-indigo-400/40 scale-105'
                      : voice.orbState === 'speaking'
                      ? 'bg-amber-400/40 scale-110'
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
                    size={116}
                    state={voice.orbState}
                    volumes={voice.volumes}
                    wrapper="glass"
                    pauseOffscreen={false}
                    ariaLabel="ReplayDesk Siri Orb"
                  />
                </button>
              </div>

              {/* Status & Mic Button */}
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (voice.micPermission !== 'granted') {
                      void voice.startListening();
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
                      <span>Allow Microphone Access</span>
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

            {voice.micError && (
              <div className="rounded-xl border border-[#f59e0b]/35 bg-[#f59e0b]/10 px-3 py-2 text-[11px] text-[#fde68a]">
                {voice.micError}
              </div>
            )}

            {/* Conversation Transcript & Answer Bubbles */}
            <div className="space-y-2 max-h-[164px] overflow-y-auto pr-0.5">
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
                  Ask anything on ReplayDesk—try <span className="text-white">“Is there any trades which have been taken?”</span>,{' '}
                  <span className="text-white">“Check my stats”</span>, or{' '}
                  <span className="text-white">“Open my journal”</span>.
                </p>
              )}
            </div>

            {/* Quick Suggestion Chips */}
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

            {/* Text Input Fallback */}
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
        </div>
      )}

      {/* 3. Unobtrusive Standby Status Chip when Orb is Hidden (listening for "Hey, help me") */}
      {!voice.orbVisible && !showInitialPermissionCard && (
        <div className="pointer-events-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (voice.micPermission === 'prompt') {
                setPermPromptMinimized(false);
              } else {
                void voice.summonOrb(true);
              }
            }}
            className={`h-7 px-2.5 rounded-full border backdrop-blur-md shadow-lg flex items-center gap-1.5 text-[10.5px] font-medium transition ${
              voice.wakeStandbyActive
                ? 'bg-[#0d1422]/85 border-cyan-400/35 text-[#cbd5e1] hover:text-white hover:border-cyan-400/70'
                : 'bg-[#0d1422]/80 border-white/15 text-[#8b9bb4] hover:text-white'
            }`}
            title={
              voice.micPermission === 'granted'
                ? `Listening for "${WAKE_WORD_DISPLAY}" (or click to open orb)`
                : 'Enable microphone for "Hey, help me" voice command'
            }
          >
            {voice.wakeStandbyActive ? (
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
            ) : voice.micPermission === 'denied' ? (
              <MicOff size={11} className="text-[#f23645]" />
            ) : (
              <Ear size={11} className="text-cyan-400" />
            )}
            <span>
              {voice.micPermission === 'granted' && voice.speechSupported
                ? `Say “${WAKE_WORD_DISPLAY}”`
                : voice.micPermission === 'prompt'
                ? `Enable “${WAKE_WORD_DISPLAY}”`
                : 'Open Assistant'}
            </span>
          </button>

          {voice.micPermission === 'granted' && voice.speechSupported && (
            <button
              type="button"
              onClick={() => voice.setWakeEnabled(!voice.wakeEnabled)}
              className={`w-7 h-7 rounded-full border backdrop-blur-md flex items-center justify-center transition ${
                voice.wakeEnabled
                  ? 'bg-[#0d1422]/85 border-white/15 text-cyan-400 hover:bg-[#162036]'
                  : 'bg-[#0d1422]/80 border-white/10 text-[#64748b] hover:text-white'
              }`}
              title={voice.wakeEnabled ? 'Pause "Hey, help me" wake listener' : 'Resume "Hey, help me" wake listener'}
              aria-label={voice.wakeEnabled ? 'Pause wake word listener' : 'Resume wake word listener'}
            >
              {voice.wakeEnabled ? <Mic size={11} /> : <MicOff size={11} />}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
