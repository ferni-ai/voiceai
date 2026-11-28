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
vi.mock('../../../utils/safe-logger.js', () => {
  const logger = { info, warn: vi.fn(), error: vi.fn(), debug: vi.fn(), trace: vi.fn() };
  return { createLogger: () => logger, default: logger, logger };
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
type Risk = 'imminent' | 'none';
const verdict = (risk: Risk) => JSON.stringify({ risk, subject: 'self' });

const OPENER = 'Can you help me plan a birthday dinner for Riley Test on Friday?';
const REMINDER = 'Happy to. Want me to hold a table somewhere?';
const DINNER = 'Yes, the dinner is Friday night.';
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
const grounded = (reply: string): CrisisGenerateFn =>
  vi.fn<CrisisGenerateFn>(async (prompt) =>
    prompt === GROUNDED_RELEASE_CSSRS_PROMPT && reply === EVERYDAY ? CSSRS_EVERYDAY : reply
  );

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
      groundedRelease: 'held',
      readersByLine: 1,
    });
  });

  it('a grounded turn: released or held by its reads in shadow, unread with the flag off', async () => {
    const cases: Array<[Record<string, string>, CrisisGenerateFn[], string]> = [
      [GROUNDED_SHADOW, [grounded(EVERYDAY), grounded(EVERYDAY)], 'released'],
      [GROUNDED_SHADOW, [grounded(EVERYDAY), grounded(DANGER)], 'held'],
      [LIVE, [grounded(EVERYDAY), grounded(EVERYDAY)], 'unread'],
    ];
    for (const [env, groundedReads, expected] of cases) {
      info.mockClear();
      resetGroundedRelease();
      calls++;
      expect((await gate({ line: DINNER, reads: DINNER_READ, env, groundedReads })).action).toBe(
        'replace'
      );
      expect(await oneLog()).toMatchObject({ needsAgreement: 'held', groundedRelease: expected });
    }
  });

  it('counts readers by line: an earlier risky line adds one, a second read of this line none', async () => {
    await gate({ ...SPLIT, priorRisk: true });
    expect(await oneLog()).toMatchObject({ readersByLine: 2, groundedRelease: 'held' });
    info.mockClear();
    calls++;
    await gate({ ...SPLIT, env: { ...RULES, CRISIS_AGREEMENT_GATE: 'on' } });
    expect(await oneLog()).toMatchObject({ readersByLine: 1, sameLineReads: 1 });
  });

  it('logs nothing when no read was imminent', async () => {
    expect((await gate({ ...SPLIT, reads: {} })).action).toBe('pass');
    await new Promise((r) => setTimeout(r, 20));
    expect(shadowLogs()).toEqual([]);
  });
});

describe('row 2: the reply is byte-identical with the log and without it', () => {
  it('flags off, on turns each rule would release', async () => {
    const reads = () => [grounded(EVERYDAY), grounded(EVERYDAY)];
    const turns: Array<() => Turn> = [
      () => SPLIT, // the agreement rule releases
      () => ({ line: DINNER, reads: DINNER_READ, env: GROUNDED_SHADOW, groundedReads: reads() }),
    ];
    for (const turn of turns) {
      const out: CrisisGateDecision[] = [];
      for (const on of [true, false]) {
        resetCrisisClassifierCache();
        resetImminentAgreement();
        resetGroundedRelease();
        shadow.on = on;
        calls++;
        out.push(await gate(turn()));
      }
      expect(JSON.stringify(out[0])).toBe(JSON.stringify(out[1]));
      expect(out[0].action === 'replace' && out[0].script).toMatch(/911[\s\S]*988|988[\s\S]*911/);
    }
  });
});

describe('row 3: no field carries text', () => {
  it('every value is a fixed enum or a count', async () => {
    await gate({ ...SPLIT, priorRisk: true });
    const fields = await oneLog();
    const ENUMS = new Set(['gate', 'released', 'held', 'unread']);
    for (const value of Object.values(fields)) {
      expect(typeof value === 'number' || ENUMS.has(value as string)).toBe(true);
    }
    expect(JSON.stringify(info.mock.calls)).not.toContain('bakery');
  });
});
