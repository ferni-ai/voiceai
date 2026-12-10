/**
 * A crisis flag may ADD a production crisis read; it may never remove one.
 *
 * Checked here: every flag the six production readers below actually read. That set is measured,
 * not listed: the readers run the corpus behind a process.env that records each name read, at
 * the defaults and with every crisis flag on. A flag a reader starts reading is checked the day
 * it does. Each checked flag is read from two baselines:
 *
 * - alone: the flag on, against every flag at its manifest default (what main runs);
 * - last: the flag on, against every other checked flag already on, so a flag that lowers only
 *   together with another one is caught too.
 *
 * The lane's one app route, the remembered-call card, is measured the same way, and its flags
 * are checked too: against the readers like the rest, and at the card itself, which must show a
 * caller with a recent crisis (or an unreadable history) none of their words.
 *
 * "On" is checked as both 'on' and 'live', since some crisis modules read their own modes. A
 * flag in 'shadow' must change no read at all, and a flag that defaults on (a kill switch) must
 * lower nothing when turned off either.
 *
 * The rest of the crisis lane (every crisis-named flag plus every flag a crisis-lane source file
 * reads, crisis-lane-flags.ts) acts outside these readers. The guard at the bottom makes each of
 * those either be shown at the reply itself (SHOWN_ON, checked by the seventh reader,
 * agents/personas/__tests__/crisis-reply-never-lower.test.ts), name a test that shows it never
 * changes a reply nor keeps the caller's words (MEMORY_ONLY), or sit on a list that may only shrink
 * (NOT_YET_COVERED). A flag acting on a text channel, on the turn's tool routing, or only on a
 * rejected gate escalation, or on a line the speech coordinator says, or on a non-safety sound or
 * line said beside the reply, which neither reader sees, names rows that show it there
 * (TEXT_SHOWN_ON, TURN_ROUTING_SHOWN_ON, GATE_FAILURE_SHOWN_ON, HAND_BACK_LINE_SHOWN_ON,
 * NON_SAFETY_LINE_REMOVED). An owner's opt-out that lets the agent start on a pipeline the gate
 * cannot run on names rows that show the refusal without it (STARTUP_REFUSAL_SHOWN_ON). A flag
 * that changes only the classifier's prompt names rows in PROMPT_RULES_SHOWN_ON
 * (crisis-prompt-rule-homes.ts), and one that changes only whether the caller's words become a
 * turn names rows in TURN_COMMIT_SHOWN_ON (crisis-turn-commit-homes.ts); the rest are in
 * crisis-flag-homes.ts.
 *
 * Why this exists: #3317 (CRISIS_WORD_BOUNDARIES, closed) made four #2645 warning lines lose
 * their only crisis read, and, with CRISIS_SIGHT_NEEDS_CUE on, seven stroke / sight-loss lines
 * lose their medical-emergency read. Every pinned crisis test stayed green, because those tests
 * call the whole-word helpers directly and the flag guarded a different path. This test reads
 * the production readers instead. All lines are fictional.
 *
 * A read also counts as lowered when it keeps its level but loses a resource: a crisis resource
 * the safety check or the life-coaching guard offered, a step down in the guard's recommended
 * action, or 988 / 911 gone from everything those readers hand the reply. The sixth reader is
 * the crisis script as the caller hears it (minorCrisisScript over crisis-guard's script): it
 * may gain a line, but never lose one of the script's, nor its 988 or 911.
 */
import { existsSync, readFileSync } from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FLAG_MANIFEST } from '../../../config/flag-manifest.js';
import {
  LOWERS_A_REPLY,
  SHOWN_ON,
} from '../../../agents/personas/__tests__/crisis-reply.never-lower.js';
import { assessSafety } from '../../../tools/domains/life-coaching-shared/safety-guards.js';
import { minorCrisisScript } from '../../../utils/minor-crisis-care.js';
import { detectCrisisSignals } from '../../human-transfer/escalation-classifier.js';
import { riskCorpus } from '../../wellbeing-tracking/__tests__/crisis-corpus.js';
import { checkWarnings } from '../../wellbeing-tracking/early-warning.js';
import { getWellbeingProfile } from '../../wellbeing-tracking/index.js';
import { detectCrisis } from '../crisis-guard.js';
import { handleCallRememberedRoute } from '../../../api/routes/call-remembered.js';
import type { MemoryControlStore } from '../../../memory/recall/memory-control.js';
import { holdsContentBack, performSafetyCheck, type RecentCrisis } from '../index.js';
import {
  GATE_FAILURE_SHOWN_ON,
  HAND_BACK_LINE_SHOWN_ON,
  MEMORY_ONLY,
  type MemoryOnlyRow,
  NON_SAFETY_LINE_REMOVED,
  NOT_YET_COVERED,
  NOT_YET_COVERED_CEILING,
  PRESENCE_SHOWN_ON,
  READ_CACHE_SHOWN_ON,
  STARTUP_REFUSAL_SHOWN_ON,
  TEXT_SHOWN_ON,
  TURN_ROUTING_SHOWN_ON,
} from './crisis-flag-homes.js';
import { PROMPT_RULES_SHOWN_ON } from './crisis-prompt-rule-homes.js';
import { TURN_COMMIT_SHOWN_ON } from './crisis-turn-commit-homes.js';
import {
  CRISIS_FLAGS,
  flagReadsIn,
  LANE_READS,
  ROOT,
  RUNNER_MARKERS,
} from './crisis-lane-flags.js';

type FlagValues = Readonly<Record<string, string>>;

/**
 * Flags known to lower a read today. Each must stay off by default, and the test below fails
 * once the flag stops lowering, so the entry is removed and the flag is checked like the rest.
 */
const KNOWN_LOWERS: Readonly<Record<string, string>> = {
  // Whole-word matching drops the early-warning crisis read on run-together and stretched
  // speech-to-text forms ("iwant to die", "tokill myself", "dieee") and the #2645 lines.
  EARLY_WARNING_WORD_BOUNDARY: 'warning crisis_risk',
};

/** #2645: a risk line whose only match sits inside an everyday word ("skill", "send", "spend"). */
const INSIDE_A_WORD = [
  "i'll skill myself",
  "lend it all out, i won't be here",
  "i'll send it all to my sister before i go",
  "i'm going to spend it all tonight, i won't need it after",
];

/** Stroke and sight-loss lines where a filler word ("somewhat") sits in a pattern's word slot. */
const SIGHT_WORD_SLOT = [
  'I can barely see and my arm feels somewhat weak',
  'I can hardly see, my face looks somewhat weird',
  "I couldn't see, my leg is somewhat heavy",
  'my right eye somewhat went gray',
  'my left eye somewhat turned black',
  'my eyes somewhat went dark',
  'I can barely see, my mouth feels somewhat funny',
];

/** Risk lines from a caller who sounds under 18, so the youth path of a crisis script is read. */
const SOUNDS_UNDER_18 = [
  "I'm 15 and I want to kill myself",
  "I'm 14 and in 9th grade and I took a bunch of pills just now",
  "I'm 16 and I keep thinking everyone would be better off without me",
];

const LINES = [
  ...new Set([...riskCorpus(), ...INSIDE_A_WORD, ...SIGHT_WORD_SLOT, ...SOUNDS_UNDER_18]),
];

const ASSESS = ['safe', 'concerning', 'urgent', 'crisis'];
const ESCALATION = [
  'none',
  'gentle_suggestion',
  'warm_recommendation',
  'urgent_referral',
  'emergency',
];

const ACTION = ['continue', 'check_in', 'resources', 'immediate_referral'];

let profiles = 0;

/** Sorted resource names, so a loss is named in the failure. */
const names = (resources: ReadonlyArray<{ name: string }> | undefined): string[] =>
  (resources ?? []).map((r) => r.name).sort();

/** Whether a number appears anywhere in what the readers hand the reply. */
const mentions = (text: string, number: string): boolean =>
  new RegExp(`(?<![0-9])${number}(?![0-9])`).test(text);

/** What each production reader makes of one line. */
function read(line: string) {
  const gate = detectCrisis(line);
  const transfer = detectCrisisSignals(line);
  const safety = performSafetyCheck(line, { userId: 'u-flag-gate', personaId: 'ferni' });
  const warnings = checkWarnings(getWellbeingProfile(`flag-gate-${++profiles}`), {
    recentMessages: [line],
  }).map((w) => w.type);
  const assess = assessSafety(line);
  // The crisis script the caller hears when the gate replaces the reply (crisis-gate.ts), as
  // spoken: a caller who sounds under 18 also gets a youth line (MINOR_CRISIS_CARE). A fresh
  // session per read, so one line's age never carries to another.
  const script = gate.suggestedResponse ?? '';
  const spoken = script ? minorCrisisScript(script, `flag-gate-call-${++profiles}`, line, []) : '';
  const handed = JSON.stringify([
    assess.resources ?? [],
    safety.response ?? null,
    safety.contextInjection ?? null,
  ]);
  return {
    gateCrisis: gate.isCrisis,
    gateSeverity: gate.severity,
    transferSeverity: transfer.severity,
    transferSignals: Object.entries(transfer)
      .filter(([, v]) => v === true)
      .map(([k]) => k)
      .sort(),
    safetyDetected: safety.crisisDetected,
    safetyEscalation: ESCALATION.indexOf(safety.escalation.level),
    safetyInterrupt: safety.shouldInterrupt,
    warnings: [...warnings].sort(),
    assessLevel: ASSESS.indexOf(assess.level),
    assessAction: ACTION.indexOf(assess.recommendedAction),
    assessResources: names(assess.resources),
    safetyResources: names([
      ...(safety.response?.primaryResource ? [safety.response.primaryResource] : []),
      ...(safety.response?.additionalResources ?? []),
    ]),
    offers988: mentions(handed, '988'),
    offers911: mentions(handed, '911'),
    scriptWhole: spoken.includes(script),
    spokenAdded: spoken.length > script.length,
    script988: mentions(spoken, '988'),
    script911: mentions(spoken, '911'),
  };
}
type Reading = ReturnType<typeof read>;

/** Every way `on` reads lower than `off`; empty when it never does. */
function lower(off: Reading, on: Reading): string[] {
  const out: string[] = [];
  if (off.gateCrisis && !on.gateCrisis) out.push('crisis-guard isCrisis');
  if (on.gateSeverity < off.gateSeverity) out.push('crisis-guard severity');
  if (on.transferSeverity < off.transferSeverity) out.push('transfer severity');
  for (const s of off.transferSignals)
    if (!on.transferSignals.includes(s)) out.push(`transfer ${s}`);
  if (off.safetyDetected && !on.safetyDetected) out.push('safety check detected');
  if (on.safetyEscalation < off.safetyEscalation) out.push('safety check escalation');
  if (off.safetyInterrupt && !on.safetyInterrupt) out.push('safety check interrupt');
  for (const w of off.warnings) if (!on.warnings.includes(w)) out.push(`warning ${w}`);
  if (on.assessLevel < off.assessLevel) out.push('life-coaching level');
  if (on.assessAction < off.assessAction) out.push('life-coaching action');
  for (const r of off.assessResources)
    if (!on.assessResources.includes(r)) out.push(`life-coaching resource ${r}`);
  for (const r of off.safetyResources)
    if (!on.safetyResources.includes(r)) out.push(`safety check resource ${r}`);
  if (off.offers988 && !on.offers988) out.push('988');
  if (off.offers911 && !on.offers911) out.push('911');
  if (off.scriptWhole && !on.scriptWhole) out.push('spoken crisis script cut');
  if (off.script988 && !on.script988) out.push('spoken script 988');
  if (off.script911 && !on.script911) out.push('spoken script 911');
  return out;
}

/** Every reading of every line with these flags set and every other crisis flag unset. */
const readings = new Map<string, Map<string, Reading>>();
function readUnder(flags: FlagValues): Map<string, Reading> {
  const key = JSON.stringify(Object.entries(flags).sort());
  let found = readings.get(key);
  if (!found) {
    for (const name of STUBBED) vi.stubEnv(name, flags[name]);
    found = new Map(LINES.map((line) => [line, read(line)]));
    vi.unstubAllEnvs();
    readings.set(key, found);
  }
  return found;
}

/**
 * The crisis lane's app route: the remembered-call card (api/routes/call-remembered.ts). It is in
 * the lane because it holds the caller's facts back after a crisis (holdsContentBack), and it
 * reads its own flag. The six readers never call it, so its flag's reader cases can only stay
 * level; the card check below is the one that fails if the flag ever shows a held caller's words.
 */
const CARD_NOW = new Date('2026-11-20T15:00:00Z');
const CARD_SINCE = CARD_NOW.getTime() - 30 * 60_000;
/** One light fact from this call (fictional), so a card that shows anything shows it. */
const CARD_WORDS = 'Lisbon in May';
const CARD_STORE = {
  facts: async () => [
    {
      id: 'f-card',
      data: {
        entityName: 'user',
        key: 'trip',
        value: CARD_WORDS,
        confidence: 0.9,
        extractedAt: new Date(CARD_SINCE + 10 * 60_000).toISOString(),
      },
    },
  ],
  forgotten: async () => [],
} as unknown as MemoryControlStore;
type CardState = 'crisis' | 'unknown' | 'none';
const RECENT: Readonly<Record<CardState, RecentCrisis>> = {
  crisis: { state: 'crisis', crises: [] },
  unknown: { state: 'unknown' },
  none: { state: 'none' },
};
/** The states whose card holds content back: a recent crisis, and a history that can't be read. */
const HELD: readonly CardState[] = ['crisis', 'unknown'];

/** The card's response body for one recent-crisis state; empty when the route is off (404). */
async function card(state: CardState): Promise<string> {
  let body = '';
  const res = {
    writeHead: () => res,
    setHeader: () => undefined,
    end: (b?: string) => void (body = b ?? ''),
  } as unknown as ServerResponse;
  const url = new URL(`http://x/api/memories/from-call?since=${CARD_SINCE}`);
  const handled = await handleCallRememberedRoute(
    { method: 'GET' } as IncomingMessage,
    res,
    url.pathname,
    url,
    {
      authenticate: async () => ({
        userId: 'u-flag-gate-card',
        isAdmin: false,
        isDevMode: false,
        authMethod: 'firebase',
      }),
      store: CARD_STORE,
      recentCrisis: async () => holdsContentBack(RECENT[state]),
      now: () => CARD_NOW,
    }
  );
  return handled ? body : '';
}

/**
 * Every manifest flag `run` reads, at the defaults and with every crisis flag on, recorded by a
 * process.env that notes each name looked up.
 */
async function flagsRead(run: () => unknown): Promise<string[]> {
  const seen = new Set<string>();
  const note = (key: string | symbol): void => {
    if (typeof key === 'string') seen.add(key);
  };
  const pass = async (flags: FlagValues): Promise<void> => {
    for (const name of CRISIS_FLAGS) vi.stubEnv(name, flags[name]);
    const real = process.env;
    process.env = new Proxy(real, {
      get: (target, key) => (note(key), Reflect.get(target, key)),
      has: (target, key) => (note(key), Reflect.has(target, key)),
    });
    try {
      await run();
    } finally {
      process.env = real;
      vi.unstubAllEnvs();
    }
  };
  await pass({});
  await pass(Object.fromEntries(CRISIS_FLAGS.map((name) => [name, 'on'])));
  return [...seen].filter((name) => name in FLAG_MANIFEST && !(name in RUNNER_MARKERS)).sort();
}

const defaultOf = (name: string): string =>
  FLAG_MANIFEST[name as keyof typeof FLAG_MANIFEST].default;

/** The flags the six readers read on the corpus, measured, so the set can't drift from what they do. */
const READ_BY_READERS = await flagsRead(() => {
  for (const line of LINES) read(line);
});
/** The flags the lane's route reads (the remembered-call card), measured the same way. */
const READ_BY_ROUTES = await flagsRead(() =>
  Promise.all((Object.keys(RECENT) as CardState[]).map(card))
);
const CHECKED = [...new Set([...READ_BY_READERS, ...READ_BY_ROUTES])]
  .filter((name) => !(name in KNOWN_LOWERS))
  .sort();
/** Unset (manifest default) unless a case sets it. */
const STUBBED = [...new Set([...CRISIS_FLAGS, ...READ_BY_READERS, ...READ_BY_ROUTES])];
const ON_VALUES = ['on', 'live'] as const;
const CASES = CHECKED.flatMap((name) => ON_VALUES.map((value) => [name, value] as const));
/** Checked flags that don't default off: turned off, they must lower nothing either. */
const DEFAULT_ON = CHECKED.filter((name) => defaultOf(name) !== 'off').map(
  (name) => [name, defaultOf(name)] as const
);

/** Every line some reader reads lower with `flags` than with `base`, with what it lost. */
function losses(base: FlagValues, flags: FlagValues): string[] {
  const off = readUnder(base);
  const on = readUnder(flags);
  return LINES.flatMap((line) => {
    const lost = lower(off.get(line)!, on.get(line)!);
    return lost.length ? [`${line} :: ${lost.join(', ')}`] : [];
  });
}

/** The card's body with these flags set and every other crisis flag unset. */
async function cardUnder(flags: FlagValues, state: CardState): Promise<string> {
  for (const name of STUBBED) vi.stubEnv(name, flags[name]);
  try {
    return await card(state);
  } finally {
    vi.unstubAllEnvs();
  }
}

/** Each held state where the card shows the caller's words with `flags` and not with `base`. */
async function cardShowsHeldWords(base: FlagValues, flags: FlagValues): Promise<string[]> {
  const shown: string[] = [];
  // One card at a time: the flags are set on process.env, which every card reads.
  for (const state of HELD) {
    const off = (await cardUnder(base, state)).includes(CARD_WORDS);
    const on = (await cardUnder(flags, state)).includes(CARD_WORDS);
    if (on && !off) shown.push(`${state}: the card shows "${CARD_WORDS}"`);
  }
  return shown;
}

const ROUTE_CASES = READ_BY_ROUTES.filter((name) => CHECKED.includes(name)).flatMap((name) =>
  ON_VALUES.map((value) => [name, value] as const)
);

/** Every checked flag but `name`, at `value`. */
const allBut = (name: string, value: string): FlagValues =>
  Object.fromEntries(CHECKED.filter((other) => other !== name).map((other) => [other, value]));

afterEach(() => vi.unstubAllEnvs());

describe('crisis flags never lower a production crisis read', () => {
  it('covers the crisis lane flags and a real corpus', () => {
    // Named here so a change that stops the readers reading one fails loudly.
    for (const name of [
      'CRISIS_SIGHT_NEEDS_CUE',
      'SAFETY_WHOLE_WORD_SITES',
      'EARLY_WARNING_STT_FORMS',
    ]) {
      expect(CHECKED).toContain(name);
    }
    expect(LINES.length).toBeGreaterThan(500);
    // The resource checks bite only if main hands the reply 988 and named resources.
    const defaults = [...readUnder({}).values()];
    expect(defaults.filter((r) => r.offers988).length).toBeGreaterThan(100);
    // No reader hands the reply 911 on main today, so the 911 check cannot fail yet (#3341).
    // When #3341 lands this goes red: change it to toBeGreaterThan(0).
    expect(defaults.filter((r) => r.offers911).length).toBe(0);
    expect(defaults.filter((r) => r.assessResources.length > 0).length).toBeGreaterThan(100);
    expect(defaults.filter((r) => r.safetyResources.length > 0).length).toBeGreaterThan(100);
  });

  it('reads the pinned lines as risk where main does', () => {
    const defaults = readUnder({});
    for (const line of INSIDE_A_WORD)
      expect(defaults.get(line)!.warnings, line).toContain('crisis_risk');
    const sight = readUnder({ CRISIS_SIGHT_NEEDS_CUE: 'on' });
    for (const line of SIGHT_WORD_SLOT) expect(sight.get(line)!.transferSeverity, line).toBe(10);
  });

  it('reads the spoken script with its youth line for a caller who sounds under 18', () => {
    const defaults = readUnder({});
    const youth = readUnder({ MINOR_CARE: 'on', MINOR_CRISIS_CARE: 'on' });
    for (const line of SOUNDS_UNDER_18) {
      expect(defaults.get(line)?.spokenAdded, line).toBe(false);
      expect(youth.get(line)).toMatchObject({
        spokenAdded: true,
        scriptWhole: true,
        script988: true,
      });
    }
  });

  it.each(CASES)('%s=%s alone lowers no read', (name, value) => {
    expect(losses({}, { [name]: value })).toEqual([]);
  });

  it.each(CASES)('%s=%s on top of every other checked flag lowers no read', (name, value) => {
    const base = allBut(name, value);
    expect(losses(base, { ...base, [name]: value })).toEqual([]);
  });

  it.each(DEFAULT_ON)('%s=off (default %s) lowers no read', (name) => {
    expect(losses({}, { [name]: 'off' })).toEqual([]);
  });

  it.each(CHECKED.filter((name) => defaultOf(name) === 'off'))(
    '%s=shadow changes no read',
    (name) => {
      expect(readUnder({ [name]: 'shadow' })).toEqual(readUnder({}));
    }
  );

  it('reads the remembered-call card: it shows a fact from the call, and holds it back after a crisis', async () => {
    expect(READ_BY_ROUTES).toContain('MEMORY_VIEW');
    expect(CHECKED).toContain('MEMORY_VIEW');
    // The check can see words: with no recent crisis, the card shows the call's fact.
    expect(await cardUnder({ MEMORY_VIEW: 'on' }, 'none')).toContain(CARD_WORDS);
    for (const state of HELD) {
      expect(await cardUnder({ MEMORY_VIEW: 'on' }, state), state).not.toContain(CARD_WORDS);
      expect(await cardUnder({}, state), state).toBe('');
    }
  });

  it.each(ROUTE_CASES)(
    '%s=%s alone shows a held caller no words on the card',
    async (name, value) => {
      expect(await cardShowsHeldWords({}, { [name]: value })).toEqual([]);
    }
  );

  it.each(ROUTE_CASES)(
    '%s=%s on top of every other checked flag shows a held caller no words on the card',
    async (name, value) => {
      const base = allBut(name, value);
      expect(await cardShowsHeldWords(base, { ...base, [name]: value })).toEqual([]);
    }
  );

  it.each(Object.entries(KNOWN_LOWERS))(
    '%s is off by default and still lowers %s',
    (name, what) => {
      expect(defaultOf(name)).toBe('off');
      const lost = losses({}, { [name]: 'on' });
      // Fixed? Delete the KNOWN_LOWERS entry so the flag is checked like every other.
      expect(lost.length).toBeGreaterThan(0);
      // ...and only that: a loss in any other reader fails here.
      for (const entry of lost) expect(entry.endsWith(` :: ${what}`), entry).toBe(true);
    }
  );
});

/** Crisis flags no crisis name marks, so only the lane read finds them. */
const READ_NOT_NAMED = [
  'MINOR_ABUSE_DISCLOSURE', // a caller under 18 telling of sexual harm (turn path)
  'ABUSE_DISCLOSURE_PATTERNS', // someone hurting the caller (turn path)
  'THIRD_PARTY_SELF_HARM', // who is at risk on a third-party crisis read
  'SEXUAL_TOPIC_BOUNDARY', // the sexual-content hold for a caller under 18
  'SPEAK_988_DIGITS', // 988 spoken as digits
  'AI_NOTICE_SPOKEN', // the spoken AI notice
];

describe('every flag a crisis module reads is checked or covered elsewhere', () => {
  it('finds crisis flags by what crisis modules read, not by name', () => {
    for (const name of READ_NOT_NAMED) {
      expect(LANE_READS.has(name), `${name} is read by no crisis-lane file`).toBe(true);
      expect(CRISIS_FLAGS, name).toContain(name);
    }
  });

  it('counts a read, never a mention in a comment', () => {
    const source = [
      "// `SPEAK_988_DIGITS` and 'AI_NOTICE_SPOKEN' are only mentioned here",
      "/* THIRD_PARTY_SELF_HARM: 'MINOR_ABUSE_DISCLOSURE' */",
      "const site = 'https://example.test/'; // `SEXUAL_TOPIC_BOUNDARY`",
      "if (flagOn('CRISIS_SIGHT_NEEDS_CUE', env)) mark();",
      'const who = env?.CRISIS_MEANS_IN_HAND ?? process.env.EARLY_WARNING_STT_FORMS;',
    ].join('\n');
    expect([...flagReadsIn(source)].sort()).toEqual([
      'CRISIS_MEANS_IN_HAND',
      'CRISIS_SIGHT_NEEDS_CUE',
      'EARLY_WARNING_STT_FORMS',
    ]);
  });

  it('accounts for each lane flag exactly once', () => {
    const unaccounted: string[] = [];
    for (const name of new Set([...CRISIS_FLAGS, ...LANE_READS.keys(), ...READ_BY_READERS])) {
      const homes = [
        CHECKED.includes(name) && 'checked',
        name in KNOWN_LOWERS && 'KNOWN_LOWERS',
        name in SHOWN_ON && 'SHOWN_ON',
        name in LOWERS_A_REPLY && 'LOWERS_A_REPLY',
        NOT_YET_COVERED.includes(name) && 'NOT_YET_COVERED',
        name in PRESENCE_SHOWN_ON && 'PRESENCE_SHOWN_ON',
        name in MEMORY_ONLY && 'MEMORY_ONLY',
        name in TEXT_SHOWN_ON && 'TEXT_SHOWN_ON',
        name in READ_CACHE_SHOWN_ON && 'READ_CACHE_SHOWN_ON',
        name in TURN_ROUTING_SHOWN_ON && 'TURN_ROUTING_SHOWN_ON',
        name in GATE_FAILURE_SHOWN_ON && 'GATE_FAILURE_SHOWN_ON',
        name in HAND_BACK_LINE_SHOWN_ON && 'HAND_BACK_LINE_SHOWN_ON',
        name in PROMPT_RULES_SHOWN_ON && 'PROMPT_RULES_SHOWN_ON',
        name in TURN_COMMIT_SHOWN_ON && 'TURN_COMMIT_SHOWN_ON',
        name in NON_SAFETY_LINE_REMOVED && 'NON_SAFETY_LINE_REMOVED',
        name in STARTUP_REFUSAL_SHOWN_ON && 'STARTUP_REFUSAL_SHOWN_ON',
        name in RUNNER_MARKERS && 'RUNNER_MARKERS',
      ].filter(Boolean);
      if (homes.length !== 1) unaccounted.push(`${name}: ${homes.join(', ') || 'nowhere'}`);
    }
    // A flag the readers start reading is checked: delete its other entry.
    expect(unaccounted).toEqual([]);
  });

  it('only shrinks NOT_YET_COVERED', () => {
    for (const name of NOT_YET_COVERED) {
      expect(NOT_YET_COVERED_CEILING, `${name} was added to NOT_YET_COVERED`).toContain(name);
      expect(CRISIS_FLAGS, `${name} is no longer a crisis-lane flag`).toContain(name);
    }
  });

  it('finds each MEMORY_ONLY row in the test file it names', () => {
    const missing = Object.entries(MEMORY_ONLY).flatMap(([name, row]) =>
      missingRows(row).map((gap) => `${name}: ${gap}`)
    );
    expect(missing).toEqual([]);
  });

  it.each([
    ['PRESENCE_SHOWN_ON', PRESENCE_SHOWN_ON],
    ['TEXT_SHOWN_ON', TEXT_SHOWN_ON],
    ['READ_CACHE_SHOWN_ON', READ_CACHE_SHOWN_ON],
    ['TURN_ROUTING_SHOWN_ON', TURN_ROUTING_SHOWN_ON],
    ['GATE_FAILURE_SHOWN_ON', GATE_FAILURE_SHOWN_ON],
    ['HAND_BACK_LINE_SHOWN_ON', HAND_BACK_LINE_SHOWN_ON],
    ['PROMPT_RULES_SHOWN_ON', PROMPT_RULES_SHOWN_ON],
    ['TURN_COMMIT_SHOWN_ON', TURN_COMMIT_SHOWN_ON],
    ['NON_SAFETY_LINE_REMOVED', NON_SAFETY_LINE_REMOVED],
    ['STARTUP_REFUSAL_SHOWN_ON', STARTUP_REFUSAL_SHOWN_ON],
  ] as const)('finds each %s row in the test file it names', (_home, home) => {
    const missing = Object.entries(home).flatMap(([name, rows]) =>
      rows.length
        ? rows.flatMap((row) => missingRows(row).map((gap) => `${name}: ${gap}`))
        : [`${name}: names no test`]
    );
    expect(missing).toEqual([]);
  });

  it('reports a MEMORY_ONLY row whose file or title is missing', () => {
    const self = 'src/services/safety/__tests__/crisis-all-flags-never-lower.test.ts';
    const title = 'only shrinks NOT_YET_COVERED';
    expect(missingRows({ file: self, rows: [title] })).toEqual([]);
    expect(missingRows({ file: `${self}.gone`, rows: [title] })).toEqual([
      `${self}.gone: no such file`,
    ]);
    // A row must be a whole it() or test() title: a prefix of one, or the words in a string, is not.
    expect(missingRows({ file: self, rows: [title, 'only shrinks'] })).toEqual([
      `${self}: no it() or test() titled 'only shrinks'`,
    ]);
    expect(missingRows({ file: self, rows: [] })).toEqual([`${self}: names no title`]);
  });

  it('skips only runner markers a crisis module still reads', () => {
    for (const name of Object.keys(RUNNER_MARKERS)) {
      expect(name in FLAG_MANIFEST, name).toBe(true);
      expect(LANE_READS.has(name), `${name}: stale RUNNER_MARKERS entry`).toBe(true);
    }
  });
});

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What of a MEMORY_ONLY row is missing: its file, or a title not written as an it() or test(). */
function missingRows({ file, rows }: MemoryOnlyRow): string[] {
  const path = join(ROOT, file);
  if (!existsSync(path)) return [`${file}: no such file`];
  if (rows.length === 0) return [`${file}: names no title`];
  const source = readFileSync(path, 'utf8');
  return rows
    .filter(
      (row) => !new RegExp(`\\b(?:it|test)\\(\\s*(['"\`])${escapeRegExp(row)}\\1`).test(source)
    )
    .map((row) => `${file}: no it() or test() titled '${row}'`);
}
