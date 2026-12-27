/**
 * TOLD_NOTE_SURVIVES_COMPACT: on a compacted casual turn, the told note (told-this-call.ts
 * formatTold) is kept and cut to fit, never dropped. Off: compaction is as it was.
 */
import { describe, expect, it } from 'vitest';
import { compactFastLaneReminder } from '../fast-lane-compact-reminder.js';
import { formatTold, type Told } from '../told-this-call.js';

const WORDS = 'haha yeah my cat knocked my mug off the desk this morning';
const COMPACT = { FAST_LANE_COMPACT_REMINDER: 'on' };
const KEEP = { ...COMPACT, TOLD_NOTE_SURVIVES_COMPACT: 'on' };

const REPEATED =
  'That sounds like a morning that wanted you wide awake well before the coffee ever did.';
const NEWEST =
  'Cats have a real gift for picking out the one thing on the desk that you care about most.';
const OLDEST =
  'I bet that mug had a little chip on the handle that made it your favourite one to hold.';

function told(extra: Partial<Told> = {}): Told {
  return {
    names: [],
    selfStories: 0,
    repeated: [REPEATED],
    recentLines: [NEWEST, OLDEST],
    askedAboutFerni: false,
    ...extra,
  };
}

const CADENCE = 'Voice cadence (warm): aim for 16-24 natural spoken words.';
const KEEP_LIGHT = 'Keep it light and easy, like a friend on a call.';
const SIDE = (n: number) =>
  `Side note ${n}: ${'they like small talk about pets and mornings. '.repeat(4)}`;
const BIG = (n: number) =>
  `Background ${n}: ${'long context the fast lane can do without. '.repeat(8)}`;

function compact(notes: string[], env: Record<string, string>): string {
  return compactFastLaneReminder({
    words: WORDS,
    turnNotes: notes,
    fullJoined: notes.join(' '),
    held: false,
    env,
  });
}

describe('TOLD_NOTE_SURVIVES_COMPACT', () => {
  const note = formatTold(told());
  const notes = [CADENCE, KEEP_LIGHT, note, SIDE(1), SIDE(2), BIG(1), BIG(2), BIG(3), SIDE(3)];

  it('the turn is compacted at all (else every row below is vacuous)', () => {
    expect(notes.join(' ').length).toBeGreaterThan(1100);
    expect(note.length).toBeGreaterThan(300);
    expect(compact(notes, COMPACT).length).toBeLessThanOrEqual(1100);
  });

  it('off: compaction drops the told note, as before', () => {
    const out = compact(notes, COMPACT);
    expect(out).toContain(CADENCE);
    expect(out).not.toContain('[Already said this call:');
    expect(out).not.toContain(REPEATED);
  });

  it('on: the told note is sent, its oldest quote dropped to fit, the repeated line kept', () => {
    const out = compact(notes, KEEP);
    const sent = out.slice(out.indexOf('[Already said this call:'));
    const toldSent = sent.slice(0, sent.indexOf(']') + 1);
    expect(toldSent.startsWith(`[Already said this call: Don't say again: "${REPEATED}"`)).toBe(
      true
    );
    expect(toldSent).toContain(`"${NEWEST}"`);
    expect(toldSent).not.toContain(OLDEST.slice(0, 20));
    expect(toldSent.endsWith('"]')).toBe(true);
    expect(toldSent.length).toBeLessThanOrEqual(300);
    expect(out.length).toBeLessThanOrEqual(1100);
  });

  it('on: a told note that fits is sent whole', () => {
    const short = formatTold(told({ recentLines: [NEWEST] }));
    expect(short.length).toBeLessThanOrEqual(300);
    expect(compact([CADENCE, short, BIG(1), BIG(2), BIG(3), BIG(4)], KEEP)).toContain(short);
  });

  it('on: it goes after the priority notes and before the other notes', () => {
    const out = compact(notes, KEEP);
    const at = out.indexOf('[Already said this call:');
    expect(out).toContain(KEEP_LIGHT);
    expect(out.indexOf(KEEP_LIGHT)).toBeLessThan(at);
    expect(out.indexOf(SIDE(1))).toBeGreaterThan(at);
  });

  it('on: other notes can never push it out', () => {
    const crowd = Array.from(
      { length: 12 },
      (_, i) => `Keep ${i}: ${'stay with them. '.repeat(6)}`
    );
    const out = compact([...crowd, note], KEEP);
    expect(out).toContain(`"${REPEATED}"`);
    expect(out.length).toBeLessThanOrEqual(1100);
  });

  it('on: the phrase-loop tail stays after the quotes', () => {
    const loops = [{ phrase: 'that sounds like a lot', replies: 3 }];
    const withLoops = formatTold(told({ loops }));
    const out = compact([CADENCE, withLoops, BIG(1), BIG(2), BIG(3)], KEEP);
    expect(out).toContain(`"${REPEATED}"`);
    expect(out).toContain(`You keep reusing "that sounds like a lot" (3 replies).`);
    expect(out).not.toContain(OLDEST.slice(0, 20));
  });

  it('on: a lone quote too long for its share is cut short, never dropped', () => {
    const names = ['Rosalind', 'Bartholomew', 'Evangeline', 'Maximilian', 'Gwendolyn'];
    const long = formatTold(
      told({
        names: names.map((name) => ({ name, replies: 2 })),
        selfStories: 2,
        loops: [
          { phrase: 'you know what I mean', replies: 3 },
          { phrase: 'honestly that is so fair', replies: 2 },
        ],
      })
    );
    const out = compact([CADENCE, long, BIG(1), BIG(2), BIG(3)], KEEP);
    const quoted = /Don't say again: "([^"]*)"/.exec(out)?.[1] ?? '';
    expect(quoted.endsWith('...')).toBe(true);
    expect(quoted.length).toBeGreaterThanOrEqual(30 + 3);
    expect(REPEATED.startsWith(quoted.slice(0, -3))).toBe(true);
    expect(out).not.toContain(NEWEST.slice(0, 20));
    expect(out).toContain('You keep reusing');
  });
});
