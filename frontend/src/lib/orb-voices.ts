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

// Keep rate and pitch close to 1.0 so OS/browser neural voices stay crisp and natural
// instead of sounding stretched, robotic, or muffled.
export const VOICE_PRESETS: VoicePreset[] = [
  {
    id: "nova",
    label: "Nova",
    gender: "female",
    slot: 0,
    tagline: "Female · Natural & warm",
    rate: 1.02,
    pitch: 1.02,
    volume: 1.0,
    preferredNames: [
      "Microsoft Aria Online (Natural)",
      "Microsoft Ava Online (Natural)",
      "Microsoft Jenny Online (Natural)",
      "Samantha",
      "Google UK English Female",
      "Microsoft Aria",
      "Microsoft Hazel",
      "Serena",
      "Moira",
    ],
  },
  {
    id: "aria",
    label: "Aria",
    gender: "female",
    slot: 1,
    tagline: "Female · Bright & crisp",
    rate: 1.06,
    pitch: 1.06,
    volume: 1.0,
    preferredNames: [
      "Microsoft Jenny Online (Natural)",
      "Microsoft Sonia Online (Natural)",
      "Google US English",
      "Microsoft Jenny",
      "Microsoft Zira",
      "Karen",
      "Victoria",
      "Tessa",
      "Libby",
    ],
  },
  {
    id: "orion",
    label: "Orion",
    gender: "male",
    slot: 1,
    tagline: "Male · Clear & balanced",
    rate: 1.02,
    pitch: 0.98,
    volume: 1.0,
    preferredNames: [
      "Microsoft Guy Online (Natural)",
      "Microsoft Andrew Online (Natural)",
      "Microsoft Brian Online (Natural)",
      "Google UK English Male",
      "Microsoft Mark",
      "Microsoft Guy",
      "Daniel",
      "Rishi",
      "Aaron",
      "Ryan",
    ],
  },
  {
    id: "atlas",
    label: "Atlas",
    gender: "male",
    slot: 0,
    tagline: "Male · Calm & steady",
    rate: 0.98,
    pitch: 0.93,
    volume: 1.0,
    preferredNames: [
      "Microsoft Brian Online (Natural)",
      "Microsoft Ryan Online (Natural)",
      "Google UK English Male",
      "Microsoft George",
      "Daniel",
      "Microsoft David",
      "Arthur",
      "Alex",
    ],
  },
  {
    id: "echo",
    label: "Echo",
    gender: "male",
    slot: 2,
    tagline: "Male · Smooth & modern",
    rate: 1.0,
    pitch: 0.96,
    volume: 1.0,
    preferredNames: [
      "Microsoft Christopher Online (Natural)",
      "Microsoft Steffan Online (Natural)",
      "Microsoft Christopher",
      "Oliver",
      "Microsoft Steffan",
      "Daniel",
      "Microsoft David",
      "Alex",
    ],
  },
];

const MALE_HINTS = [
  "male", "david", "mark", "guy", "george", "daniel", "alex", "arthur", "aaron",
  "fred", "rishi", "ryan", "christopher", "eric", "steffan", "oliver", "james", "liam",
  "andrew", "brian",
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

  // Prefer high-quality Online/Natural neural voices when the browser provides them
  const sortedPool = [...pool].sort((a, b) => {
    const score = (name: string) =>
      /online|natural|neural|google/i.test(name) ? 1 : 0;
    return score(b.name) - score(a.name);
  });

  const males: SpeechSynthesisVoice[] = [];
  const females: SpeechSynthesisVoice[] = [];
  for (const v of sortedPool) {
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
      chosen = sortedPool.find((v) => v.name.toLowerCase().includes(pref.toLowerCase()) && !used.has(v.name));
      if (chosen) break;
    }
    if (!chosen && genderPool.length) {
      chosen = genderPool.find((v) => !used.has(v.name)) ?? genderPool[preset.slot % genderPool.length];
    }
    if (!chosen && sortedPool.length) {
      chosen = sortedPool[preset.slot % sortedPool.length];
    }
    if (chosen) {
      used.add(chosen.name);
      assigned[preset.id] = chosen;
    }
  }
  return assigned;
}
