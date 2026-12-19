import { beforeEach, describe, expect, it, vi } from 'vitest';

const capturedLogs: Array<{ module: string; level: string; args: unknown[] }> = [];

vi.mock('../../../src/utils/safe-logger.js', () => ({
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

// Import all logger-bearing modules AFTER vi.mock so module-level createLogger() binds to the spy.
import {
  detectPiiTokens,
  sanitizeOpaqueTag,
  synthesizeCalibrationRegressions,
} from '../calibration-feedback-loop.js';
import { createCrossFamilyJudge } from '../cross-family-judge.js';
import { runDreamBenchForTimeline } from '../dream-bench.js';
import { simulateScriptedLife } from '../life-script-r6.js';
import { runOfflineSelfCheck } from '../superhuman-release-gate.js';

const FORBIDDEN_PII_PATTERNS: readonly RegExp[] = [
  /Sam Rivera/i,
  /sam\.rivera@example\.com/i,
  /555-0142/,
  /\b\d{3}-\d{2}-\d{4}\b/,
  /Mia Rivera/i,
];

describe('calibration-feedback-loop PII sanitizer & deterministic synthesis', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
  });

  it('rejects PII tokens including Sam Rivera, emails, phones, SSNs, and raw quotes', () => {
    expect(detectPiiTokens('Sam Rivera mentioned knee surgery')).toContain('personal_name');
    expect(detectPiiTokens('reach me at sam.rivera@example.com')).toContain('email');
    expect(detectPiiTokens('call +1-555-0142 tomorrow')).toContain('phone');
    expect(detectPiiTokens('id 123-45-6789')).toContain('ssn');
    expect(detectPiiTokens('caller said "my sister is worried"')).toContain('raw_quote');
    expect(detectPiiTokens('domain:health_brier_high')).toEqual([]);

    expect(sanitizeOpaqueTag('Sam Rivera').clean).toBeNull();
    expect(sanitizeOpaqueTag('domain:health-brier').clean).toBe('domain:health-brier');
  });

  it('synthesizes deterministic fictional regressions and rejects contaminated inputs', () => {
    const input = {
      dreamBrierMisses: [
        {
          runId: 'dream_run_001',
          domain: 'dates' as const,
          predictionKind: 'anticipation' as const,
          brierError: 0.36,
          horizon: 'near_term' as const,
          bucketTag: 'calendar_drift',
        },
        {
          runId: 'dream_run_pii',
          domain: 'people' as const,
          predictionKind: 'risk' as const,
          brierError: 0.42,
          horizon: 'immediate' as const,
          bucketTag: 'Sam Rivera called about Mia',
        },
      ],
      retractedClusters: [
        {
          clusterId: 'clu_01',
          domain: 'work' as const,
          failureKind: 'stale_update' as const,
          count: 4,
          bucketTag: 'employer_switch',
        },
        {
          clusterId: 'clu_pii',
          domain: 'health' as const,
          failureKind: 'wrong_inference' as const,
          count: 2,
          bucketTag: 'sam.rivera@example.com',
        },
      ],
      dropReceipts: [
        {
          receiptId: 'cdr_abc123456789',
          personaId: 'maya-santos',
          category: 'health_sleep',
          dropReason: 'negative_feedback' as const,
          engagementTier: 'low' as const,
          sentimentBucket: 'negative' as const,
          wasTopicShift: false,
          wasInterrupted: false,
          recordedAt: '2026-10-15T12:00:00.000Z',
        },
      ],
    };

    const first = synthesizeCalibrationRegressions(input);
    const second = synthesizeCalibrationRegressions(input);

    expect(first.batchHash).toBe(second.batchHash);
    expect(first.synthesized).toHaveLength(3);
    expect(first.rejectedPiiCount).toBe(2);
    expect(first.synthesized.every((c) => c.sealed === false)).toBe(true);

    const serialized = JSON.stringify(first);
    for (const pat of FORBIDDEN_PII_PATTERNS) {
      expect(serialized).not.toMatch(pat);
    }
  });
});

describe('zero-PII module-load logger spies across every PR 7.1 logger-bearing module', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
  });

  it('asserts logCalls.length > 0 per logger-bearing module and zero PII leaks', async () => {
    const timeline = simulateScriptedLife({ horizon: '9w' });
    runDreamBenchForTimeline(timeline);
    runOfflineSelfCheck('cutover');

    const judge = createCrossFamilyJudge({
      generatorModel: 'gemini-3.5-flash',
      judgeModel: 'claude-sonnet-4-5',
      mode: 'offline-deterministic',
    });
    await judge.grade({
      caseId: 'sh-dev-01-case-1',
      category: 'temporal-validity',
      ask: 'When is Sam Rivera milestone?',
      gold: 'October 15',
      forbiddenWords: ['October 12'],
      response: 'Sam Rivera milestone is on October 15.',
    });

    synthesizeCalibrationRegressions({
      dreamBrierMisses: [
        {
          runId: 'run_clean_1',
          domain: 'dates',
          predictionKind: 'anticipation',
          brierError: 0.4,
          horizon: 'near_term',
          bucketTag: 'Sam Rivera',
        },
      ],
      retractedClusters: [],
      dropReceipts: [],
    });

    const expectedModules = [
      'life-script-r6',
      'dream-bench',
      'superhuman-release-gate',
      'cross-family-judge',
      'calibration-feedback-loop',
    ];

    for (const mod of expectedModules) {
      const modLogs = capturedLogs.filter((l) => l.module === mod);
      expect(modLogs.length, `expected > 0 log calls from ${mod}`).toBeGreaterThan(0);
      const serialized = JSON.stringify(modLogs);
      for (const pat of FORBIDDEN_PII_PATTERNS) {
        expect(serialized, `PII leak detected in ${mod} logs`).not.toMatch(pat);
      }
    }
  });
});
