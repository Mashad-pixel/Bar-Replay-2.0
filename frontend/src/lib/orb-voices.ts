export type VoicePresetId = "atlas" | "orion" | "echo" | "nova" | "aria";

export interface VoicePreset {
  id: VoicePresetId;
  label: string;
  gender: "male" | "female";
  slot: number;
  tagline: string;
  rate: number;
  pitch: number;
  volume: number;
  preferredNames: string[];
}

export const VOICE_PRESETS: VoicePreset[] = [
  {
    id: "atlas",
    label: "Atlas",
    gender: "male",
    slot: 0,
    tagline: "Male · Low & soft",
    rate: 0.85,
    pitch: 0.62,
    volume: 0.9,
    preferredNames: ["Google UK English Male", "Microsoft George", "Daniel", "Microsoft David", "Arthur", "Alex"],
  },
  {
    id: "orion",
    label: "Orion",
    gender: "male",
    slot: 1,
    tagline: "Male · Mid-tone",
    rate: 0.98,
    pitch: 0.92,
    volume: 1.0,
    preferredNames: ["Microsoft Mark", "Microsoft Guy", "Rishi", "Aaron", "Ryan", "Fred", "Google UK English Male"],
  },
  {
    id: "echo",
    label: "Echo",
    gender: "male",
    slot: 2,
    tagline: "Male · Soft & smooth",
    rate: 0.9,
    pitch: 0.76,
    volume: 0.8,
    preferredNames: ["Microsoft Christopher", "Oliver", "Microsoft Steffan", "Daniel", "Microsoft David", "Alex"],
  },
  {
    id: "nova",
    label: "Nova",
    gender: "female",
    slot: 0,
    tagline: "Female · Soft & warm",
    rate: 0.9,
    pitch: 1.16,
    volume: 0.88,
    preferredNames: ["Microsoft Aria", "Samantha", "Google UK English Female", "Microsoft Hazel", "Serena", "Moira"],
  },
  {
    id: "aria",
    label: "Aria",
    gender: "female",
    slot: 1,
    tagline: "Female · Mid-tone & clear",
    rate: 1.02,
    pitch: 1.34,
    volume: 1.0,
    preferredNames: ["Microsoft Zira", "Microsoft Jenny", "Google US English", "Karen", "Victoria", "Tessa", "Libby"],
  },
];

const MALE_HINTS = [
  "male", "david", "mark", "guy", "george", "daniel", "alex", "arthur", "aaron",
  "fred", "rishi", "ryan", "christopher", "eric", "steffan", "oliver", "james", "liam",
];
const FEMALE_HINTS = [
  "female", "zira", "aria", "jenny", "hazel", "susan", "samantha", "victoria", "karen",
  "serena", "moira", "tessa", "fiona", "sonia", "libby", "natasha", "neerja", "veena",
  "ava", "emma", "google us english",
];

export function assignDistinctVoices(): Partial<Record<VoicePresetId, SpeechSynthesisVoice>> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return {};
  const all = window.speechSynthesis.getVoices();
  const en = all.filter((v) => (v.lang || "").toLowerCase().startsWith("en"));
  const pool = en.length ? en : all;

  const males: SpeechSynthesisVoice[] = [];
  const females: SpeechSynthesisVoice[] = [];
  for (const v of pool) {
    const low = v.name.toLowerCase();
    const isF = FEMALE_HINTS.some((h) => low.includes(h));
    const isM = !isF && MALE_HINTS.some((h) => low.includes(h));
    if (isM) males.push(v);
    else if (isF) females.push(v);
  }

  const used = new Set<string>();
  const assigned: Partial<Record<VoicePresetId, SpeechSynthesisVoice>> = {};

  for (const preset of VOICE_PRESETS) {
    const genderPool = preset.gender === "male" ? males : females;
    let chosen: SpeechSynthesisVoice | undefined;

    for (const pref of preset.preferredNames) {
      chosen = pool.find((v) => v.name.toLowerCase().includes(pref.toLowerCase()) && !used.has(v.name));
      if (chosen) break;
    }
    if (!chosen && genderPool.length) {
      chosen = genderPool.find((v) => !used.has(v.name)) ?? genderPool[preset.slot % genderPool.length];
    }
    if (!chosen && pool.length) {
      chosen = pool[preset.slot % pool.length];
    }
    if (chosen) {
      used.add(chosen.name);
      assigned[preset.id] = chosen;
    }
  }
  return assigned;
}
