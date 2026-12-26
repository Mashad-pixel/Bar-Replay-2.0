"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OrbState } from "../components/ui/orbkit-core";
import { assignDistinctVoices, VOICE_PRESETS, type VoicePresetId } from "../lib/orb-voices";
import { parseWakeWord, WAKE_WORD_DISPLAY, type VoiceActionResult } from "../lib/voiceAssistant";

export type { VoiceActionResult };
export type MicPermissionState = "prompt" | "granted" | "denied" | "unsupported";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex?: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
  readonly message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;
type InternalMode = "idle" | "wake_standby" | "command_listening" | "thinking" | "speaking";
type AfterSpeakAction = "standby" | "listen_command" | "dismiss";

const MIC_PERMISSION_STORAGE_KEY = "replaydesk_orb_mic_granted";

function describeSpeechNetworkProblem(): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "You appear to be offline. Voice recognition needs an internet connection. You can type a command instead and I'll still answer in voice.";
  }
  const isBrave = typeof navigator !== "undefined" && !!(navigator as unknown as { brave?: unknown }).brave;
  if (isBrave) {
    return "Brave blocks the speech service that voice recognition uses. Use Chrome or Edge for voice, or type a command and I'll still answer in voice.";
  }
  return "Your browser can't reach its speech service (Chrome and Edge send audio to Google's servers). Check your internet, VPN, firewall or ad-blocker. You can type a command instead and I'll still answer in voice.";
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function readStoredMicGranted(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(MIC_PERMISSION_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function writeStoredMicGranted(granted: boolean): void {
  try {
    if (typeof window === "undefined") return;
    if (granted) window.localStorage.setItem(MIC_PERMISSION_STORAGE_KEY, "true");
    else window.localStorage.removeItem(MIC_PERMISSION_STORAGE_KEY);
  } catch {
    // storage unavailable
  }
}

export function useVoiceOrb(options: {
  onTranscript: (text: string) => Promise<VoiceActionResult>;
  onNavigate?: (path: string, result: VoiceActionResult) => void;
  onWake?: () => void;
  defaultVoice?: VoicePresetId;
  wakePhraseEnabled?: boolean;
  thinkingDelayMs?: number;
}) {
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [orbVisible, setOrbVisible] = useState<boolean>(false);
  const orbVisibleRef = useRef<boolean>(false);
  orbVisibleRef.current = orbVisible;
  const [voiceId, setVoiceId] = useState<VoicePresetId>(options.defaultVoice ?? "nova");
  const [inputVol, setInputVol] = useState(0);
  const [outputVol, setOutputVol] = useState(0.15);
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState("");
  const [listening, setListening] = useState(false);
  const [taskProgress, setTaskProgress] = useState<{ current: number; total: number } | null>(null);
  const [speechUnavailable, setSpeechUnavailable] = useState(false);
  const voiceOutputAvailable =
    typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  const [wakeStandbyActive, setWakeStandbyActive] = useState(false);
  const [wakeEnabled, setWakeEnabled] = useState<boolean>(options.wakePhraseEnabled ?? false);
  const [muted, setMuted] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null);
  const [micPermission, setMicPermission] = useState<MicPermissionState>(() => {
    if (typeof navigator === "undefined") return "prompt";
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      return "unsupported";
    }
    return readStoredMicGranted() ? "granted" : "prompt";
  });

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const modeRef = useRef<InternalMode>("idle");
  const mountedRef = useRef<boolean>(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const utterancesRef = useRef<SpeechSynthesisUtterance[]>([]);
  const speakIdRef = useRef<number>(0);
  const networkFailRef = useRef<number>(0);
  const rafRef = useRef<number>(0);
  const pulseRafRef = useRef<number>(0);
  const speakWatchdogRef = useRef<number>(0);
  const wakeRestartTimerRef = useRef<number>(0);
  const wakeBackoffMsRef = useRef<number>(300);
  const gestureRetryAttachedRef = useRef<boolean>(false);

  const latestTranscriptRef = useRef<string>("");
  const handledFinalRef = useRef<boolean>(false);

  const voiceMapRef = useRef<Partial<Record<VoicePresetId, SpeechSynthesisVoice>>>({});
  const voiceIdRef = useRef<VoicePresetId>(voiceId);
  voiceIdRef.current = voiceId;
  const mutedRef = useRef<boolean>(muted);
  mutedRef.current = muted;
  const wakeEnabledRef = useRef<boolean>(wakeEnabled);
  wakeEnabledRef.current = wakeEnabled;
  const micPermissionRef = useRef<MicPermissionState>(micPermission);
  micPermissionRef.current = micPermission;

  // Forward-declared callbacks stored in refs so mutually recursive transitions stay stable
  const startWakeStandbyRef = useRef<() => void>(() => {});
  const startCommandListeningRef = useRef<() => Promise<void>>(async () => {});

  const clearWakeTimer = useCallback(() => {
    if (wakeRestartTimerRef.current) {
      window.clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = 0;
    }
  }, []);

  const stopAudioMeter = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setInputVol(0);
  }, []);

  const stopActiveRecognition = useCallback(() => {
    clearWakeTimer();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          // ignore
        }
      }
    }
    setWakeStandbyActive(false);
  }, [clearWakeTimer]);

  const scheduleWakeStandby = useCallback(
    (delayMs = 280) => {
      clearWakeTimer();
      if (!mountedRef.current) return;
      if (!wakeEnabledRef.current || micPermissionRef.current !== "granted") return;
      if (typeof document !== "undefined" && document.hidden) return;

      wakeRestartTimerRef.current = window.setTimeout(() => {
        wakeRestartTimerRef.current = 0;
        if (!mountedRef.current) return;
        if (modeRef.current === "idle" && wakeEnabledRef.current && micPermissionRef.current === "granted") {
          startWakeStandbyRef.current();
        }
      }, delayMs);
    },
    [clearWakeTimer]
  );

  const stopSpeaking = useCallback(
    (resumeStandby = true) => {
      if (speakWatchdogRef.current) {
        window.clearTimeout(speakWatchdogRef.current);
        speakWatchdogRef.current = 0;
      }
      cancelAnimationFrame(pulseRafRef.current);
      utteranceRef.current = null;
      speakIdRef.current += 1;
      utterancesRef.current = [];
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      setOutputVol(0.15);
      if (modeRef.current === "speaking") {
        modeRef.current = "idle";
      }
      setOrbState((prev) => (prev === "speaking" ? "idle" : prev));
      if (resumeStandby) {
        scheduleWakeStandby(240);
      }
    },
    [scheduleWakeStandby]
  );

  const stopMic = useCallback(
    (resumeStandby = true) => {
      stopActiveRecognition();
      stopAudioMeter();
      setListening(false);
      if (modeRef.current === "command_listening" || modeRef.current === "wake_standby") {
        modeRef.current = "idle";
      }
      if (resumeStandby) {
        scheduleWakeStandby(280);
      }
    },
    [scheduleWakeStandby, stopActiveRecognition, stopAudioMeter]
  );

  const finishSpeaking = useCallback(
    (afterAction: AfterSpeakAction) => {
      if (speakWatchdogRef.current) {
        window.clearTimeout(speakWatchdogRef.current);
        speakWatchdogRef.current = 0;
      }
      cancelAnimationFrame(pulseRafRef.current);
      utteranceRef.current = null;
      if (!mountedRef.current) return;

      setOutputVol(0.15);
      setOrbState("idle");
      modeRef.current = "idle";

      if (afterAction === "dismiss") {
        setOrbVisible(false);
        scheduleWakeStandby(260);
      } else if (afterAction === "listen_command") {
        // Short acoustic settle delay so the mic never picks up speaker tail echo
        window.setTimeout(() => {
          if (mountedRef.current && modeRef.current === "idle") {
            void startCommandListeningRef.current();
          }
        }, 90);
      } else {
        scheduleWakeStandby(140);
      }
    },
    [scheduleWakeStandby]
  );

  const speak = useCallback(
    (text: string, overrideVoiceId?: VoicePresetId, afterAction: AfterSpeakAction = "standby") => {
      const id = overrideVoiceId ?? voiceIdRef.current;
      const preset = VOICE_PRESETS.find((v) => v.id === id) ?? VOICE_PRESETS[0];

      stopActiveRecognition();
      stopAudioMeter();
      setListening(false);
      if (speakWatchdogRef.current) {
        window.clearTimeout(speakWatchdogRef.current);
        speakWatchdogRef.current = 0;
      }
      cancelAnimationFrame(pulseRafRef.current);

      modeRef.current = "speaking";
      setOrbState("speaking");
      setReply(text);

      if (mutedRef.current || typeof window === "undefined" || !("speechSynthesis" in window)) {
        setOutputVol(0.65);
        speakWatchdogRef.current = window.setTimeout(() => {
          finishSpeaking(afterAction);
        }, 900);
        return;
      }

      if (!Object.keys(voiceMapRef.current).length) {
        voiceMapRef.current = assignDistinctVoices();
      }

      const wasBusy =
        window.speechSynthesis.speaking || window.speechSynthesis.pending;
      try {
        if (wasBusy) window.speechSynthesis.cancel();
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      } catch {
        // ignore
      }

      // Chromium silently stops utterances longer than ~15s, so long answers are queued sentence by sentence.
      const sentences = (text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [text])
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const chunks: string[] = [];
      for (const s of sentences) {
        const last = chunks[chunks.length - 1];
        if (last !== undefined && last.length + s.length < 90) chunks[chunks.length - 1] = `${last} ${s}`;
        else chunks.push(s);
      }
      if (chunks.length === 0) chunks.push(text);

      let settled = false;
      const myId = ++speakIdRef.current;
      const settle = () => {
        if (settled || speakIdRef.current !== myId) return;
        settled = true;
        utterancesRef.current = [];
        finishSpeaking(afterAction);
      };

      const pulse = (t: number) => {
        setOutputVol(0.55 + 0.35 * Math.abs(Math.sin(t * 0.008)));
        pulseRafRef.current = requestAnimationFrame(pulse);
      };

      const matched = voiceMapRef.current[id];
      const utts = chunks.map((chunk, idx) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.lang = "en-US";
        if (matched) u.voice = matched;
        u.rate = preset.rate;
        u.pitch = preset.pitch;
        u.volume = preset.volume;
        if (idx === 0) {
          u.onstart = () => {
            if (speakIdRef.current !== myId) return;
            cancelAnimationFrame(pulseRafRef.current);
            pulseRafRef.current = requestAnimationFrame(pulse);
          };
        }
        if (idx === chunks.length - 1) u.onend = settle;
        u.onerror = () => {
          if (idx === chunks.length - 1) settle();
        };
        return u;
      });
      // Pin references so Chromium never garbage-collects them before `onend` fires
      utterancesRef.current = utts;
      utteranceRef.current = utts[utts.length - 1];

      // Safety watchdog in case an OS speech driver fails to fire `onend`
      const maxSpeechMs = Math.max(4500, Math.min(150000, text.length * 110));
      speakWatchdogRef.current = window.setTimeout(settle, maxSpeechMs);

      const dispatchSpeak = () => {
        if (settled || speakIdRef.current !== myId) return;
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
          for (const u of utts) window.speechSynthesis.speak(u);
          // Start visual pulsing immediately in case the browser delays `onstart`
          if (!pulseRafRef.current) pulseRafRef.current = requestAnimationFrame(pulse);
        } catch {
          settle();
        }
      };

      // Chrome silently drops `speak()` if called on the same tick as `cancel()`
      if (wasBusy) {
        window.setTimeout(dispatchSpeak, 30);
      } else {
        dispatchSpeak();
      }
    },
    [finishSpeaking, stopActiveRecognition, stopAudioMeter]
  );

  const submitQuery = useCallback(
    async (rawText: string, displayTranscript?: string) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      stopMic(false);
      stopSpeaking(false);
      setOrbVisible(true);
      setMicError(null);
      setTranscript((displayTranscript ?? cleaned).trim());
      modeRef.current = "thinking";
      setOrbState("thinking");

      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
      const minThinkMs = optionsRef.current.thinkingDelayMs ?? 120;
      const startedAt = Date.now();
      setTaskProgress(null);

      try {
        const res = await optionsRef.current.onTranscript(cleaned);
        if (!mountedRef.current) return;

        // Bigger tasks (several steps) get a longer, visible thinking phase before anything runs
        const total = res.stepCount ?? 1;
        if (total > 1) setTaskProgress({ current: 0, total });
        const wait = Math.max(minThinkMs, res.thinkMs ?? 0) - (Date.now() - startedAt);
        if (wait > 0) await sleep(wait);
        if (!mountedRef.current) return;

        const cmds = res.commands && res.commands.length > 0 ? res.commands : res.command ? [res.command] : [];
        const isDismiss = cmds.length === 1 && cmds[0].type === "dismiss_orb";
        if (!isDismiss) {
          if (cmds.length === 0 && res.path) {
            optionsRef.current.onNavigate?.(res.path, res);
          }
          for (let i = 0; i < cmds.length; i++) {
            if (!mountedRef.current) return;
            if (cmds[i].type === "dismiss_orb") continue;
            if (total > 1) setTaskProgress({ current: Math.min(total, i + 1), total });
            optionsRef.current.onNavigate?.(res.path ?? "", { ...res, command: cmds[i], commands: undefined });
            if (cmds.length > 1 && i < cmds.length - 1) await sleep(1100);
          }
        }
        setTaskProgress(null);
        // Stay open and keep listening until the user explicitly dismisses Orb ("exit", "go", "thank you, you can leave", etc.)
        speak(res.reply, undefined, isDismiss ? "dismiss" : "listen_command");
      } catch (err) {
        if (!mountedRef.current) return;
        setTaskProgress(null);
        const msg = err instanceof Error ? err.message : "Something went wrong while checking ReplayDesk.";
        speak(msg, undefined, "listen_command");
      }
    },
    [speak, stopMic, stopSpeaking]
  );

  const startAudioMeter = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || modeRef.current !== "command_listening") {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      writeStoredMicGranted(true);
      setMicPermission("granted");
      streamRef.current = stream;

      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;

      const ctx = new AudioContextCtor();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const pump = () => {
        if (modeRef.current !== "command_listening") return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        setInputVol(Math.min(1, Math.sqrt(sum / data.length) * 4.5));
        rafRef.current = requestAnimationFrame(pump);
      };
      rafRef.current = requestAnimationFrame(pump);
    } catch (err) {
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        writeStoredMicGranted(false);
        setMicPermission("denied");
        setMicError(
          "Microphone access was denied. Please allow microphone access in your browser settings to talk to ReplayDesk."
        );
      }
    }
  }, []);

  const startCommandListening = useCallback(async () => {
    stopActiveRecognition();
    stopSpeaking(false);
    stopAudioMeter();
    setMicError(null);
    setOrbVisible(true);
    latestTranscriptRef.current = "";
    handledFinalRef.current = false;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicPermission("unsupported");
      setMicError("Microphone input is unavailable in this browser. Use the command box below.");
      return;
    }

    const SR = getSpeechRecognitionCtor();
    if (!SR) {
      setSpeechSupported(false);
      setMicError(
        "Live speech recognition is not supported by this browser (use Chrome, Edge, or Safari for voice, or type below)."
      );
      return;
    }

    // Ensure microphone permission is granted first
    if (micPermissionRef.current !== "granted") {
      try {
        const permStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        permStream.getTracks().forEach((t) => t.stop());
        writeStoredMicGranted(true);
        micPermissionRef.current = "granted";
        setMicPermission("granted");
      } catch (err) {
        const name = (err as { name?: string })?.name || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          writeStoredMicGranted(false);
          setMicPermission("denied");
          setMicError(
            "Microphone access was denied. Allow microphone access in your browser settings to use voice commands."
          );
        } else {
          setMicError("Unable to access microphone. Check your audio input device or type a command below.");
        }
        return;
      }
    }

    modeRef.current = "command_listening";
    setTranscript("");
    setListening(true);

    // Run live RMS volume meter in parallel so SHDR-18 reacts visually to the user's voice
    void startAudioMeter();

    const rec = new SR();
    recognitionRef.current = rec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;

    rec.onresult = (ev: SpeechRecognitionEventLike) => {
      const results = Array.from(ev.results);
      const text = results.map((r) => r[0]?.transcript ?? "").join("").trim();
      latestTranscriptRef.current = text;
      setTranscript(text);
      if (networkFailRef.current > 0) {
        networkFailRef.current = 0;
        setSpeechUnavailable(false);
        setMicError(null);
      }

      const last = results[results.length - 1];
      if (last && last.isFinal && !handledFinalRef.current && text.length > 0) {
        handledFinalRef.current = true;
        void submitQuery(text);
      }
    };

    rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
        writeStoredMicGranted(false);
        setMicPermission("denied");
        setMicError("Microphone or speech recognition permission was blocked by the browser.");
        stopMic(false);
        return;
      }
      if (ev?.error === "network") {
        networkFailRef.current += 1;
        stopMic(false);
        if (networkFailRef.current < 3 && typeof navigator !== "undefined" && navigator.onLine !== false) {
          // Transient hiccup: quietly try again
          window.setTimeout(() => {
            if (mountedRef.current && modeRef.current === "idle") void startCommandListeningRef.current();
          }, 700);
        } else {
          setSpeechUnavailable(true);
          setMicError(describeSpeechNetworkProblem());
        }
        return;
      }
      if (ev?.error && ev.error !== "no-speech" && ev.error !== "aborted") {
        setMicError(`Voice recognition paused (${ev.error}). Tap the orb or say "${WAKE_WORD_DISPLAY}".`);
      }
      stopMic(true);
    };

    rec.onend = () => {
      const pending = latestTranscriptRef.current.trim();
      if (!handledFinalRef.current && pending.length > 0) {
        handledFinalRef.current = true;
        void submitQuery(pending);
      } else if (orbVisibleRef.current && modeRef.current === "command_listening") {
        // Keep listening continuously while Orb is open until the user says "exit" / "go" / "thank you, you can leave"
        stopAudioMeter();
        modeRef.current = "idle";
        window.setTimeout(() => {
          if (mountedRef.current && orbVisibleRef.current && modeRef.current === "idle") {
            void startCommandListeningRef.current();
          }
        }, 250);
      } else {
        stopMic(true);
      }
    };

    try {
      rec.start();
    } catch {
      stopMic(true);
    }
  }, [startAudioMeter, stopActiveRecognition, stopAudioMeter, stopMic, stopSpeaking, submitQuery]);

  startCommandListeningRef.current = startCommandListening;

  const startWakeStandby = useCallback(() => {
    clearWakeTimer();
    if (!mountedRef.current) return;
    if (!wakeEnabledRef.current || micPermissionRef.current !== "granted") return;
    if (modeRef.current !== "idle") return;
    if (typeof document !== "undefined" && document.hidden) return;

    const SR = getSpeechRecognitionCtor();
    if (!SR) {
      setSpeechSupported(false);
      return;
    }

    stopActiveRecognition();
    modeRef.current = "wake_standby";

    let wakeMatchedInTurn = false;
    let wakeRemainderInTurn = "";
    let wakeHandled = false;
    let wakeInterimTimer = 0;

    const clearInterimTimer = () => {
      if (wakeInterimTimer) {
        window.clearTimeout(wakeInterimTimer);
        wakeInterimTimer = 0;
      }
    };

    const handleFinalWake = (remainder: string, rawHeard?: string) => {
      clearInterimTimer();
      if (wakeHandled || !mountedRef.current) return;
      wakeHandled = true;
      stopActiveRecognition();
      modeRef.current = "idle";
      setOrbVisible(true);
      optionsRef.current.onWake?.();

      const display = (rawHeard || (remainder ? `${WAKE_WORD_DISPLAY}, ${remainder}` : WAKE_WORD_DISPLAY)).trim();
      if (remainder.length > 0) {
        void submitQuery(remainder, display);
      } else {
        setTranscript(display);
        speak("Yes, I'm here. What do you need?", undefined, "listen_command");
      }
    };

    const rec = new SR();
    recognitionRef.current = rec;
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;

    rec.onresult = (ev: SpeechRecognitionEventLike) => {
      wakeBackoffMsRef.current = 300;
      if (networkFailRef.current > 0) {
        networkFailRef.current = 0;
        setSpeechUnavailable(false);
        setMicError(null);
      }
      const total = ev.results.length;
      if (total === 0) return;

      // Join a rolling 3-segment window so a brief pause between "Hey" and "help me" still matches
      const windowStart = Math.max(0, total - 3);
      const windowChunks: string[] = [];
      for (let i = windowStart; i < total; i++) {
        const piece = (ev.results[i]?.[0]?.transcript ?? "").trim();
        if (piece) windowChunks.push(piece);
      }
      const combined = windowChunks.join(" ").trim();
      if (!combined) return;

      const parsed = parseWakeWord(combined);
      if (parsed.matched) {
        wakeMatchedInTurn = true;
        wakeRemainderInTurn = parsed.remainder;
        // Pop the orb onto the screen immediately on interim wake detection and show exact heard phrase
        setOrbVisible(true);
        optionsRef.current.onWake?.();
        setTranscript(combined);

        const latestSegment = ev.results[total - 1];
        if (latestSegment?.isFinal) {
          handleFinalWake(parsed.remainder, combined);
        } else {
          // Chrome can stall on interim results with room noise; fire wake after a brief settle pause
          clearInterimTimer();
          const capturedRemainder = parsed.remainder;
          const capturedRaw = combined;
          wakeInterimTimer = window.setTimeout(() => {
            handleFinalWake(capturedRemainder, capturedRaw);
          }, 420);
        }
      }
    };

    rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
      clearInterimTimer();
      setWakeStandbyActive(false);
      recognitionRef.current = null;
      modeRef.current = "idle";

      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
        // Distinguish real permission denial from browser requiring one user gesture after tab reload
        if (typeof navigator !== "undefined" && navigator.permissions?.query) {
          navigator.permissions
            .query({ name: "microphone" as PermissionName })
            .then((status) => {
              if (!mountedRef.current) return;
              if (status.state === "denied") {
                writeStoredMicGranted(false);
                setMicPermission("denied");
              } else if (!gestureRetryAttachedRef.current) {
                gestureRetryAttachedRef.current = true;
                const retryOnGesture = () => {
                  gestureRetryAttachedRef.current = false;
                  window.removeEventListener("pointerdown", retryOnGesture);
                  window.removeEventListener("click", retryOnGesture);
                  window.removeEventListener("touchstart", retryOnGesture);
                  window.removeEventListener("keydown", retryOnGesture);
                  scheduleWakeStandby(100);
                };
                window.addEventListener("pointerdown", retryOnGesture, { once: true });
                window.addEventListener("click", retryOnGesture, { once: true });
                window.addEventListener("touchstart", retryOnGesture, { once: true });
                window.addEventListener("keydown", retryOnGesture, { once: true });
              }
            })
            .catch(() => {
              writeStoredMicGranted(false);
              setMicPermission("denied");
            });
        }
        return;
      }

      if (ev?.error === "aborted") return;
      if (ev?.error === "network") {
        networkFailRef.current += 1;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          setSpeechUnavailable(true);
          setMicError(describeSpeechNetworkProblem());
          return;
        }
        // In background standby, back off gently and keep trying so "Orb" recovers automatically
        wakeBackoffMsRef.current = Math.min(8000, wakeBackoffMsRef.current * 1.8);
        scheduleWakeStandby(wakeBackoffMsRef.current);
        return;
      }
      wakeBackoffMsRef.current = Math.min(2000, wakeBackoffMsRef.current * 1.6);
      scheduleWakeStandby(wakeBackoffMsRef.current);
    };

    rec.onend = () => {
      clearInterimTimer();
      setWakeStandbyActive(false);
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
      if (wakeMatchedInTurn && !wakeHandled) {
        handleFinalWake(wakeRemainderInTurn);
        return;
      }
      if (modeRef.current === "wake_standby") {
        modeRef.current = "idle";
      }
      if (modeRef.current === "idle") {
        scheduleWakeStandby(wakeBackoffMsRef.current);
      }
    };

    try {
      rec.start();
      setWakeStandbyActive(true);
    } catch {
      setWakeStandbyActive(false);
      recognitionRef.current = null;
      modeRef.current = "idle";
      wakeBackoffMsRef.current = Math.min(2000, wakeBackoffMsRef.current * 1.6);
      scheduleWakeStandby(wakeBackoffMsRef.current);
    }
  }, [clearWakeTimer, scheduleWakeStandby, speak, stopActiveRecognition, submitQuery]);

  startWakeStandbyRef.current = startWakeStandby;

  const requestMicPermission = useCallback(async (): Promise<boolean> => {
    setMicError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicPermission("unsupported");
      setMicError("Microphone access is not supported in this browser. You can still type commands below.");
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      writeStoredMicGranted(true);
      micPermissionRef.current = "granted";
      setMicPermission("granted");
      setMicError(null);
      if (wakeEnabledRef.current && modeRef.current === "idle") {
        scheduleWakeStandby(120);
      }
      return true;
    } catch (err) {
      writeStoredMicGranted(false);
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        micPermissionRef.current = "denied";
        setMicPermission("denied");
        setMicError(
          "Microphone permission was denied. Allow microphone access in your browser's site settings, then try again."
        );
      } else {
        setMicError("Could not access a microphone device. Check that your microphone is connected.");
      }
      return false;
    }
  }, [scheduleWakeStandby]);

  const startListening = useCallback(async () => {
    if (listening) {
      stopMic(true);
      return;
    }
    networkFailRef.current = 0;
    setSpeechUnavailable(false);
    await startCommandListening();
  }, [listening, startCommandListening, stopMic]);

  const summonOrb = useCallback(
    async (listenImmediately = true) => {
      setOrbVisible(true);
      if (listenImmediately && micPermissionRef.current === "granted" && getSpeechRecognitionCtor() !== null) {
        await startCommandListening();
      }
    },
    [startCommandListening]
  );

  const dismissOrb = useCallback(() => {
    stopMic(false);
    stopSpeaking(false);
    setOrbVisible(false);
    modeRef.current = "idle";
    scheduleWakeStandby(220);
  }, [scheduleWakeStandby, stopMic, stopSpeaking]);

  // Sync browser permission status & start wake-word listener automatically once granted
  useEffect(() => {
    setSpeechSupported(getSpeechRecognitionCtor() !== null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicPermission("unsupported");
      return;
    }

    let permStatus: PermissionStatus | null = null;
    let alive = true;

    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      navigator.permissions
        .query({ name: "microphone" as PermissionName })
        .then((status) => {
          if (!alive) return;
          permStatus = status;
          const syncState = () => {
            if (!alive) return;
            if (status.state === "granted") {
              writeStoredMicGranted(true);
              micPermissionRef.current = "granted";
              setMicPermission("granted");
              setMicError(null);
              if (wakeEnabledRef.current && modeRef.current === "idle") {
                scheduleWakeStandby(150);
              }
            } else if (status.state === "denied") {
              writeStoredMicGranted(false);
              micPermissionRef.current = "denied";
              setMicPermission("denied");
              stopActiveRecognition();
            } else {
              const stored = readStoredMicGranted() ? "granted" : "prompt";
              micPermissionRef.current = stored;
              setMicPermission(stored);
            }
          };
          syncState();
          status.onchange = syncState;
        })
        .catch(() => {
          if (readStoredMicGranted() && wakeEnabledRef.current && modeRef.current === "idle") {
            scheduleWakeStandby(150);
          }
        });
    } else if (readStoredMicGranted() && wakeEnabledRef.current && modeRef.current === "idle") {
      scheduleWakeStandby(150);
    }

    return () => {
      alive = false;
      if (permStatus) permStatus.onchange = null;
    };
  }, [scheduleWakeStandby, stopActiveRecognition]);

  // Pause background wake listener when browser tab is hidden, and resume when tab becomes visible
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (modeRef.current === "wake_standby") {
          stopActiveRecognition();
          modeRef.current = "idle";
        }
      } else if (modeRef.current === "idle" && wakeEnabledRef.current && micPermissionRef.current === "granted") {
        scheduleWakeStandby(200);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [scheduleWakeStandby, stopActiveRecognition]);

  // Retry voice recognition automatically once the connection comes back
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tryResumeStandby = () => {
      if (modeRef.current === "idle" && wakeEnabledRef.current && micPermissionRef.current === "granted") {
        scheduleWakeStandby(150);
      }
    };
    const onOnline = () => {
      networkFailRef.current = 0;
      setSpeechUnavailable(false);
      setMicError(null);
      tryResumeStandby();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", tryResumeStandby);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", tryResumeStandby);
    };
  }, [scheduleWakeStandby]);

  // React to wakeEnabled toggle changes
  useEffect(() => {
    wakeEnabledRef.current = wakeEnabled;
    if (!wakeEnabled && modeRef.current === "wake_standby") {
      stopActiveRecognition();
      modeRef.current = "idle";
    } else if (wakeEnabled && micPermissionRef.current === "granted" && modeRef.current === "idle") {
      scheduleWakeStandby(150);
    }
  }, [wakeEnabled, scheduleWakeStandby, stopActiveRecognition]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const load = () => {
      voiceMapRef.current = assignDistinctVoices();
    };
    load();
    window.speechSynthesis.onvoiceschanged = load;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearWakeTimer();
      stopMic(false);
      stopSpeaking(false);
    };
  }, [clearWakeTimer, stopMic, stopSpeaking]);

  return {
    orbState,
    orbVisible,
    setOrbVisible,
    taskProgress,
    speechUnavailable,
    voiceOutputAvailable,
    summonOrb,
    dismissOrb,
    voiceId,
    setVoiceId,
    volumes: { input: inputVol, output: outputVol },
    transcript,
    reply,
    listening,
    wakeStandbyActive,
    wakeEnabled,
    setWakeEnabled,
    muted,
    setMuted,
    micPermission,
    micError,
    speechSupported,
    requestMicPermission,
    startListening,
    stopMic,
    stopSpeaking,
    submitQuery,
    speak,
  };
}
