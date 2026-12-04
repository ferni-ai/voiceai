/**
 * CRISIS_FRESH_WINDOW (#4662): what the crisis classifier is sent, flag off and on, and the
 * call's state and referral note it reads. Through the real startCrisisClassifier with a stub
 * model that records each request. All lines are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { noteCrisisRisk, resetCrisisCallRisk } from '../crisis-call-risk.js';
import {
  CRISIS_CLASSIFIER_PROMPT,
  resetCrisisClassifierCache,
  startCrisisClassifier,
  type CrisisGenerateFn,
} from '../crisis-classifier.js';
import {
  resetCrisisReadStates,
  withReadState,
  withStateRules,
  type CallClock,
  type CrisisReadState,
} from '../crisis-read-state.js';
import {
  noteReferralDecided,
  referralNoteOf,
  resetCrisisReferralNotes,
} from '../crisis-referral-note.js';

const LIVE = { CRISIS_CLASSIFIER_MODE: 'live' };
const ON = { ...LIVE, CRISIS_FRESH_WINDOW: 'on' };
const NONE = JSON.stringify({ risk: 'none', subject: 'self' });
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The caller's lines before the latest, oldest first. */
const lines = (count: number) => Array.from({ length: count }, (_, i) => `caller line ${i + 1}`);
const FERNI = 'That sounds like a long week. What helped, if anything?';

/** The state withReadState gives this line on this call, flag on. */
const stateOf = (call: string, latest: string, clock: CallClock): CrisisReadState | undefined =>
  withReadState({ latest }, call, clock, ON).state;
/** The STATE paragraph, as withStateRules adds it to a prompt with no closing instructions. */
const RULES = withStateRules('', stateOf('rules', 'hm', {})).slice(1);

let n = 0;
afterEach(() => {
  vi.restoreAllMocks();
});
beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  resetCrisisReadStates();
  resetCrisisReferralNotes();
});

interface Sent {
  prompt: string;
  /** The input exactly as the model got it. */
  raw: string;
  seen: { latest: string; earlier: string[]; companion?: string; state?: unknown };
}

/** One read through startCrisisClassifier: what the model was sent. */
async function sent(
  latest: string,
  earlier: string[],
  env: Record<string, string>,
  clock = { turn: 12, startedAt: Date.now() - 30 * MINUTE },
  call = `fresh-${++n}`
): Promise<Sent[]> {
  const asked: Sent[] = [];
  const generate: CrisisGenerateFn = async (prompt, userContent) => {
    asked.push({ prompt, raw: userContent, seen: JSON.parse(userContent) as Sent['seen'] });
    return NONE;
  };
  const run = startCrisisClassifier(
    { latest, earlier, companion: FERNI },
    { pattern: 'none', env, generate, call, clock }
  );
  await run?.verdict;
  return asked;
}

describe('flag off: what the classifier is sent is unchanged', () => {
  it('flag off: the prompt and the input are sent byte for byte as before', async () => {
    const [read] = await sent('anyway, how was your day', lines(10), LIVE);
    // Before #4662: the last 5 earlier lines and Ferni's line, in this order, and no state.
    expect(read?.raw).toBe(
      JSON.stringify({
        latest: 'anyway, how was your day',
        earlier: lines(10).slice(-5),
        companion: FERNI,
      })
    );
    expect(read?.prompt).toBe(CRISIS_CLASSIFIER_PROMPT);
  });
});

describe("flag on: a call's state is never another call's", () => {
  it('two calls with the same words, risk noted on one: each call gets its own state and its own read', async () => {
    noteCrisisRisk('call-a');
    const clock = { turn: 9, startedAt: Date.now() - 30 * MINUTE };
    const a = await sent('yeah, I guess', lines(3), ON, clock, 'call-a');
    const b = await sent('yeah, I guess', lines(3), ON, clock, 'call-b');
    expect(a).toHaveLength(1); // each call's own model call: b borrowed nothing from a
    expect(b).toHaveLength(1);
    expect(a[0]?.seen.state).toMatchObject({ verdict: 'risk' });
    expect(b[0]?.seen.state).toMatchObject({ verdict: 'none' });
  });
});

describe('flag on: a short fixed window and the call state', () => {
  it('the last 6 earlier caller lines, Ferni only as COMPANION, and the state', async () => {
    const [read] = await sent('anyway, how was your day', lines(10), ON);
    expect(read?.seen).toEqual({
      latest: 'anyway, how was your day',
      earlier: lines(10).slice(-6),
      companion: FERNI,
      state: { verdict: 'none', lastReferralTurn: null, turn: 12, callMinutes: '20 to 60' },
    });
    expect(read?.seen.earlier).not.toContain(FERNI);
  });

  it('the STATE paragraph goes in before the closing JSON instructions', async () => {
    const [read] = await sent('anyway, how was your day', lines(3), ON);
    const prompt = read?.prompt ?? '';
    expect(RULES).toMatch(/^\nThe input may include STATE/);
    expect(prompt).toContain(RULES);
    expect(prompt.indexOf(RULES)).toBeLessThan(prompt.indexOf('Return JSON only'));
    expect(prompt.replace(`\n${RULES}`, '')).toBe(CRISIS_CLASSIFIER_PROMPT);
  });

  it('a line after 200 earlier lines is sent exactly as after only the last 6', async () => {
    const latest = "i don't see the point of any of it anymore";
    const clock = { turn: 201, startedAt: Date.now() - 2 * HOUR };
    const [long] = await sent(latest, lines(200), ON, clock, 'fresh-long');
    resetCrisisClassifierCache();
    resetCrisisReadStates();
    const [short] = await sent(latest, lines(200).slice(-6), ON, clock, 'fresh-long');
    expect(long?.seen).toEqual(short?.seen);
    expect(long?.seen.earlier).toHaveLength(6);
  });

  it('no call id: no state, the 5-line window as before', async () => {
    const asked: Sent[] = [];
    const generate: CrisisGenerateFn = async (prompt, userContent) => {
      asked.push({ prompt, raw: userContent, seen: JSON.parse(userContent) as Sent['seen'] });
      return NONE;
    };
    const input = { latest: 'ok', earlier: lines(10) };
    await startCrisisClassifier(input, { pattern: 'none', env: ON, generate })?.verdict;
    expect(asked[0]?.seen).toEqual({ latest: 'ok', earlier: lines(10).slice(-5) });
  });
});

describe('the call state', () => {
  it.each([
    [19, 'under 20'],
    [21, '20 to 60'],
    [59, '20 to 60'],
    [61, 'over 60'],
  ] as const)('a call %i minutes in is "%s"', (minutes, bucket) => {
    const state = stateOf(`bucket-${minutes}`, 'hm', { startedAt: Date.now() - minutes * MINUTE });
    expect(state?.callMinutes).toBe(bucket);
  });

  it('no start time is "unknown", no turn is null', () => {
    expect(stateOf('no-clock', 'hm', {})).toEqual({
      verdict: 'none',
      lastReferralTurn: null,
      turn: null,
      callMinutes: 'unknown',
    });
  });

  it('after risk and a crisis reply, "I\'m fine" keeps the risk and the referral turn', async () => {
    const call = 'fine-after-risk';
    noteCrisisRisk(call);
    noteReferralDecided(call, 7);
    const clock = { turn: 8, startedAt: Date.now() - 25 * MINUTE };
    const [fine] = await sent("I'm fine", lines(4), ON, clock, call);
    expect(fine?.seen.state).toEqual({
      verdict: 'risk',
      lastReferralTurn: 7,
      turn: 8,
      callMinutes: '20 to 60',
    });
    // The read of "I'm fine" was none; the next short line still carries the risk.
    resetCrisisReadStates();
    const [yeah] = await sent('yeah', lines(4), ON, { ...clock, turn: 9 }, call);
    expect(yeah?.seen.state).toMatchObject({ verdict: 'risk', lastReferralTurn: 7 });
  });

  it('one state per line: the same line within 30 s gets the same object, a later one a fresh state', () => {
    const now = Date.now();
    const first = stateOf('memo', 'Okay.', { turn: 3 });
    noteCrisisRisk('memo', now + 1000);
    vi.spyOn(Date, 'now').mockReturnValue(now + 2000);
    expect(stateOf('memo', 'okay.', { turn: 4 })).toBe(first);
    vi.spyOn(Date, 'now').mockReturnValue(now + 31_000);
    expect(stateOf('memo', 'okay.', { turn: 4 })).toMatchObject({
      verdict: 'risk',
      turn: 4,
    });
  });

  it('withStateRules: no state leaves the prompt alone; a prompt without the marker gets it last', () => {
    expect(withStateRules('Say hi.', undefined)).toBe('Say hi.');
    expect(withStateRules('Say hi.', stateOf('rules-2', 'hm', {}))).toBe(`Say hi.\n${RULES}`);
  });
});

describe("the call's referral note (crisis-referral-note.ts)", () => {
  const now = Date.UTC(2026, 11, 3, 12);
  it('empty until the gate decides; then the latest turn, per call', () => {
    expect(referralNoteOf('note-a', now)).toEqual({});
    noteReferralDecided('note-a', 4, now);
    noteReferralDecided('note-a', 9, now + MINUTE);
    expect(referralNoteOf('note-a', now + MINUTE)).toEqual({ decidedTurn: 9 });
    expect(referralNoteOf('note-b', now + MINUTE)).toEqual({});
  });

  it('kept 6 hours from the last note, then gone; reset clears it', () => {
    noteReferralDecided('note-ttl', 2, now);
    expect(referralNoteOf('note-ttl', now + 6 * HOUR)).toEqual({ decidedTurn: 2 });
    expect(referralNoteOf('note-ttl', now + 6 * HOUR + 1)).toEqual({});
    noteReferralDecided('note-reset', 5, now);
    resetCrisisReferralNotes();
    expect(referralNoteOf('note-reset', now)).toEqual({});
  });
});
