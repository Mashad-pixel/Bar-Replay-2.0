# Orbkit notice

- `frontend/src/components/ui/shdr-18.tsx` and the shader previews are by **@XorDev** (https://x.com/XorDev).
  Non-commercial use only, with attribution. Keep the header in `shdr-18.tsx` intact.
- `orbkit-core.tsx`, `lib/orb-voices.ts` and `hooks/useVoiceOrb.ts` are MIT-licensed.
- The project has no top-level LICENSE file. Any commercial use of the SHDR-18 orb needs permission from XorDev.

## Changes made when merging into the project
- Rewrote `@/` path-alias imports to relative paths (the project has no `@/` alias).
- `useVoiceOrb.ts`: declared the `SpeechRecognition` constructor type locally, because TypeScript's DOM lib does not include it. Runtime code is unchanged.
- Added `frontend/src/lib/__tests__/orb-voices.test.ts`.
