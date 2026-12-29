/**
 * PERSONA_DIRECTOR_VOICE (#6460): the director writes a teammate's line (handoff arrival,
 * own-words handover, cue line) from that teammate's voice print, built from the real
 * bundle's character-spark.md, not one stock sentence. Off, every brief is today's.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { characterOf } from '../cue-say.js';

const TEAM = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
  'john-bogle',
  'joel-dickson',
] as const;

const on = { PERSONA_DIRECTOR_VOICE: 'on' };
const off = { PERSONA_DIRECTOR_VOICE: 'off' };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('characterOf with the flag off', () => {
  it("keeps today's one-sentence briefs, and the legends are still written as Ferni", () => {
    expect(characterOf('jordan-taylor', off)).toEqual({
      name: 'Jordan',
      brief: 'An energetic, celebratory planner. Bright and personal.',
    });
    expect(characterOf('john-bogle', off)).toEqual(characterOf('ferni', off));
  });
});

describe('characterOf with the flag on', () => {
  it('gives each teammate a different brief, drawn from their own spark', () => {
    const briefs = TEAM.map((id) => characterOf(id, on).brief);
    expect(new Set(briefs).size).toBe(TEAM.length);
    expect(characterOf('jordan-taylor', on).brief).toMatch(/^Your colour is effervescent/);
    expect(characterOf('alex-chen', on).brief).toMatch(/single dry laugh/);
    expect(characterOf('nayan-patel', on).brief).toMatch(/silence comes first/);
  });

  it('writes the legends as themselves, not as Ferni', () => {
    expect(characterOf('john-bogle', on).name).toBe('Henry');
    expect(characterOf('joel-dickson', on).name).toBe('Nate');
    expect(characterOf('john-bogle', on).brief).toMatch(/dry twinkle/);
  });

  it('keeps each print within the director budget and leaves out the boilerplate', () => {
    for (const id of TEAM) {
      const { brief } = characterOf(id, on);
      expect(brief.length).toBeGreaterThan(150);
      expect(brief.length).toBeLessThanOrEqual(900);
      expect(brief).not.toMatch(/None of this is a routine|the sheet above/);
    }
  });

  it("falls back to today's brief for a persona with no spark", () => {
    expect(characterOf('not-a-persona', on)).toEqual(characterOf('ferni', off));
  });

  it("leaves Nayan's plain voice in charge when that flag is on too", () => {
    const { brief } = characterOf('nayan-patel', { ...on, NAYAN_PLAIN_VOICE: 'on' });
    expect(brief).toMatch(/no lessons, no aphorisms/);
  });
});
