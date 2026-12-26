import { describe, it, expect } from 'vitest';
import { assignDistinctVoices, VOICE_PRESETS, type VoicePresetId } from '../orb-voices';

// Minimal stand-in for window.speechSynthesis so the assignment can run under Node/jsdom.
function withVoices(list: { name: string; lang: string }[]) {
  (globalThis as unknown as { window: unknown }).window = {
    speechSynthesis: { getVoices: () => list },
  };
  return assignDistinctVoices() as Partial<Record<VoicePresetId, { name: string }>>;
}
const v = (name: string, lang = 'en-US') => ({ name, lang });

describe('assignDistinctVoices', () => {
  it('assigns all five presets when the device has a full voice set', () => {
    const r = withVoices([v('Microsoft David'), v('Microsoft Mark'), v('Microsoft Christopher'), v('Microsoft Zira'), v('Microsoft Hazel'), v('Microsoft Jenny')]);
    expect(Object.keys(r)).toHaveLength(5);
  });

  it('never gives two presets the same voice when enough voices exist', () => {
    const r = withVoices([v('Microsoft David'), v('Microsoft Mark'), v('Microsoft Christopher'), v('Microsoft Zira'), v('Microsoft Hazel'), v('Microsoft Jenny')]);
    const names = Object.values(r).map((x) => x!.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps male presets off female-named voices when male voices exist', () => {
    const r = withVoices([v('Microsoft David'), v('Microsoft Mark'), v('Microsoft Zira'), v('Microsoft Jenny')]);
    for (const id of ['atlas', 'orion', 'echo'] as const) {
      if (r[id]) expect(/zira|jenny|hazel/i.test(r[id]!.name)).toBe(false);
    }
  });

  it('ignores non-English voices when English voices exist', () => {
    const r = withVoices([v('Thomas', 'fr-FR'), v('Microsoft David', 'en-US')]);
    expect(r.atlas?.name ?? r.orion?.name ?? r.echo?.name).toBe('Microsoft David');
  });

  it('returns an empty assignment when the device has no voices', () => {
    expect(withVoices([])).toEqual({});
  });

  it('falls back to a shared voice on a single-female-voice device, with distinct rate or pitch', () => {
    // Documented fallback: both female presets use the one voice; their rate and pitch still differ.
    const r = withVoices([v('Google US English')]);
    expect(r.nova && r.aria).toBeTruthy();
    const nova = VOICE_PRESETS.find((p) => p.id === 'nova')!;
    const aria = VOICE_PRESETS.find((p) => p.id === 'aria')!;
    expect(nova.pitch !== aria.pitch || nova.rate !== aria.rate).toBe(true);
  });
});
