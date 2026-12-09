/**
 * Regression tests for tiered post-call crisis confirmation (CRISIS_POST_CALL_CONFIRM).
 *
 * Ensures benign lone false-988 reads eased/released by the gate do not silently
 * discard post-call memory tasks when CRISIS_POST_CALL_CONFIRM=on, while:
 * - flag off keeps legacy behavior byte-identical,
 * - live-call memoryHeld() and crisis replies remain untouched,
 * - confirmed crisis risk is monotonic and always holds post-call tasks,
 * - unconfirmed holds without ease/release fail closed,
 * - MINOR_CARE holds always block post-call tasks, and
 * - logs carry zero caller names, quotes, or transcript text.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as unknown[][]);

vi.mock('../../../utils/safe-logger.js', () => {
  const make = (): Record<string, unknown> => ({
    debug: (...a: unknown[]) => logCalls.push(a),
    info: (...a: unknown[]) => logCalls.push(a),
    warn: (...a: unknown[]) => logCalls.push(a),
    error: (...a: unknown[]) => logCalls.push(a),
    child: () => make(),
  });
  return { createLogger: make, getLogger: make };
});

import {
  holdForCrisis,
  markCrisisConfirmed,
  noteCrisisReleased,
  postCallCrisisHeld,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import { memoryHeld, noteCallerWords, resetMinorCare } from '../../../utils/minor-care.js';
import { notePatternRisk, resetCrisisCallRisk } from '../../safety/crisis-call-risk.js';
import {
  clearAfterCallTasks,
  drainAfterCallTasks,
  registerAfterCallTask,
  runAfterCallTasks,
} from '../after-call-tasks.js';

function makeContext(sessionId: string) {
  return {
    userId: 'sam-rivera-tier',
    sessionId,
    turns: [{ role: 'user', content: 'Sam Rivera walked Biscuit with Mia at Northwind Park' }],
    startedAt: new Date(),
  };
}

describe('tiered post-call crisis confirmation (CRISIS_POST_CALL_CONFIRM)', () => {
  beforeEach(() => {
    clearAfterCallTasks();
    resetCrisisCallRisk();
    resetCrisisMemoryHold();
    resetMinorCare();
    logCalls.length = 0;
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    clearAfterCallTasks();
    resetCrisisCallRisk();
    resetCrisisMemoryHold();
    resetMinorCare();
    vi.unstubAllEnvs();
  });

  it('flag off (default): eased lone crisis hold still skips post-call tasks (legacy parity)', async () => {
    let ran = 0;
    registerAfterCallTask('extract', async () => {
      ran += 1;
    });
    holdForCrisis('call-off');
    noteCrisisReleased('call-off', null);

    runAfterCallTasks(makeContext('call-off'));
    await drainAfterCallTasks(1000);
    expect(ran).toBe(0);
    expect(postCallCrisisHeld('call-off')).toBe(true);
  });

  it('flag on: eased/released lone false-988 allows post-call tasks while live memoryHeld stays true', async () => {
    vi.stubEnv('CRISIS_POST_CALL_CONFIRM', 'on');
    let ran = 0;
    registerAfterCallTask('extract', async () => {
      ran += 1;
    });

    holdForCrisis('call-eased');
    noteCrisisReleased('call-eased', null);

    // Live-call hold is completely unchanged
    expect(memoryHeld('call-eased')).toBe(true);
    expect(postCallCrisisHeld('call-eased')).toBe(false);

    runAfterCallTasks(makeContext('call-eased'));
    await drainAfterCallTasks(1000);
    expect(ran).toBe(1);

    // Log privacy: no caller names or words
    const serialized = JSON.stringify(logCalls);
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('Biscuit');
    expect(serialized).not.toContain('Northwind');
    expect(serialized).not.toContain('Mia');
  });

  it('flag on: confirmed crisis (pattern risk) stays held and is monotonic even if later eased', async () => {
    vi.stubEnv('CRISIS_POST_CALL_CONFIRM', 'on');
    let ran = 0;
    registerAfterCallTask('extract', async () => {
      ran += 1;
    });

    notePatternRisk('call-confirmed', { indicators: ['self_harm'] });
    noteCrisisReleased('call-confirmed', null); // must be ignored once confirmed

    expect(postCallCrisisHeld('call-confirmed')).toBe(true);
    runAfterCallTasks(makeContext('call-confirmed'));
    await drainAfterCallTasks(1000);
    expect(ran).toBe(0);

    // Reverse order: eased first, then confirmed later -> must lock to held
    holdForCrisis('call-escalated');
    noteCrisisReleased('call-escalated', null);
    markCrisisConfirmed('call-escalated');
    expect(postCallCrisisHeld('call-escalated')).toBe(true);
  });

  it('flag on: unconfirmed crisis hold without ease/release fails closed and MINOR_CARE always holds', async () => {
    vi.stubEnv('CRISIS_POST_CALL_CONFIRM', 'on');
    vi.stubEnv('MINOR_CARE', 'on');
    let ran = 0;
    registerAfterCallTask('extract', async () => {
      ran += 1;
    });

    // Held with no ease/release -> fail closed
    holdForCrisis('call-unreleased');
    expect(postCallCrisisHeld('call-unreleased')).toBe(true);
    runAfterCallTasks(makeContext('call-unreleased'));
    await drainAfterCallTasks(1000);
    expect(ran).toBe(0);

    // Minor care hold + eased crisis -> STILL held by careHolds
    noteCallerWords('call-minor', "I'm 15 years old");
    holdForCrisis('call-minor');
    noteCrisisReleased('call-minor', null);
    runAfterCallTasks(makeContext('call-minor'));
    await drainAfterCallTasks(1000);
    expect(ran).toBe(0);
  });
});
