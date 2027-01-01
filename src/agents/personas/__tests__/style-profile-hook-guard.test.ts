/**
 * The nightly style_profile hook (ONTOLOGY_COMPOUNDING_WIRES) fails closed through the
 * same learner guard as writeStyleProfile: a minor-held account or an active crisis
 * read from the caller's safety status means no write, even when the Nightly Dream
 * caller did not pass minorHeld itself.
 */
import { describe, expect, it } from 'vitest';

import { applyNightlyStyleProfileHook, type StyleProfile } from '../style-profile.js';

const ENV = { ONTOLOGY_COMPOUNDING_WIRES: 'on' };
const BASE: StyleProfile = { replyLength: 1, laugh: 1, opinion: 1, filler: 1 };

async function runHook(safety: { minorHeld: boolean; activeCrisis: boolean }) {
  const writes: string[] = [];
  const result = await applyNightlyStyleProfileHook(
    'uid-river-stone',
    { replyLength: 1.2, source: 'nightly_dream' },
    {
      safety: { ...safety, guardReadable: true },
      baseProfile: BASE,
      hook: async (userId) => {
        writes.push(userId);
      },
    },
    ENV
  );
  return { result, writes };
}

describe('nightly style_profile hook safety guard', () => {
  it('writes for a readable, unheld, non-crisis account', async () => {
    const { result, writes } = await runHook({ minorHeld: false, activeCrisis: false });
    expect(result.applied).toBe(true);
    expect(writes).toEqual(['uid-river-stone']);
  });

  it('does not write during an active crisis', async () => {
    const { result, writes } = await runHook({ minorHeld: false, activeCrisis: true });
    expect(writes).toEqual([]);
    expect(result).toMatchObject({ applied: false, reason: 'active_crisis' });
  });

  it('does not write for a minor-held account found in the safety status', async () => {
    const { result, writes } = await runHook({ minorHeld: true, activeCrisis: false });
    expect(writes).toEqual([]);
    expect(result).toMatchObject({ applied: false, reason: 'minor_held' });
  });
});
