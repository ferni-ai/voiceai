import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const capturedLogs: Array<{ module: string; level: string; args: unknown[] }> = [];

vi.mock('../../utils/safe-logger.js', () => ({
  createLogger: (opts: string | { module?: string }) => {
    const mod = typeof opts === 'string' ? opts : (opts.module ?? 'unknown');
    const rec =
      (level: string) =>
      (...args: unknown[]): void => {
        capturedLogs.push({ module: mod, level, args });
      };
    return {
      debug: rec('debug'),
      info: rec('info'),
      warn: rec('warn'),
      error: rec('error'),
      fatal: rec('fatal'),
      trace: rec('trace'),
      child: () => ({
        debug: rec('debug'),
        info: rec('info'),
        warn: rec('warn'),
        error: rec('error'),
      }),
    };
  },
}));

import { flagOn } from '../../config/env-flag.js';
import { ContextOutcomeTracker } from '../context-outcome-tracker.js';

describe('EVAL_CALIBRATION_FEEDBACK drop receipts & zero-PII logger spy', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
    delete process.env['EVAL_CALIBRATION_FEEDBACK'];
  });

  afterEach(() => {
    delete process.env['EVAL_CALIBRATION_FEEDBACK'];
  });

  it('defaults EVAL_CALIBRATION_FEEDBACK to off and emits zero receipts when disabled', () => {
    expect(flagOn('EVAL_CALIBRATION_FEEDBACK')).toBe(false);
    const tracker = new ContextOutcomeTracker();
    tracker.recordInjections({
      sessionId: 'sess-sam-rivera',
      turnNumber: 1,
      userId: 'Sam Rivera',
      personaId: 'maya-santos',
      categories: ['health_sleep'],
      injectionCount: 1,
      totalPriority: 5,
      timestamp: 1730000000000,
    });
    tracker.recordOutcome('sess-sam-rivera', 1, {
      userContinued: false,
      responseEngagement: 'low',
      sentimentDelta: -0.5,
      wasTopicShift: true,
      positiveFeedback: false,
      negativeFeedback: true,
      responseLatencyMs: 900,
      wasInterrupted: false,
    });
    expect(tracker.getCalibrationDropReceipts()).toHaveLength(0);
  });

  it('records anonymized drop receipts when flag is on and logs zero PII', () => {
    process.env['EVAL_CALIBRATION_FEEDBACK'] = 'on';
    expect(flagOn('EVAL_CALIBRATION_FEEDBACK')).toBe(true);

    const tracker = new ContextOutcomeTracker();
    tracker.recordInjections({
      sessionId: 'sess-Sam Rivera-555-0142',
      turnNumber: 2,
      userId: 'sam.rivera@example.com',
      personaId: 'ferni',
      categories: ['dates_milestone', 'health_sleep'],
      injectionCount: 2,
      totalPriority: 8,
      timestamp: 1730000001000,
    });
    tracker.recordOutcome('sess-Sam Rivera-555-0142', 2, {
      userContinued: true,
      responseEngagement: 'low',
      sentimentDelta: -0.35,
      wasTopicShift: false,
      positiveFeedback: false,
      negativeFeedback: true,
      responseLatencyMs: 650,
      wasInterrupted: false,
    });

    const receipts = tracker.getCalibrationDropReceipts();
    expect(receipts).toHaveLength(2);
    expect(receipts[0]?.dropReason).toBe('negative_feedback');

    const modLogs = capturedLogs.filter((l) => l.module === 'calibration-drop-receipts');
    expect(modLogs.length).toBeGreaterThan(0);

    const serialized = JSON.stringify({ receipts, modLogs });
    expect(serialized).not.toMatch(/Sam Rivera/i);
    expect(serialized).not.toMatch(/sam\.rivera@example\.com/i);
    expect(serialized).not.toMatch(/555-0142/);

    tracker.clearCalibrationDropReceipts();
    expect(tracker.getCalibrationDropReceipts()).toHaveLength(0);
  });
});
