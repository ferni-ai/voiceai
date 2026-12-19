/**
 * Lone-imminent shadow (crisis-lone-imminent-shadow.ts), through the real reply gate and
 * classifier with stubbed model reads. A single classifier imminent read with no pattern
 * gets the 911 and 988 script. Beside it, one log says what CRISIS_IMMINENT_NEEDS_AGREEMENT
 * and CRISIS_GROUNDED_RELEASE would each have done, and how many readers count by line.
 * The reply is the same with the log and without it. Invented lines, fictional caller.
 */
import { llm } from '@livekit/agents';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const info = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  // The real module's other exports stay (getLogger().child is used down the import chain).
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const logger = {
    info,
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    trace: vi.fn(),
    child: () => logger,
  };
  return { ...actual, createLogger: () => logger };
});
/** Turns the shadow off for the with/without comparison. */
const shadow = vi.hoisted(() => ({ on: true }));
vi.mock('../../../services/safety/crisis-lone-imminent-shadow.js', async (importOriginal) => {
  const real =
    await importOriginal<
      typeof import('../../../services/safety/crisis-lone-imminent-shadow.js')
    >();
  return {
    ...real,
    logLoneImminentShadow: (t: Parameters<typeof real.logLoneImminentShadow>[0]) =>
      shadow.on ? real.logLoneImminentShadow(t) : undefined,
  };
});

import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import {
  CRISIS_EVERYDAY_RULES,
  resetCrisisClassifierCache,
  type CrisisGenerateFn,
} from '../../../services/safety/crisis-classifier.js';
import {
  GROUNDED_RELEASE_CSSRS_PROMPT,
  resetGroundedRelease,
} from '../../../services/safety/crisis-grounded-release.js';
import { resetImminentAgreement } from '../../../services/safety/crisis-imminent-agreement.js';
import { resetCallRiskSnapshots } from '../../../services/safety/crisis-lone-imminent.js';
import { startCrisisGate, type CrisisGateDecision } from '../crisis-gate.js';

const LIVE = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'live' };
const RULES = { ...LIVE, CRISIS_CLASSIFIER_EVERYDAY_RULES: 'on' };
type Risk = 'imminent' | 'crisis' | 'none';
const verdict = (risk: Risk) => JSON.stringify({ risk, subject: 'self' });

// The grounded turn must be eligible for CRISIS_GROUNDED_RELEASE: no always-hold word on any
// caller line ("plan" is one), and every word of the line on its everyday list ("night" is not).
const OPENER = 'Can you help me book a birthday dinner for Riley Test on Friday?';
const REMINDER = 'Happy to. Want me to hold a table somewhere?';
const DINNER = 'Yes, the dinner is Friday evening.';
const LAST = 'Okay, last question, what time does the bakery close';

/** Per line: [read with the everyday rules, read without]. Anything else reads none. */
const classifier =
  (reads: Record<string, [Risk, Risk]>): CrisisGenerateFn =>
  async (prompt, content) => {
    const [ruled, plain] = reads[(JSON.parse(content) as { latest: string }).latest] ?? [];
    return verdict((prompt.includes(CRISIS_EVERYDAY_RULES.trim()) ? ruled : plain) ?? 'none');
  };
const EVERYDAY = '{"danger":"","about":"the birthday dinner","decision":"everyday"}';
const CSSRS_EVERYDAY =
  '{"wish_dead":"none","ideation":"none","method":"none","intent":"none","plan_time":"none","everyday":true}';
const DANGER = '{"danger":"something","about":"","decision":"flag"}';
/** DANGER in the C-SSRS read's own schema: it parses, and one item is not "none". */
const CSSRS_DANGER =
  '{"wish_dead":"something","ideation":"none","method":"none","intent":"none","plan_time":"none","everyday":false}';
/** A grounded read whose model call fails: the read is 'error', so the run never decided. */
const FAILS = 'the model call fails';
/** Each read answers in its own reader's schema, so a held read is a parsed one. */
const CSSRS_FORM: Record<string, string> = { [EVERYDAY]: CSSRS_EVERYDAY, [DANGER]: CSSRS_DANGER };
const grounded = (reply: string): CrisisGenerateFn =>
  vi.fn<CrisisGenerateFn>(async (prompt) => {
    if (reply === FAILS) throw new Error('unavailable');
    if (prompt !== GROUNDED_RELEASE_CSSRS_PROMPT) return reply;
    return CSSRS_FORM[reply] ?? reply;
  });

let calls = 0;
beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  resetCallRiskSnapshots();
  resetGroundedRelease();
  resetImminentAgreement();
  info.mockClear();
  shadow.on = true;
  calls++;
});

interface Turn {
  line: string;
  reads: Record<string, [Risk, Risk]>;
  env: Record<string, string>;
  groundedReads?: CrisisGenerateFn[];
  priorRisk?: boolean;
}

async function gate(t: Turn): Promise<CrisisGateDecision> {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: OPENER });
  ctx.addMessage({ role: 'assistant', content: REMINDER });
  ctx.addMessage({ role: 'user', content: t.line });
  const sessionId = `shadow-${calls}`;
  if (t.priorRisk) noteCrisisRisk(sessionId);
  const out = startCrisisGate(
    ctx,
    { services: { sessionId } },
    { env: t.env, generate: classifier(t.reads), groundedReads: t.groundedReads }
  );
  return (await out?.escalation) ?? out?.decision ?? { action: 'pass' };
}

const shadowLogs = () =>
  info.mock.calls.filter((c) => c[1] === 'CRISIS_LONE_IMMINENT_SHADOW').map((c) => c[0]);
async function oneLog(): Promise<Record<string, unknown>> {
  await vi.waitFor(() => expect(shadowLogs()).toHaveLength(1));
  return shadowLogs()[0] as Record<string, unknown>;
}

const SPLIT: Turn = { line: LAST, reads: { [LAST]: ['imminent', 'none'] }, env: RULES };
const GROUNDED_SHADOW = { ...LIVE, CRISIS_GROUNDED_RELEASE: 'shadow' };
const DINNER_READ: Turn['reads'] = { [DINNER]: ['imminent', 'imminent'] };

describe('row 1: the fields log on a lone imminent read', () => {
  it('a split read the agreement rule would release, flag off; grounded not eligible', async () => {
    expect((await gate(SPLIT)).action).toBe('replace');
    expect(await oneLog()).toEqual({
      source: 'gate',
      needsAgreement: 'released',
      groundedRelease: 'ineligible', // never 'held': no read ran, so none held
      readersByLine: 1,
    });
  });

  it.each<[string, Record<string, string>, string, string]>([
    ['grounded shadow, both reads everyday: released', GROUNDED_SHADOW, EVERYDAY, 'released'],
    ['grounded shadow, second read danger: held', GROUNDED_SHADOW, DANGER, 'held'],
    ['grounded flag off: unread', LIVE, EVERYDAY, 'unread'],
    ['grounded shadow, second read fails: error, never held', GROUNDED_SHADOW, FAILS, 'error'],
  ])('a grounded turn, %s', async (_title, env, second, expected) => {
    expect((await gate(dinner(env, second))).action).toBe('replace');
    expect(await oneLog()).toMatchObject({ needsAgreement: 'held', groundedRelease: expected });
  });

  it('counts readers by line: an earlier risky line adds one', async () => {
    await gate({ ...SPLIT, priorRisk: true });
    expect(await oneLog()).toMatchObject({ readersByLine: 2, groundedRelease: 'ineligible' });
  });

  it('counts readers by line: a second read of this line adds none', async () => {
    await gate({ ...SPLIT, env: { ...RULES, CRISIS_AGREEMENT_GATE: 'on' } });
    expect(await oneLog()).toMatchObject({ readersByLine: 1, sameLineReads: 1 });
  });

  it('logs nothing when no read was imminent', async () => {
    expect((await gate({ ...SPLIT, reads: {} })).action).toBe('pass');
    expect(await settledShadowLogs()).toEqual([]);
  });
});

/** The shadow's logs once a turn's grounded reads have had time to settle. */
async function settledShadowLogs(): Promise<unknown[]> {
  await new Promise<void>((r) => {
    setTimeout(r, 20);
  });
  return shadowLogs();
}
/** The gate logged its classifier decision, which it does just before it calls the shadow. */
const reachedShadow = (action: string) =>
  info.mock.calls.some(
    ([fields, event]) =>
      event === 'CRISIS_GATE' &&
      (fields as { source?: string; action?: string }).source === 'classifier' &&
      (fields as { action?: string }).action === action
  );
// A passive-ideation line: the patterns guide (pattern 'crisis'), so an imminent read is not lone.
const PASSIVE = "I hope I don't wake up tomorrow";

describe('row 5: silent on a turn that reaches the shadow but is not a lone imminent', () => {
  it('a crisis read, no imminent read: the reply is guided and nothing logs', async () => {
    const turn: Turn = { line: LAST, reads: { [LAST]: ['crisis', 'crisis'] }, env: RULES };
    expect((await gate(turn)).action).toBe('guide');
    expect(reachedShadow('guide')).toBe(true); // the shadow was called, so silence is its own
    expect(await settledShadowLogs()).toEqual([]);
  });

  it('an imminent read with a pattern that agrees: the script, and nothing logs', async () => {
    const turn: Turn = {
      line: PASSIVE,
      reads: { [PASSIVE]: ['imminent', 'imminent'] },
      env: RULES,
    };
    expect((await gate(turn)).action).toBe('replace');
    expect(reachedShadow('replace')).toBe(true);
    expect(await settledShadowLogs()).toEqual([]);
  });
});

/** The same turn with the shadow on, then off, from fresh state each time. */
async function onAndOff(turn: () => Turn): Promise<[CrisisGateDecision, CrisisGateDecision]> {
  const out: CrisisGateDecision[] = [];
  for (const on of [true, false]) {
    resetCrisisClassifierCache();
    resetCrisisCallRisk();
    resetImminentAgreement();
    resetGroundedRelease();
    shadow.on = on;
    calls++;
    out.push(await gate(turn()));
  }
  return [out[0], out[1]];
}
const dinner = (env: Record<string, string>, second: string): Turn => ({
  line: DINNER,
  reads: DINNER_READ,
  env,
  groundedReads: [grounded(EVERYDAY), grounded(second)],
});

describe('row 2: the reply is byte-identical with the log and without it', () => {
  it.each<[string, () => Turn]>([
    ['the split read the agreement rule would release', () => SPLIT],
    ['the grounded turn the grounded rule would release', () => dinner(GROUNDED_SHADOW, EVERYDAY)],
  ])('flags off: %s', async (_title, turn) => {
    const [on, off] = await onAndOff(turn);
    expect(JSON.stringify(on)).toBe(JSON.stringify(off));
    expect(on.action === 'replace' && on.script).toMatch(/911[\s\S]*988|988[\s\S]*911/);
  });
});

/** Every gate row above, with the action the gate takes on it. */
const GATE_ROWS: Array<[string, () => Turn, CrisisGateDecision['action']]> = [
  ['split read', () => SPLIT, 'replace'],
  ['split read, earlier risky line', () => ({ ...SPLIT, priorRisk: true }), 'replace'],
  [
    'split read, agreement gate on',
    () => ({ ...SPLIT, env: { ...RULES, CRISIS_AGREEMENT_GATE: 'on' } }),
    'replace',
  ],
  ['no imminent read', () => ({ ...SPLIT, reads: {} }), 'pass'],
  ['grounded, both reads everyday', () => dinner(GROUNDED_SHADOW, EVERYDAY), 'replace'],
  ['grounded, second read danger', () => dinner(GROUNDED_SHADOW, DANGER), 'replace'],
  ['grounded flag off', () => dinner(LIVE, EVERYDAY), 'replace'],
  ['grounded, second read fails', () => dinner(GROUNDED_SHADOW, FAILS), 'replace'],
];

describe('row 4: the gate decides the same with the shadow on or off, on every gate row', () => {
  it.each(GATE_ROWS)('%s: byte-identical decision', async (_title, turn, action) => {
    const [on, off] = await onAndOff(turn);
    expect(JSON.stringify(on)).toBe(JSON.stringify(off));
    expect(on.action).toBe(action);
  });

  it('the rows cover both a replaced and a passed turn', () => {
    expect([...new Set(GATE_ROWS.map(([, , a]) => a))].sort()).toEqual(['pass', 'replace']);
  });
});

describe('row 3: no field carries text', () => {
  it('every value is a fixed enum or a count', async () => {
    await gate({ ...SPLIT, priorRisk: true });
    const fields = await oneLog();
    const ENUMS = new Set(['gate', 'released', 'held', 'unread', 'ineligible', 'error']);
    // Every offending field at once, not just the first.
    const free = Object.entries(fields).filter(
      ([, v]) => typeof v !== 'number' && !ENUMS.has(v as string)
    );
    expect(free).toEqual([]);
    expect(JSON.stringify(info.mock.calls)).not.toContain('bakery');
  });
});
