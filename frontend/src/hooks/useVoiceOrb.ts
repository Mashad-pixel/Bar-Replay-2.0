"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OrbState } from "../components/ui/orbkit-core";
import { assignDistinctVoices, VOICE_PRESETS, type VoicePresetId } from "../lib/orb-voices";
import type { VoiceActionResult } from "../lib/voiceAssistant";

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

const MIC_PERMISSION_STORAGE_KEY = "replaydesk_orb_mic_granted";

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
  defaultVoice?: VoicePresetId;
  thinkingDelayMs?: number;
}) {
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [voiceId, setVoiceId] = useState<VoicePresetId>(options.defaultVoice ?? "atlas");
  const [inputVol, setInputVol] = useState(0);
  const [outputVol, setOutputVol] = useState(0.15);
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState("");
  const [listening, setListening] = useState(false);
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

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const rafRef = useRef<number>(0);
  const pulseRafRef = useRef<number>(0);
  const latestTranscriptRef = useRef<string>("");
  const handledFinalRef = useRef<boolean>(false);
  const voiceMapRef = useRef<Partial<Record<VoicePresetId, SpeechSynthesisVoice>>>({});
  const voiceIdRef = useRef<VoicePresetId>(voiceId);
  voiceIdRef.current = voiceId;
  const mutedRef = useRef<boolean>(muted);
  mutedRef.current = muted;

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
              setMicPermission("granted");
              setMicError(null);
            } else if (status.state === "denied") {
              writeStoredMicGranted(false);
              setMicPermission("denied");
            } else {
              setMicPermission(readStoredMicGranted() ? "granted" : "prompt");
            }
          };
          syncState();
          status.onchange = syncState;
        })
        .catch(() => {
          // Permissions API for 'microphone' is not supported in all browsers; rely on getUserMedia flow.
        });
    }

    return () => {
      alive = false;
      if (permStatus) permStatus.onchange = null;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const load = () => {
      voiceMapRef.current = assignDistinctVoices();
    };
    load();
    window.speechSynthesis.onvoiceschanged = load;
  }, []);

  const stopSpeaking = useCallback(() => {
    cancelAnimationFrame(pulseRafRef.current);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore synthesis cancel error
      }
    }
    setOutputVol(0.15);
    setOrbState((prev) => (prev === "speaking" ? "idle" : prev));
  }, []);

  const stopMic = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setListening(false);
    setInputVol(0);
  }, []);

  const speak = useCallback((text: string, overrideVoiceId?: VoicePresetId) => {
    const id = overrideVoiceId ?? voiceIdRef.current;
    const preset = VOICE_PRESETS.find((v) => v.id === id) ?? VOICE_PRESETS[0];

    cancelAnimationFrame(pulseRafRef.current);
    setOrbState("speaking");
    setReply(text);

    if (mutedRef.current || typeof window === "undefined" || !("speechSynthesis" in window)) {
      setOutputVol(0.65);
      window.setTimeout(() => {
        setOutputVol(0.15);
        setOrbState((prev) => (prev === "speaking" ? "idle" : prev));
      }, 1100);
      return;
    }

    if (!Object.keys(voiceMapRef.current).length) {
      voiceMapRef.current = assignDistinctVoices();
    }

    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    const matched = voiceMapRef.current[id];
    if (matched) utt.voice = matched;
    utt.rate = preset.rate;
    utt.pitch = preset.pitch;
    utt.volume = preset.volume;

    const pulse = (t: number) => {
      setOutputVol(0.55 + 0.35 * Math.abs(Math.sin(t * 0.008)));
      pulseRafRef.current = requestAnimationFrame(pulse);
    };
    utt.onstart = () => {
      pulseRafRef.current = requestAnimationFrame(pulse);
    };
    utt.onend = utt.onerror = () => {
      cancelAnimationFrame(pulseRafRef.current);
      setOutputVol(0.15);
      setOrbState("idle");
    };
    window.speechSynthesis.speak(utt);
  }, []);

  const submitQuery = useCallback(
    async (rawText: string) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      stopMic();
      stopSpeaking();
      setMicError(null);
      setTranscript(cleaned);
      setOrbState("thinking");

      const minThinkMs = optionsRef.current.thinkingDelayMs ?? 480;
      const delayPromise =
        minThinkMs > 0
          ? new Promise<void>((resolve) => {
              setTimeout(resolve, minThinkMs);
            })
          : Promise.resolve();

      try {
        const [res] = await Promise.all([optionsRef.current.onTranscript(cleaned), delayPromise]);
        if (res.action === "navigate" && res.path) {
          optionsRef.current.onNavigate?.(res.path, res);
        } else if (res.command) {
          optionsRef.current.onNavigate?.(res.path ?? "", res);
        }
        speak(res.reply);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Something went wrong while checking ReplayDesk.";
        speak(msg);
      }
    },
    [speak, stopMic, stopSpeaking]
  );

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
      setMicPermission("granted");
      setMicError(null);
      return true;
    } catch (err) {
      writeStoredMicGranted(false);
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setMicPermission("denied");
        setMicError(
          "Microphone permission was denied. Allow microphone access in your browser's site settings, then try again."
        );
      } else {
        setMicError("Could not access a microphone device. Check that your microphone is connected.");
      }
      return false;
    }
  }, []);

  const startListening = useCallback(async () => {
    if (listening) {
      stopMic();
      return;
    }

    stopSpeaking();
    setMicError(null);
    latestTranscriptRef.current = "";
    handledFinalRef.current = false;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicPermission("unsupported");
      setMicError("Microphone input is unavailable in this browser. Use the command box below.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      writeStoredMicGranted(true);
      setMicPermission("granted");
      streamRef.current = stream;

      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const ctx = new AudioContextCtor();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const pump = () => {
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
      }

      setTranscript("");
      setListening(true);

      const SR = getSpeechRecognitionCtor();
      if (!SR) {
        setSpeechSupported(false);
        stopMic();
        setMicError(
          "Live speech recognition is not supported by this browser (use Chrome or Edge for voice, or type your question below)."
        );
        return;
      }

      const rec = new SR();
      recognitionRef.current = rec;
      rec.lang = "en-US";
      rec.interimResults = true;
      rec.continuous = false;

      rec.onresult = (ev: SpeechRecognitionEventLike) => {
        const results = Array.from(ev.results);
        const text = results.map((r) => r[0]?.transcript ?? "").join("");
        latestTranscriptRef.current = text;
        setTranscript(text);

        const last = results[results.length - 1];
        if (last && last.isFinal && !handledFinalRef.current) {
          handledFinalRef.current = true;
          void submitQuery(text);
        }
      };

      rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
        if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
          writeStoredMicGranted(false);
          setMicPermission("denied");
          setMicError("Microphone or speech recognition permission was blocked by the browser.");
        } else if (ev?.error && ev.error !== "no-speech" && ev.error !== "aborted") {
          setMicError(`Voice recognition stopped (${ev.error}). Tap the orb to speak again.`);
        }
        stopMic();
      };

      rec.onend = () => {
        const pending = latestTranscriptRef.current.trim();
        if (!handledFinalRef.current && pending.length > 0) {
          handledFinalRef.current = true;
          void submitQuery(pending);
        } else {
          stopMic();
        }
      };

      rec.start();
    } catch (err) {
      stopMic();
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        writeStoredMicGranted(false);
        setMicPermission("denied");
        setMicError(
          "Microphone access was denied. Please allow microphone access in your browser settings to talk to ReplayDesk."
        );
      } else {
        setMicError("Unable to start microphone. Check your audio input device or type a question below.");
      }
    }
  }, [listening, stopMic, stopSpeaking, submitQuery]);

  useEffect(() => {
    return () => {
      stopMic();
      stopSpeaking();
    };
  }, [stopMic, stopSpeaking]);

  return {
    orbState,
    voiceId,
    setVoiceId,
    volumes: { input: inputVol, output: outputVol },
    transcript,
    reply,
    listening,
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
