/**
 * The profile is rebuilt from the whole message history on every message. The reduction and
 * regional patterns were /g and only ever .test()ed, so the next rebuild started past the
 * earlier match and dropped what the caller had said.
 */
import { describe, expect, it } from 'vitest';

import { PhoneticMirroringEngine } from '../phonetic-mirroring.js';

describe('phonetic profile: a reduction or marker stays once said', () => {
  it("keeps 'gonna' and y'all across the next messages", () => {
    const engine = new PhoneticMirroringEngine();
    const seen: Array<[boolean, boolean]> = [];
    for (const m of ["I'm gonna head out, y'all.", 'ok', 'sounds good']) {
      engine.analyzeMessage(m);
      const p = engine.getProfile();
      seen.push([p.detectedReductions.includes('gonna'), p.regionalMarkers.includes('yall')]);
    }
    expect(seen).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
  });
});
