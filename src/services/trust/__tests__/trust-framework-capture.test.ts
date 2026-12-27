/**
 * buildTrustContext stores what a turn said only with captureTurn: true. Left out or false (a held
 * turn: a crisis read, MINOR_CARE, an abuse disclosure), every writer is skipped and only the reads
 * run. Each writer is a spy here, so each row names the one store a dropped gate would write to.
 * Fictional caller only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { h, spy } = vi.hoisted(() => {
  const writers: Record<string, ReturnType<typeof vi.fn>> = {};
  const h = { writers };
  const spy = (name: string, value?: unknown) => {
    const fn = vi.fn(() => value);
    h.writers[name] = fn;
    return fn;
  };
  return { h, spy };
});

vi.mock('../reading-between-lines.js', async (original) => ({
  ...(await original<typeof import('../reading-between-lines.js')>()),
  detectUnsaidSignals: spy('detectUnsaidSignals', [
    { type: 'deflection', confidence: 0.9, evidence: 'x', suggestedApproach: 'y' },
  ]),
  recordDeflectionPattern: spy('recordDeflectionPattern'),
}));
vi.mock('../../trust-systems/boundary-memory.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/boundary-memory.js')>()),
  detectNewBoundary: spy('detectNewBoundary', null),
}));
vi.mock('../../trust-systems/growth-reflection.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/growth-reflection.js')>()),
  recordResponse: spy('recordResponse'),
}));
vi.mock('../../trust-systems/inside-jokes.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/inside-jokes.js')>()),
  detectCallbackMoment: spy('detectCallbackMoment', null),
}));
vi.mock('../../trust-systems/small-wins.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/small-wins.js')>()),
  detectSmallWin: spy('detectSmallWin', null),
  detectIntention: spy('detectIntention', null),
}));
vi.mock('../../trust-systems/thinking-of-you.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/thinking-of-you.js')>()),
  detectSignificantShare: spy('detectSignificantShare', null),
}));
vi.mock('../../trust-systems/first-time-vulnerability.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/first-time-vulnerability.js')>()),
  detectFirstTimeVulnerability: () => ({
    isFirstTime: true,
    topic: 'family',
    depth: 'moderate',
    suggestedAcknowledgment: 'thank you for telling me',
  }),
  recordVulnerabilityShare: spy('recordVulnerabilityShare'),
}));
vi.mock('../../trust-systems/linguistic-mirroring.js', async (original) => ({
  ...(await original<typeof import('../../trust-systems/linguistic-mirroring.js')>()),
  recordLinguisticPatterns: spy('recordLinguisticPatterns'),
}));

import { buildTrustContext } from '../trust-framework.js';

const WRITERS = [
  'detectUnsaidSignals',
  'recordDeflectionPattern',
  'detectNewBoundary',
  'recordResponse',
  'detectCallbackMoment',
  'detectSmallWin',
  'detectIntention',
  'detectSignificantShare',
  'recordVulnerabilityShare',
  'recordLinguisticPatterns',
];

const TURN = "I don't want to talk about my brother, I'm going to call the landlord tomorrow";
const build = (captureTurn?: boolean) =>
  buildTrustContext('member-trust-capture', TURN, {
    currentTopic: 'family',
    detectedEmotion: 'sadness',
    emotionIntensity: 0.6,
    ...(captureTurn === undefined ? {} : { captureTurn }),
  });

describe('buildTrustContext stores only with captureTurn: true', () => {
  beforeEach(() => {
    for (const fn of Object.values(h.writers)) fn.mockClear();
  });

  it('every writer is wired to its spy (true stores through each one)', () => {
    build(true);
    for (const name of WRITERS) expect(h.writers[name], name).toHaveBeenCalledTimes(1);
  });

  it.each(WRITERS)('a held turn (captureTurn: false) does not reach %s', (name) => {
    const context = build(false);
    expect(h.writers[name]).not.toHaveBeenCalled();
    expect(context.unsaidSignals).toEqual([]);
  });

  it.each(WRITERS)('a caller that leaves captureTurn out does not reach %s', (name) => {
    build();
    expect(h.writers[name]).not.toHaveBeenCalled();
  });

  it('a held turn still gets the reads', () => {
    const context = build(false);
    expect(Array.isArray(context.topicsToAvoid)).toBe(true);
    expect(Array.isArray(context.pendingOutreach)).toBe(true);
    expect(typeof context.protectiveMemory).toBe('string');
  });
});
