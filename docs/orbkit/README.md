# Orbkit SHDR-18 Personal Voice Assistant Bundle (with 5 Voices)

## Contents
- `components/ui/orbkit-core.tsx` — Lightweight WebGL runtime (MIT)
- `components/ui/shdr-18.tsx` — SHDR-18 Octant Crystal Fold orb (`@XorDev`, non-commercial use only with attribution)
- `lib/orb-voices.ts` — 5 distinct voice presets: 3 Male (`atlas` low & soft, `orion` mid-tone, `echo` soft & smooth) + 2 Female (`nova` soft & warm, `aria` mid-tone & clear)
- `hooks/useVoiceOrb.ts` — Mic RMS volume reactivity + SpeechRecognition + 5-voice SpeechSynthesis hook
- `previews/` — Standalone browser HTML previews (`shdr-18-preview.html` includes the live 5-voice tester bar, plus `shdr-02-preview.html` and `shdr-06-preview.html`)

## License & Attribution
- `shdr-18.tsx` and Orbkit shader previews: Shader by **@XorDev** (https://x.com/XorDev). **Non-commercial use only, with attribution to XorDev.** Keep the attribution header intact.
- `orbkit-core.tsx`, `lib/orb-voices.ts`, and `hooks/useVoiceOrb.ts`: MIT-licensed.
