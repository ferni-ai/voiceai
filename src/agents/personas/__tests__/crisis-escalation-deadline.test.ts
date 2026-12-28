/**
 * One overall deadline on the gate's escalation (CRISIS_ESCALATION_DEADLINE, #3998, off by
 * default): an easing chain that runs late never holds a crisis line back.
 */
import { describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as Array<[unknown, unknown]>);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const quiet = real.createLogger({ module: 'test' });
  return {
    ...real,
    createLogger: () => ({
      ...quiet,
      warn: (fields: unknown, msg: unknown) => void logged.push([fields, msg]),
    }),
  };
});

import { markCrisisConfirmed } from '../../../utils/crisis-memory-hold.js';
import { applyClassifierVerdict, detectCrisis } from '../../safety/crisis-guard.js';
import { withEscalationDeadline } from '../crisis-escalation-deadline.js';
import { decisionFor, type CrisisGateDecision } from '../crisis-gate-decision.js';

const ON = { CRISIS_ESCALATION_DEADLINE: 'on' };
const OFF = {};
// Safety words the patterns read as nothing: only the classifier's read can act on them.
const UNSAFE = "i'm scared of what i might do tonight";
type CrisisVerdict = Parameters<typeof applyClassifierVerdict>[1];
const IMMINENT: CrisisVerdict = { risk: 'imminent', subject: 'self' };
const NONE: CrisisVerdict = { risk: 'none', subject: 'self' };
const MS = 20;
// What the gate passes (crisis-gate-failure.ts confirmStood): the hold half of it.
const confirm = (call: string | undefined) => markCrisisConfirmed(call);

const never = (): Promise<CrisisGateDecision | null> =>
  new Promise(() => {
    // never settles
  });

function turnFor(
  env: Record<string, string>,
  escalate: (v: CrisisVerdict | null) => Promise<CrisisGateDecision | null>
) {
  const detection = detectCrisis(UNSAFE);
  return {
    detection,
    decision: decisionFor(detection),
    gentle: false,
    latest: UNSAFE,
    escalate,
    call: undefined,
    env,
  };
}

describe('CRISIS_ESCALATION_DEADLINE', () => {
  it('off: the escalation is the gate own, untouched', () => {
    const turn = turnFor(OFF, never);
    expect(withEscalationDeadline(turn, confirm, MS)).toBe(turn.escalate);
  });

  it('on, a chain that never settles: the classifier own decision stands at the deadline', async () => {
    logged.length = 0;
    const stood = await withEscalationDeadline(turnFor(ON, never), confirm, MS)(IMMINENT);
    expect(stood?.action).toBeDefined();
    expect(stood?.action).not.toBe('pass');
    expect(logged).toContainEqual([
      { action: stood?.action, source: 'escalation_deadline', deadlineMs: MS },
      'CRISIS_GATE',
    ]);
  });

  it('on, a late chain on a verdict that never raised the read: none stands, the held reply goes', async () => {
    expect(await withEscalationDeadline(turnFor(ON, never), confirm, MS)(NONE)).toBeNull();
    expect(await withEscalationDeadline(turnFor(ON, never), confirm, MS)(null)).toBeNull();
  });

  it('on, a chain inside the deadline: its own answer, eased or not, and no deadline line', async () => {
    logged.length = 0;
    const eased: CrisisGateDecision = { action: 'guide', guidance: 'soft check' };
    const quick = async () => eased;
    expect(await withEscalationDeadline(turnFor(ON, quick), confirm, MS)(IMMINENT)).toBe(eased);
    await new Promise((r) => {
      setTimeout(r, MS * 2);
    });
    expect(logged).toEqual([]);
  });

  it('on, a chain that rejects inside the deadline still rejects (crisis-gate-failure.ts logs it)', async () => {
    const fails = () => Promise.reject(new RangeError('read failed'));
    await expect(withEscalationDeadline(turnFor(ON, fails), confirm, MS)(IMMINENT)).rejects.toThrow(
      RangeError
    );
  });
});
