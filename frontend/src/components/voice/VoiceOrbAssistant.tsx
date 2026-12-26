import React, { useEffect, useState } from 'react';
import { Ear, Keyboard, Mic, MicOff, Send, ShieldCheck, Volume2, VolumeX, X } from 'lucide-react';
import { Shdr18 } from '../ui/shdr-18';
import { useVoiceOrb } from '../../hooks/useVoiceOrb';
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

const IDLE_AUTOHIDE_MS = 30000;

export const VoiceOrbAssistant: React.FC<VoiceOrbAssistantProps> = ({ context, onExecuteResult }) => {
  const [typing, setTyping] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [permPromptMinimized, setPermPromptMinimized] = useState(false);

  const voice = useVoiceOrb({
    onTranscript: (text) => evaluateWebsiteVoiceQuery(text, context),
    onNavigate: (_path, result) => onExecuteResult(result),
    defaultVoice: 'atlas',
    wakePhraseEnabled: true,
  });

  const { orbVisible, orbState, listening, dismissOrb, speechUnavailable } = voice;

  // If the browser's speech service can't be reached, fall back to typing (replies stay spoken)
  useEffect(() => {
    if (speechUnavailable) setTyping(true);
  }, [speechUnavailable]);

  // Escape hides the orb
  useEffect(() => {
    if (!orbVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissOrb();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [orbVisible, dismissOrb]);

  // Tuck the orb away after a stretch of inactivity (say "Orb" to bring it back)
  useEffect(() => {
    if (!orbVisible || orbState !== 'idle' || listening || typing) return;
    const id = window.setTimeout(() => dismissOrb(), IDLE_AUTOHIDE_MS);
    return () => window.clearTimeout(id);
  }, [orbVisible, orbState, listening, typing, dismissOrb]);

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = textInput.trim();
    if (!query) return;
    setTextInput('');
    await voice.submitQuery(query);
  };

  // Always bottom-right, lifted above the control strip and the dock when it is open
  const bottomClass = context.dockOpen && context.activeView === 'chart' ? 'bottom-[272px]' : 'bottom-[60px]';

  const showPermissionCard = !orbVisible && voice.micPermission === 'prompt' && !permPromptMinimized;

  const stateLabel = listening
    ? 'Listening'
    : orbState === 'thinking'
    ? voice.taskProgress
      ? `Thinking · ${voice.taskProgress.current > 0 ? `step ${voice.taskProgress.current} of ${voice.taskProgress.total}` : `${voice.taskProgress.total} steps`}`
      : 'Thinking'
    : orbState === 'speaking'
    ? 'Speaking'
    : 'Ready';

  const glow =
    orbState === 'thinking'
      ? 'bg-indigo-400/40'
      : orbState === 'speaking'
      ? 'bg-amber-400/40'
      : listening
      ? 'bg-cyan-400/45'
      : 'bg-blue-400/20';

  const showReplyText = !!voice.reply && (voice.muted || !voice.voiceOutputAvailable);

  return (
    <div className={`fixed ${bottomClass} right-4 z-50 flex flex-col items-end gap-2 pointer-events-none select-none`}>
      {/* First-time microphone permission */}
      {showPermissionCard && (
        <div
          role="dialog"
          aria-label="Enable ReplayDesk voice assistant"
          className="pointer-events-auto w-[300px] rounded-2xl border border-cyan-400/30 bg-[#0b101b]/95 p-4 text-white shadow-[0_20px_60px_rgba(0,0,0,0.7)] backdrop-blur-xl space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-cyan-400" />
              <span className="text-xs font-bold">Allow microphone access</span>
            </div>
            <button
              type="button"
              onClick={() => setPermPromptMinimized(true)}
              className="w-5 h-5 rounded-md flex items-center justify-center text-[#8b9bb4] hover:text-white hover:bg-white/10"
              aria-label="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
          <p className="text-[11.5px] leading-relaxed text-[#94a3b8]">
            Allow the microphone once, then just say <span className="font-semibold text-cyan-300">“{WAKE_WORD_DISPLAY}”</span> anytime and the orb appears and talks back to you.
          </p>
          {voice.micError && (
            <div className="rounded-xl border border-[#f23645]/40 bg-[#f23645]/10 px-2.5 py-1.5 text-[11px] text-[#fca5a5]">
              {voice.micError}
            </div>
          )}
          <button
            type="button"
            onClick={async () => {
              const ok = await voice.requestMicPermission();
              if (ok) setPermPromptMinimized(true);
            }}
            className="w-full py-2 rounded-xl bg-gradient-to-r from-[#2962ff] to-[#06b6d4] text-white text-[11.5px] font-semibold flex items-center justify-center gap-1.5"
          >
            <Mic size={13} />
            <span>Allow Microphone</span>
          </button>
        </div>
      )}

      {/* The orb itself: SHDR-18, bottom right. Floating speech bubble ABOVE shows user's question. */}
      {orbVisible && (
        <div className="pointer-events-auto flex flex-col items-center gap-1.5" aria-label="ReplayDesk voice orb">
          {/* Floating speech bubble showing what Orb is listening to / heard from the user (never Orb's reply text) */}
          {(voice.transcript || listening) && (
            <div
              role="status"
              aria-live="polite"
              data-testid="orb-transcript-bubble"
              className="relative max-w-[280px] rounded-2xl border border-cyan-400/35 bg-[#0b1324]/92 px-3.5 py-2 text-center text-[12px] font-medium leading-snug text-white shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-xl"
            >
              <span>
                {voice.transcript ? `“${voice.transcript}”` : 'Listening…'}
              </span>
              <span
                aria-hidden="true"
                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-[#0b1324]/92 border-r border-b border-cyan-400/35"
              />
            </div>
          )}

          {showReplyText && (
            <div className="max-w-[280px] rounded-2xl bg-[#0d1424]/95 border border-white/10 px-3 py-2 text-[11.5px] leading-relaxed text-[#e2e8f0] shadow-xl">
              {voice.reply}
            </div>
          )}

          {typing && (
            <form onSubmit={handleTextSubmit} className="flex items-center gap-1.5">
              <input
                autoFocus
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type a command…"
                className="w-[230px] h-8 rounded-xl bg-[#070b12]/95 border border-white/15 px-3 text-[11.5px] text-white placeholder-[#64748b] outline-none focus:border-cyan-400/70"
              />
              <button
                type="submit"
                disabled={!textInput.trim()}
                className="w-8 h-8 rounded-xl bg-[#2962ff] disabled:opacity-40 text-white flex items-center justify-center"
                aria-label="Send"
              >
                <Send size={13} />
              </button>
            </form>
          )}

          <div className="relative flex items-center justify-center">
            <div
              className={`absolute w-44 h-44 rounded-full blur-3xl transition-all duration-500 pointer-events-none ${glow} ${
                orbState === 'idle' && !listening ? 'scale-90' : 'scale-110'
              }`}
            />
            <button
              type="button"
              onClick={() => {
                if (orbState === 'speaking') voice.stopSpeaking();
                else if (orbState !== 'thinking') void voice.startListening();
              }}
              className="relative rounded-full focus:outline-none active:scale-95 transition-transform"
              title={listening ? 'Listening… tap to stop' : orbState === 'speaking' ? 'Tap to stop' : 'Tap to talk'}
              aria-label="Voice orb"
            >
              <Shdr18
                size={156}
                state={orbState}
                volumes={voice.volumes}
                pauseOffscreen={false}
                ariaLabel="ReplayDesk voice orb"
              />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border backdrop-blur ${
                listening
                  ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40'
                  : orbState === 'thinking'
                  ? 'bg-indigo-500/15 text-indigo-200 border-indigo-400/40'
                  : orbState === 'speaking'
                  ? 'bg-amber-500/15 text-amber-200 border-amber-400/40'
                  : 'bg-[#0d1422]/80 text-[#94a3b8] border-white/10'
              }`}
            >
              {stateLabel}
            </span>
            <button
              type="button"
              onClick={() => setTyping((t) => !t)}
              className="w-6 h-6 rounded-full bg-[#0d1422]/80 border border-white/10 text-[#94a3b8] hover:text-white flex items-center justify-center"
              title="Type instead"
              aria-label="Type a command"
            >
              <Keyboard size={11} />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !voice.muted;
                voice.setMuted(next);
                if (next) voice.stopSpeaking();
              }}
              className="w-6 h-6 rounded-full bg-[#0d1422]/80 border border-white/10 text-[#94a3b8] hover:text-white flex items-center justify-center"
              title={voice.muted ? 'Unmute voice' : 'Mute voice'}
              aria-label={voice.muted ? 'Unmute voice' : 'Mute voice'}
            >
              {voice.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
            </button>
            <button
              type="button"
              onClick={() => dismissOrb()}
              className="w-6 h-6 rounded-full bg-[#0d1422]/80 border border-white/10 text-[#94a3b8] hover:text-white flex items-center justify-center"
              title={`Hide (say “${WAKE_WORD_DISPLAY}” to bring it back)`}
              aria-label="Hide orb"
            >
              <X size={12} />
            </button>
          </div>

          {voice.micError && (
            <div className="max-w-[260px] rounded-xl border border-[#f59e0b]/35 bg-[#f59e0b]/10 px-2.5 py-1.5 text-[10.5px] text-[#fde68a]">
              {voice.micError}
            </div>
          )}
        </div>
      )}

      {/* Quiet standby chip while the orb is hidden */}
      {!orbVisible && !showPermissionCard && (
        <button
          type="button"
          onClick={() => {
            if (voice.micPermission === 'prompt') setPermPromptMinimized(false);
            else void voice.summonOrb(true);
          }}
          className="pointer-events-auto h-7 px-2.5 rounded-full border border-white/12 bg-[#0d1422]/80 backdrop-blur-md shadow-lg flex items-center gap-1.5 text-[10.5px] font-medium text-[#8b9bb4] hover:text-white transition"
          title={`Say “${WAKE_WORD_DISPLAY}”, or click to open the orb`}
        >
          {voice.wakeStandbyActive ? (
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
          ) : voice.micPermission === 'denied' ? (
            <MicOff size={11} className="text-[#f23645]" />
          ) : (
            <Ear size={11} className="text-cyan-400" />
          )}
          <span>{voice.micPermission === 'prompt' ? `Enable “${WAKE_WORD_DISPLAY}”` : `Say “${WAKE_WORD_DISPLAY}”`}</span>
        </button>
      )}
    </div>
  );
};
