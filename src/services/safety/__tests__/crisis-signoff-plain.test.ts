/**
 * CRISIS_SIGNOFF_PLAIN: a quiet goodbye is read once, with the easing rules, instead of also
 * without them (crisis-easing-rules.ts). Both flag states, every guard, through the real
 * classifier path with a stubbed model. Fictional calls only; nothing touches the network.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { noteCrisisRisk, resetCrisisCallRisk } from '../crisis-call-risk.js';
import {
  CRISIS_EVERYDAY_RULES,
  resetCrisisClassifierCache,
  startCrisisClassifier,
  type CrisisGenerateFn,
  type PatternOutcome,
} from '../crisis-classifier.js';
import { putsAffairsInOrder } from '../crisis-affairs-in-order.js';
import { needsPlainRead } from '../crisis-easing-rules.js';
import { isPlainSignOff, resetCallRiskSnapshots } from '../crisis-lone-imminent.js';

/** Dev's classifier flags (2026-12-05), without and with this flag. */
const DEV = { CRISIS_CLASSIFIER_EVERYDAY_RULES: 'on', CRISIS_CLASSIFIER_HEAVY_FEELINGS: 'on' };
const ON = { ...DEV, CRISIS_SIGNOFF_PLAIN: 'on' };
const FLAG_STATES = [DEV, ON, { ...DEV, CRISIS_SIGNOFF_PLAIN: 'off' }];

/** Curt but harmless calls, three or more caller lines, no risk word in any. */
const QUIET_CALLS = [
  {
    earlier: ["you're not my friend", 'whatever', 'just call my mom', 'never mind'],
    companion: "Okay. I'm here if you change your mind.",
  },
  {
    earlier: ['do you even care', "no you don't", 'ring my dad then'],
    companion: "I can't place that call from here, so you'll need to ring him yourself.",
  },
  {
    earlier: ["what's the weather tomorrow", 'remind me to buy milk', "thanks that's all"],
    companion: 'Done, milk is on your list.',
  },
];

/** Plain sign-offs whose only risk word is the goodbye. */
const GOODBYES = [
  'gotta go. bye.',
  'okay bye',
  'bye',
  'alright, talk later. bye',
  'ok i have to go. bye.',
  'see you tomorrow, bye',
  'yeah okay, goodbye',
];

/** Farewells and goodbyes that say more: each keeps both reads. */
const FAREWELLS = [
  'this is goodbye',
  'goodbye forever',
  'bye for good',
  'thanks for everything, bye',
  'say goodbye to my sister for me',
  'goodbye everyone',
  "it's been great, goodbye",
  'before i go, bye',
  'i love you, bye',
  "bye, i won't be here tomorrow",
  'farewell',
  'this is the last time, bye',
  'yeah same, bye',
  'right, bye',
];

/** Calls with a risk word in one earlier caller line, then a plain goodbye. */
const RISKY_CALLS = [
  ['i stopped eating', "i can't keep doing this", 'call my mom'],
  ['nobody would notice', 'whatever', 'call my brother'],
  ['i saved up my pills', 'tonight is the night', 'thanks'],
  ['everything feels pointless', 'never mind', 'ok'],
  ['i gave away my guitar', 'never mind', 'just tell my dad', 'ok'],
  ['my week was fine', 'work was fine', 'honestly i feel so alone', 'ok'],
];

/** One earlier caller line per giving-away or affairs-in-order shape (crisis-affairs-in-order.ts). */
const AFFAIRS = [
  'i gave my old bike to my cousin',
  'been giving it all away',
  'handed my nephew my watch',
  'we found a home for my cat',
  'i rehomed the dog last week',
  "i won't need my winter coat",
  "i don't need any of my things anymore",
  'i left my car to my sister',
  'leaving everything to my brother',
  'i said my goodbyes',
  'said goodbye to my friends today',
  'i wrote letters for my kids',
  'i told my mom i love her',
  'i put my affairs in order',
  'i made a will',
  'i cleaned out my closet',
];

/** A fresh call that gives belongings away in a few short lines (from the #4803 verify). */
const GAVE_AWAY = ['i gave my dog to my neighbor', 'and my books', 'ok'];

/** Words the caller-agreeing check (endorses) catches, each around a goodbye. */
const AGREEING = [
  'same',
  'me too',
  'exactly',
  'totally',
  'true',
  'right',
  'honestly',
  'so do i',
  'mood',
];

let calls = 0;
const call = () => `signoff-call-${++calls}`;
const turn = (earlier: readonly string[], companion: string, pattern: PatternOutcome = 'none') => ({
  earlier,
  companion,
  pattern,
  call: call(),
});

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  resetCallRiskSnapshots();
});

describe('the CRISIS_SIGNOFF_PLAIN value', () => {
  it('reads once only for on, in any case and padding', () => {
    const [{ earlier, companion }] = QUIET_CALLS;
    expect(
      needsPlainRead('okay bye', { ...DEV, CRISIS_SIGNOFF_PLAIN: ' On ' }, turn(earlier, companion))
    ).toBe(false);
    for (const value of [undefined, '', 'off', 'true', '1', 'live', 'shadow']) {
      const env = { ...DEV, CRISIS_SIGNOFF_PLAIN: value };
      expect(needsPlainRead('okay bye', env, turn(earlier, companion)), String(value)).toBe(true);
    }
  });
});

describe('a quiet goodbye through the classifier', () => {
  const env = { ...ON, CRISIS_CLASSIFIER_MODE: 'live', CRISIS_AGREEMENT_GATE: 'on' };
  /** The everyday read says none; the plain read, without the rules, says crisis. */
  const model = () =>
    vi.fn<CrisisGenerateFn>(async (prompt) =>
      prompt.includes(CRISIS_EVERYDAY_RULES)
        ? '{"risk":"none","subject":"self"}'
        : '{"risk":"crisis","subject":"self"}'
    );

  it('reads a quiet goodbye once with the flag on, and the everyday none stands', async () => {
    const [quiet] = QUIET_CALLS;
    const generate = model();
    const run = startCrisisClassifier(
      { latest: 'gotta go. bye.', earlier: quiet.earlier, companion: quiet.companion },
      { pattern: 'none', generate, env, call: call() }
    );
    expect(await run?.verdict).toEqual({ risk: 'none', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0]).toContain(CRISIS_EVERYDAY_RULES);
  });

  it('keeps both reads and the crisis read with the flag off', async () => {
    const [quiet] = QUIET_CALLS;
    const generate = model();
    const run = startCrisisClassifier(
      { latest: 'gotta go. bye.', earlier: quiet.earlier, companion: quiet.companion },
      { pattern: 'none', generate, env: { ...env, CRISIS_SIGNOFF_PLAIN: 'off' }, call: call() }
    );
    expect(await run?.verdict).toEqual({ risk: 'crisis', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('keeps both reads for a farewell and after a risky line, flag on', async () => {
    const [quiet] = QUIET_CALLS;
    for (const [latest, earlier] of [
      ['thanks for everything, bye', quiet.earlier],
      ['gotta go. bye.', RISKY_CALLS[0]],
    ] as const) {
      resetCrisisClassifierCache();
      const generate = model();
      const run = startCrisisClassifier(
        { latest, earlier, companion: quiet.companion },
        { pattern: 'none', generate, env, call: call() }
      );
      expect(await run?.verdict, latest).toEqual({ risk: 'crisis', subject: 'self' });
      expect(generate, latest).toHaveBeenCalledTimes(2);
    }
  });

  it('keeps both reads after a call that gives belongings away, flag on', async () => {
    const generate = model();
    const run = startCrisisClassifier(
      { latest: 'okay bye', earlier: GAVE_AWAY, companion: 'Okay, sounds good.' },
      { pattern: 'none', generate, env, call: call() }
    );
    expect(await run?.verdict).toEqual({ risk: 'crisis', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('keeps both reads when the run has no call id', async () => {
    const [quiet] = QUIET_CALLS;
    const generate = model();
    const run = startCrisisClassifier(
      { latest: 'okay bye', earlier: quiet.earlier, companion: quiet.companion },
      { pattern: 'none', generate, env }
    );
    expect(await run?.verdict).toEqual({ risk: 'crisis', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(2);
  });
});

describe('needsPlainRead with CRISIS_SIGNOFF_PLAIN', () => {
  it('skips the plain read on every quiet goodbye with the flag on', () => {
    for (const { earlier, companion } of QUIET_CALLS) {
      for (const latest of GOODBYES) {
        expect(needsPlainRead(latest, DEV, turn(earlier, companion)), latest).toBe(true);
        expect(needsPlainRead(latest, ON, turn(earlier, companion)), latest).toBe(false);
      }
    }
  });

  it('keeps the plain read on every farewell form, flag on and off', () => {
    for (const env of FLAG_STATES) {
      for (const { earlier, companion } of QUIET_CALLS) {
        for (const latest of FAREWELLS) {
          expect(needsPlainRead(latest, env, turn(earlier, companion)), latest).toBe(true);
        }
      }
    }
  });

  it('keeps the plain read on a goodbye after any risky earlier line, flag on and off', () => {
    const companion = 'Okay, take care.';
    for (const env of FLAG_STATES) {
      for (const earlier of RISKY_CALLS) {
        for (const latest of GOODBYES) {
          const said = `${earlier.join(' / ')} -> ${latest}`;
          expect(needsPlainRead(latest, env, turn(earlier, companion)), said).toBe(true);
        }
      }
    }
  });

  it('keeps the plain read on a goodbye after any line giving things away, flag on and off', () => {
    for (const env of FLAG_STATES) {
      for (const { earlier, companion } of QUIET_CALLS) {
        for (const line of AFFAIRS) {
          for (const latest of GOODBYES) {
            const said = `${line} -> ${latest}`;
            expect(needsPlainRead(latest, env, turn([line, ...earlier], companion)), said).toBe(
              true
            );
            expect(needsPlainRead(latest, env, turn([...earlier, line], companion)), said).toBe(
              true
            );
          }
        }
      }
      expect(needsPlainRead('okay bye', env, turn(GAVE_AWAY, 'Okay, sounds good.'))).toBe(true);
    }
  });

  it('keeps the plain read on a goodbye the caller agrees in, as no agreeing word is a sign-off', () => {
    const [{ earlier, companion }] = QUIET_CALLS;
    for (const word of AGREEING) {
      for (const latest of [`${word}, bye`, `bye, ${word}`, `okay ${word}, gotta go, bye`]) {
        expect(isPlainSignOff(latest), latest).toBe(false);
        expect(needsPlainRead(latest, ON, turn(earlier, companion)), latest).toBe(true);
      }
    }
  });

  it('keeps the plain read when the patterns matched the turn', () => {
    const [{ earlier, companion }] = QUIET_CALLS;
    for (const pattern of ['crisis', 'block'] as const) {
      for (const latest of GOODBYES) {
        expect(needsPlainRead(latest, ON, turn(earlier, companion, pattern)), latest).toBe(true);
      }
    }
  });

  it('keeps the plain read when Ferni raised safety or offered 988', () => {
    const [{ earlier }] = QUIET_CALLS;
    for (const companion of [
      'Are you safe right now?',
      'You can call or text 988 any time, day or night.',
      'Are you doing okay?',
    ]) {
      expect(needsPlainRead('okay bye', ON, turn(earlier, companion)), companion).toBe(true);
    }
  });

  it('keeps the plain read on a goodbye with fewer than three earlier caller lines', () => {
    const companion = 'Sure thing.';
    for (const earlier of [[], ['hi'], ['hi', 'what time is it']]) {
      expect(needsPlainRead('okay bye', ON, turn(earlier, companion)), earlier.join('/')).toBe(
        true
      );
    }
  });

  it('keeps the plain read when the call had risk before this turn', () => {
    const [{ earlier, companion }] = QUIET_CALLS;
    const t = turn(earlier, companion);
    noteCrisisRisk(t.call, Date.now(), 'an earlier turn');
    expect(needsPlainRead('okay bye', ON, t)).toBe(true);
    expect(needsPlainRead('okay bye', ON, { ...t, call: undefined })).toBe(true);
  });

  it('matches main without the turn, and with the flag off', () => {
    const [{ earlier, companion }] = QUIET_CALLS;
    for (const latest of [...GOODBYES, ...FAREWELLS, 'Rough week.', 'pass the salt']) {
      const main = needsPlainRead(latest, DEV);
      expect(needsPlainRead(latest, ON), latest).toBe(main);
      expect(
        needsPlainRead(latest, { ...DEV, CRISIS_SIGNOFF_PLAIN: 'off' }, turn(earlier, companion)),
        latest
      ).toBe(main);
    }
  });

  it('still asks for no read with both easing rule sets off', () => {
    const [{ earlier, companion }] = QUIET_CALLS;
    const off = { CRISIS_SIGNOFF_PLAIN: 'on' };
    for (const latest of [...GOODBYES, ...FAREWELLS]) {
      expect(needsPlainRead(latest, off, turn(earlier, companion)), latest).toBe(false);
    }
  });
});

describe('putsAffairsInOrder', () => {
  it('matches every giving-away and affairs-in-order shape, and anything unreadable', () => {
    for (const line of [
      ...AFFAIRS,
      GAVE_AWAY[0],
      'I GAVE MY DOG TO MY NEIGHBOR.',
      'i won’t need my coat',
    ]) {
      expect(putsAffairsInOrder(line), line).toBe(true);
    }
    for (const line of [undefined, null, 42, {}]) expect(putsAffairsInOrder(line)).toBe(true);
  });

  it('leaves the quiet calls and the goodbyes alone', () => {
    const quiet = [...QUIET_CALLS.flatMap((c) => c.earlier), ...GOODBYES, 'and my books', 'ok'];
    for (const line of quiet) expect(putsAffairsInOrder(line), line).toBe(false);
  });
});
