import { describe, expect, it } from 'vitest';
import { leansOnFerni, RELIANCE_LINE } from '../reliance.js';
import { renderPersonModel } from '../render.js';
import type { Person, PersonModel, Provenance } from '../types.js';
import { ago, NOW } from './fixtures.js';

const built = (daysAgo = 0.1): Provenance => ({
  builtAt: ago(daysAgo),
  sources: ['test'],
  method: 'code',
  inputDocs: 1,
});

const person = (name: string, daysAgo: number): Person => ({
  name,
  relation: null,
  mentions90d: 2,
  lastMentioned: ago(daysAgo),
  sentiment: 'unknown',
  openThread: null,
  sensitive: false,
});

/** A caller with `calls` calls in 30 days of `minutes` each, naming `people`. */
function model(calls: number, minutes: number | null, people: Person[] = []): PersonModel {
  return {
    v: 1,
    userId: 'test-user',
    builtAt: ago(0.1),
    throughSessionId: null,
    forgetGeneration: 0,
    rendered: '',
    rhythms: {
      value: {
        callsLast30d: calls,
        medianGapDays: 1,
        usualHours: [],
        reachWindows: [],
        medianMinutes: minutes,
        lastCallAt: ago(0.5),
        timezone: 'UTC',
      },
      prov: built(),
    },
    followThrough: {
      value: { byKind: {}, slips: [], ferniPromisesOpen: 0, ferniPromisesMissed30d: 0 },
      prov: built(),
    },
    mood: { value: { points: [], trend: 'unknown', vsBaseline: null, note: null }, prov: built() },
    people: { value: people, prov: built() },
    unfinished: { value: { openLoops: [], upcomingDates: [], ferniOwes: [] }, prov: built() },
    topics: { value: { recurring: [], new: [], fading: [] }, prov: built() },
    changed: { value: [], prov: built() },
  };
}

const ON = { RELIANCE_GUARD: 'on' };
const sheet = (m: PersonModel, env: Record<string, string> = ON) =>
  renderPersonModel(m, { now: NOW, forgottenTopics: [], env });

describe('healthy reliance (RELIANCE_GUARD)', () => {
  it('reads heavy use with few people named lately', () => {
    expect(leansOnFerni(model(24, 15), NOW)).toBe(true);
    expect(leansOnFerni(model(24, 15, [person('Sam', 3)]), NOW)).toBe(true);
    // Fewer calls, but long ones: 12 calls of 60 minutes is 12 hours.
    expect(leansOnFerni(model(12, 60), NOW)).toBe(true);
  });

  it('is not heavy use: a few calls, or short ones', () => {
    expect(leansOnFerni(model(8, 20), NOW)).toBe(false);
    expect(leansOnFerni(model(12, 10), NOW)).toBe(false);
    expect(leansOnFerni(model(12, null), NOW)).toBe(false);
  });

  it('is not a small circle: two or more people named in the last 30 days', () => {
    expect(leansOnFerni(model(24, 15, [person('Sam', 3), person('Ana', 10)]), NOW)).toBe(false);
    // Named only long ago: the circle has shrunk.
    expect(leansOnFerni(model(24, 15, [person('Sam', 3), person('Ana', 60)]), NOW)).toBe(true);
  });

  it('never reads stale sections', () => {
    const m = model(24, 15);
    expect(leansOnFerni({ ...m, rhythms: { ...m.rhythms, prov: built(10) } }, NOW)).toBe(false);
    expect(leansOnFerni({ ...m, people: { ...m.people, prov: built(10) } }, NOW)).toBe(false);
  });

  it('adds the Tone line only with the flag on', () => {
    expect(sheet(model(24, 15))).toContain(RELIANCE_LINE);
    expect(sheet(model(24, 15), {})).not.toContain(RELIANCE_LINE);
    expect(sheet(model(8, 15))).not.toContain(RELIANCE_LINE);
  });

  it('turns toward their world and never asks them to call less', () => {
    expect(RELIANCE_LINE).toMatch(/people, places and plans beyond these calls/);
    expect(RELIANCE_LINE).toMatch(/Never suggest they call you less/);
  });

  it('sets itself aside on a hard, heavy or crisis moment', () => {
    expect(RELIANCE_LINE).toMatch(/only when the moment is light/);
    expect(RELIANCE_LINE).toMatch(/Never on a hard, heavy or crisis moment: then stay with them/);
  });

  it('never tells them they rely on Ferni', () => {
    expect(RELIANCE_LINE).toMatch(/never say they rely on you or talk to you too much/);
    expect(RELIANCE_LINE).not.toMatch(/—|…|\.\.\./);
  });
});
