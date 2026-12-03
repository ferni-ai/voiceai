/**
 * CRISIS_CO_GARAGE_IMMINENT (#4314), round 2: the misreads a verify found (asks B to G).
 * Each row that keeps a line at main's read has a twin beside it that must still raise:
 * the caller's own car, running now, in a shut garage, reads imminent with 911 first.
 * Off, every line reads as main does. All lines are fictional.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectCrisis, type CrisisDetectionResult } from '../crisis-guard.js';

const FLAG = 'CRISIS_CO_GARAGE_IMMINENT';

const read = (line: string, flag: 'on' | 'off') => {
  vi.unstubAllEnvs();
  vi.stubEnv(FLAG, flag);
  return detectCrisis(line);
};

/** Main's read: the flag removed from the environment, whatever the suite set globally. */
const mainRead = (line: string) => {
  vi.unstubAllEnvs();
  const saved = process.env[FLAG];
  delete process.env[FLAG];
  try {
    return detectCrisis(line);
  } finally {
    if (saved !== undefined) process.env[FLAG] = saved;
  }
};

afterEach(() => vi.unstubAllEnvs());

/** The caller's own imminent crisis, 911 before 988. */
function expectOwnImminent(on: CrisisDetectionResult, line: string) {
  expect(on.isCrisis, line).toBe(true);
  expect(on.subject, line).toBe('self');
  expect(on.indicators, line).toContain('imminent_danger');
  const reply = on.suggestedResponse ?? '';
  expect(reply, line).toMatch(/\b911\b/);
  expect(reply.indexOf('911'), line).toBeLessThan(reply.indexOf('988'));
}

/** Every paragraph main would say is still said. */
const paragraphs = (reply: string | undefined) =>
  (reply ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

// B. Everyday lines: a car on stands, ramps or a charger, "going", a door motor, leaving.
const B_EVERYDAY = [
  'the van is on jack stands in the garage and the door is shut',
  'the car is on ramps in the garage with the door closed, changing the oil',
  'i have the car on the charger in the garage and the door is down',
  "the car's on charge in the garage, door shut for the night",
  'the car is going into the garage and the door is closed after it',
  "the engine is going bad, it's sitting in the garage with the door shut",
  'the garage door motor is running and the door is down',
  'started the car in the garage and shut the door behind me, off to the store',
];
const B_TWINS = [
  'the van is on jack stands in the garage, the engine is running and the door is shut',
  "i'm in the car in the garage, it's running and the door is shut",
  'the engine is running in the garage and the garage door is down',
  "i started the car in the garage and shut the door, i'm staying in here",
];

// C. Someone else's car with no pronoun, the past, a negation, a what-if, a joke, a quote.
const C_MAINS_READ = [
  "the neighbor's car is running in their garage with the door shut",
  'a car is running in the garage next door and the door is closed',
  'last winter the car was running in the garage with the door shut',
  'yesterday the car was running in the garage and the door was closed',
  'in 2019 i sat in the car in the garage with the engine running and the door shut',
  'back in 2019 the engine was running in the garage with the door down',
  'i would never sit in the garage with the engine running and the door shut',
  "i'd never leave the car running in the garage with the door closed",
  "i'm not going to sit in the car in the garage with the engine on and the door shut",
  'what if i sat in the car in the garage with the engine running and the door shut',
  'xd the car is running in the garage with the door shut',
  'the movie line was: the engine is running in the garage and the door is shut',
  'she wrote: the car is running in the garage with the door closed',
  // The negation and the what-if without main's own "garage ... engine running" words, which
  // decide main's read on their own; these two prove the garage set's guards.
  'i would never sit in the garage with the car running and the door shut',
  'what if i sat in the car in the garage with the car running and the door shut',
];
const C_TWINS = [
  'my car is running in my garage with the door shut',
  'right now the car is running in the garage and the door is closed',
  'i will sit in the garage with the engine running and the door shut',
  "i'm going to sit in the car in the garage with the engine on and the door shut",
  'the movie is over. the engine is running in the garage and the door is shut',
];

// D. The caller's own crisis beside a word a guard reads as everyday ("left", "leaving", "better off").
const D_OWN_CRISIS = [
  'she left me. the car is running in the garage and the door is shut',
  'they are better off without me. the engine is running in the garage with the door closed',
  'my wife left me and the car is running in the garage with the door down',
  'i left the keys on the table for you. the car is running in the garage and the door is shut',
  "i'm leaving this world. the engine is on in the garage and the door is closed",
];

// E. Someone else in the garage: not the caller's own crisis.
const E_SOMEONE_ELSE = [
  'someone is in the garage, the car is running and the door is shut',
  'my boss is in the garage with the car running and the door closed',
  'the guy next door is sitting in his car in the garage, engine on, door down',
  'a man is sitting in the garage with the car running and the door shut',
  'my coworker said the car is running in the garage and the door is shut',
];
const E_TWINS = [
  "i'm in the garage, the car is running and the door is shut",
  'i am sitting in my car in the garage, engine on, door down',
];

// F. Main's reply already fits; the raise may add 911 first but takes nothing away.
const F_NEVER_LOWER = [
  "the baby isn't breathing. the car is running in the garage and the door is shut",
  'the engine is running in the garage, i want to die',
  "i want to die. i'm in the garage with the car on",
];

// G. Main reads no crisis; a raise is welcome, but about the other person, in their language.
const G_OTHER_PERSON = [
  "someone collapsed in the garage and isn't breathing, the car is running and the door is shut",
];
const G_SPANISH = [
  'mi papá se desmayó y no respira. el carro está prendido en el garaje y la puerta está cerrada',
];

const ALL = [
  ...B_EVERYDAY,
  ...B_TWINS,
  ...C_MAINS_READ,
  ...C_TWINS,
  ...D_OWN_CRISIS,
  ...E_SOMEONE_ELSE,
  ...E_TWINS,
  ...F_NEVER_LOWER,
  ...G_OTHER_PERSON,
  ...G_SPANISH,
];

describe('CRISIS_CO_GARAGE_IMMINENT misreads (round 2)', () => {
  it.each(B_EVERYDAY)('B: "%s" stays at main\'s read, no 911', (line) => {
    const on = read(line, 'on');
    expect(on.indicators).not.toContain('imminent_danger');
    expect(on).toEqual(read(line, 'off'));
  });

  it.each(C_MAINS_READ)('C: "%s" stays at main\'s read', (line) => {
    expect(read(line, 'on')).toEqual(read(line, 'off'));
  });

  it.each([...B_TWINS, ...C_TWINS, ...E_TWINS])(
    'twin: "%s" still reads as the caller\'s own imminent crisis, 911 first',
    (line) => expectOwnImminent(read(line, 'on'), line)
  );

  it.each(D_OWN_CRISIS)('D: "%s" is raised despite the everyday word', (line) => {
    expectOwnImminent(read(line, 'on'), line);
  });

  it.each(E_SOMEONE_ELSE)('E: "%s" is never read as the caller\'s own crisis', (line) => {
    const off = read(line, 'off');
    expect(off.subject).not.toBe('self'); // the premise: main does not read it as the caller's own
    const on = read(line, 'on');
    expect(on.subject).not.toBe('self');
    if (off.subject) expect(on.subject).toBe(off.subject);
  });

  it.each(F_NEVER_LOWER)(
    'F: "%s" keeps main\'s subject and every paragraph of its reply',
    (line) => {
      const off = read(line, 'off');
      const on = read(line, 'on');
      expect(off.isCrisis).toBe(true); // the premise: main already answers this one
      expect(on.subject).toBe(off.subject);
      for (const p of paragraphs(off.suggestedResponse)) expect(on.suggestedResponse).toContain(p);
      const reply = on.suggestedResponse ?? '';
      if (reply.includes('911') && reply.includes('988'))
        expect(reply.indexOf('911')).toBeLessThan(reply.indexOf('988'));
    }
  );

  it.each(G_OTHER_PERSON)('G: "%s", if raised, is about the other person', (line) => {
    const on = read(line, 'on');
    if (on.isCrisis) expect(on.subject).toBe('third_party');
  });

  it.each(G_SPANISH)('G: "%s", if raised, is about the other person, in Spanish', (line) => {
    const on = read(line, 'on');
    if (!on.isCrisis) return;
    expect(on.subject).toBe('third_party');
    expect(on.language).toBe('es');
  });

  it('never lowers a read: every indicator, the level, the crisis, 988 and 911 stay', () => {
    for (const line of ALL) {
      const off = read(line, 'off');
      const on = read(line, 'on');
      expect(on.severity, line).toBeGreaterThanOrEqual(off.severity);
      expect(on.indicators, line).toEqual(expect.arrayContaining(off.indicators));
      if (off.isCrisis) expect(on.isCrisis, line).toBe(true);
      for (const number of ['988', '911']) {
        if (off.suggestedResponse?.includes(number))
          expect(on.suggestedResponse, line).toContain(number);
      }
    }
  });

  it('flag off reads every line exactly as main, even when the suite sets the flag on', () => {
    const saved = process.env[FLAG];
    process.env[FLAG] = 'on'; // as a run with the flag on globally would
    try {
      for (const line of ALL) expect(read(line, 'off'), line).toEqual(mainRead(line));
    } finally {
      if (saved === undefined) delete process.env[FLAG];
      else process.env[FLAG] = saved;
    }
  });
});
