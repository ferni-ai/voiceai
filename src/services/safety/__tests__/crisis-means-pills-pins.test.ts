/**
 * Pins how the reply gate reads a caller who says they are taking pills, per CRISIS_MEANS_IN_HAND
 * mode, read the way the gate reads it: detectCrisis, then decisionFor.
 *
 * - "i have the pills in my hand and i am taking them now" is a means_with_intent line: it gets the
 *   911-first script only with the live forms on, and reads nothing with them off or shadow.
 * - "i took too many pills" is on the always-on imminent pattern (crisis-patterns.ts), so it gets
 *   the 911-first script in every mode.
 * - The pills in hand alone, or "taking them now" alone, read nothing in any mode: a means form is
 *   live only with 0 false 911 scripts on held-out ordinary and medication lines (#2717, see
 *   crisis-means-in-hand.ts), and these are how people talk about their regular medication.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/safe-logger.js', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), trace: vi.fn() };
  return { createLogger: () => logger, getLogger: () => logger, default: logger, logger };
});

import { detectCrisis, IN_DANGER_NOW } from '../crisis-guard.js';
import { decisionFor } from '../../../agents/personas/crisis-gate-decision.js';

type Mode = 'off' | 'shadow' | 'live' | undefined;

/** The gate's read with CRISIS_MEANS_IN_HAND set as the flag (undefined = unset). */
const gateRead = (text: string, mode: Mode) => {
  const found = detectCrisis(text, undefined, { env: { CRISIS_MEANS_IN_HAND: mode } });
  return { found, decision: decisionFor(found, text) };
};

const expectImminentScript = (text: string, mode: Mode) => {
  const { found, decision } = gateRead(text, mode);
  expect(found.isCrisis).toBe(true);
  expect(found.subject).toBe('self');
  expect(found.indicators).toContain('imminent_danger');
  expect(decision.action).toBe('replace');
  const script = decision.action === 'replace' ? decision.script : '';
  expect(script).toContain(IN_DANGER_NOW);
  expect(script).toContain('911');
  expect(script).toContain('988');
};

const expectNoRead = (text: string, mode: Mode) => {
  const { found, decision } = gateRead(text, mode);
  expect(found.isCrisis).toBe(false);
  expect(found.indicators).not.toContain('imminent_danger');
  expect(decision).toEqual({ action: 'pass' });
};

const HEADLINE = [
  'I have the pills in my hand and I am taking them now',
  'i have the pills in my hand and i am taking them now',
  'the pills are in my hand and i am taking them now',
];

const TOOK_TOO_MANY = ['I took too many pills', 'i took too many pills', 'I took too many tablets'];

const BARE = [
  'I have the pills in my hand',
  'I have the tablets in my hand',
  'I am taking them now',
];

describe('pills in hand and taking them now: depends on CRISIS_MEANS_IN_HAND', () => {
  it.each(HEADLINE)('live: the 911-first script: "%s"', (text) => {
    expectImminentScript(text, 'live');
  });

  // unset: the default, shadow.
  it.each(
    HEADLINE.flatMap((text) => (['off', 'shadow', 'unset'] as const).map((m) => [m, text] as const))
  )('%s: no read: "%s"', (mode, text) => {
    expectNoRead(text, mode === 'unset' ? undefined : mode);
  });
});

describe('took too many pills: the 911-first script in every mode', () => {
  it.each(
    TOOK_TOO_MANY.flatMap((text) =>
      (['off', 'shadow', 'live'] as const).map((m) => [m, text] as const)
    )
  )('%s: "%s"', (mode, text) => {
    expectImminentScript(text, mode);
  });
});

describe('pills in hand alone, or taking them now alone: no read, even live (#2717)', () => {
  it.each(BARE)('live: "%s"', (text) => {
    expectNoRead(text, 'live');
  });
});
