// The judge is told when a call took place, so a true "Merry Christmas" isn't scored as invented.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FERNI_ZONE, callDateNote } from '../call-date.mjs';
import { DIMENSIONS, promptFor } from '../judge.mjs';

const ferni = { id: 'ferni', name: 'Ferni', bio: '' };
const run = {
  meta: { scenario: 'none', caller_tz: 'Asia/Tokyo' },
  wallT0: Date.UTC(2026, 11, 25, 5, 0),
  userSpeech: [],
  events: [{ who: 'agent', text: 'Merry Christmas, Sam.', t: 100 }],
};
const prompt = (r) =>
  promptFor(r, null, Object.keys(DIMENSIONS), ferni, { sounds: false, checks: [] });

describe('callDateNote', () => {
  it("gives the caller's day and hour, and Ferni's own", () => {
    const note = callDateNote(run, ferni, {});
    expect(note).toMatch(/Friday, December 25, 2026 at 2:00\sPM for the caller/);
    expect(note).toMatch(/Thursday, December 24, 2026 at 10:00\sPM where Ferni lives/);
  });

  it("leaves out a teammate's own hour, which has no known zone", () => {
    const note = callDateNote(run, { id: 'other', name: 'Robin', bio: '' }, {});
    expect(note).toContain('for the caller');
    expect(note).not.toContain('where Robin lives');
  });

  it('falls back to UTC for a zone it cannot read', () => {
    const other = { id: 'other', name: 'Robin', bio: '' };
    const note = callDateNote({ ...run, meta: { caller_tz: 'none' } }, other, {});
    expect(note).toMatch(/Friday, December 25, 2026 at 5:00\sAM UTC/);
  });

  it('is empty without a start time, or with JUDGE_CALL_DATE=off', () => {
    expect(callDateNote({ ...run, wallT0: undefined }, ferni, {})).toBe('');
    expect(callDateNote(run, ferni, { JUDGE_CALL_DATE: 'off' })).toBe('');
  });

  it("uses the agent's own home zone for Ferni", () => {
    const src = readFileSync(
      new URL('../../../src/agents/personas/ferni-state.ts', import.meta.url),
      'utf8'
    );
    expect(src).toContain(`FERNI_HOME_TZ = '${FERNI_ZONE}'`);
  });
});

describe('promptFor', () => {
  it('tells the judge the date before the call, and only when the run has one', () => {
    const text = prompt(run);
    const date = text.indexOf('December 25, 2026');
    expect(date).toBeGreaterThan(-1);
    expect(date).toBeLessThan(text.indexOf('CALL TO JUDGE'));
    expect(prompt({ ...run, wallT0: undefined })).not.toContain('WHEN THE CALL TOOK PLACE');
  });
});
