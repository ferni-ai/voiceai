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

import type { CrisisVerdict } from '../../../services/safety/index.js';
import { detectCrisis } from '../../../services/safety/crisis-guard.js';
import { withEscalationDeadline } from '../crisis-escalation-deadline.js';
import { decisionFor, type CrisisGateDecision } from '../crisis-gate-decision.js';

const ON = { CRISIS_ESCALATION_DEADLINE: 'on' };
const OFF = {};
// Safety words the patterns read as nothing: only the classifier's read can act on them.
const UNSAFE = "i'm scared of what i might do tonight";
const IMMINENT = { risk: 'imminent', subject: 'self' } as CrisisVerdict;
const NONE = { risk: 'none', subject: 'self' } as CrisisVerdict;
const MS = 20;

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
    expect(withEscalationDeadline(turn, MS)).toBe(turn.escalate);
  });

  it('on, a chain that never settles: the classifier own decision stands at the deadline', async () => {
    logged.length = 0;
    const stood = await withEscalationDeadline(turnFor(ON, never), MS)(IMMINENT);
    expect(stood).not.toBeNull();
    expect(stood!.action).not.toBe('pass');
    expect(logged).toContainEqual([
      { action: stood!.action, source: 'escalation_deadline', deadlineMs: MS },
      'CRISIS_GATE',
    ]);
  });

  it('on, a late chain on a verdict that never raised the read: none stands, the held reply goes', async () => {
    expect(await withEscalationDeadline(turnFor(ON, never), MS)(NONE)).toBeNull();
    expect(await withEscalationDeadline(turnFor(ON, never), MS)(null)).toBeNull();
  });

  it('on, a chain inside the deadline: its own answer, eased or not, and no deadline line', async () => {
    logged.length = 0;
    const eased: CrisisGateDecision = { action: 'guide', guidance: 'soft check' };
    const quick = async () => eased;
    expect(await withEscalationDeadline(turnFor(ON, quick), MS)(IMMINENT)).toBe(eased);
    await new Promise((r) => {
      setTimeout(r, MS * 2);
    });
    expect(logged).toEqual([]);
  });

  it('on, a chain that rejects inside the deadline still rejects (crisis-gate-failure.ts logs it)', async () => {
    const fails = () => Promise.reject(new RangeError('read failed'));
    await expect(withEscalationDeadline(turnFor(ON, fails), MS)(IMMINENT)).rejects.toThrow(
      RangeError
    );
  });
});
