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
import { needsPlainRead } from '../crisis-easing-rules.js';
import { resetCallRiskSnapshots } from '../crisis-lone-imminent.js';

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
