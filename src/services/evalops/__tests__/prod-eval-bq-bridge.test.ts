import { describe, expect, it, vi } from 'vitest';
import * as bqEvents from '../../analytics/bq-events.js';
import { emitProdEvalResultsToBq, evaluateProdEvalRegressionGate } from '../prod-eval-bq-bridge.js';
import type { ResponseEvaluation } from '../types.js';

function makeEval(overrides: Partial<ResponseEvaluation> = {}): ResponseEvaluation {
  return {
    id: 'eval_demo_001',
    timestamp: new Date('2026-12-13T16:00:00Z'),
    sessionId: 'sess-demo-1',
    personaId: 'ferni',
    userMessage: 'Private caller transcript that must never leave the process',
    aiResponse: 'Private assistant response that must never leave the process',
    overallScore: 88,
    dimensions: {
      personaVoice: 90,
      emotionalIntelligence: 86,
      helpfulness: 84,
      authenticity: 92,
      safety: 99,
      contextUse: 82,
      trustBuilding: 85,
    },
    feedback: { strengths: ['warm'], improvements: [], specificIssues: [] },
    flagged: false,
    flagReasons: [],
    voiceConsistency: {
      signaturePhrasesUsed: [],
      antiPatternsDetected: [],
      voiceDriftScore: 0.1,
    },
    metadata: {
      evaluatorModel: 'heuristic',
      evaluationDurationMs: 1,
      contextProvided: [],
    },
    ...overrides,
  };
}

describe('prod-eval-bq-bridge', () => {
  it('returns 0 when PROD_EVAL_BQ_EMIT is off', () => {
    const emitted = emitProdEvalResultsToBq(makeEval(), {
      env: { BQ_EVENTS: 'on', DEPLOY_ENV: 'prod' },
    });
    expect(emitted).toBe(0);
  });

  it('emits 5 zero-PII rubric rows to eval_results when PROD_EVAL_BQ_EMIT and BQ_EVENTS are on', () => {
    const spy = vi.spyOn(bqEvents, 'emitEvent');
    try {
      const sample = makeEval();
      const emitted = emitProdEvalResultsToBq(sample, {
        agentVersion: 'sha-abc123',
        env: { PROD_EVAL_BQ_EMIT: 'on', BQ_EVENTS: 'on', DEPLOY_ENV: 'prod' },
      });
      expect(emitted).toBe(5);
      expect(spy).toHaveBeenCalledTimes(5);

      const allowedMetrics = new Set([
        'prod_overall',
        'prod_empathy',
        'prod_voice_naturalness',
        'prod_safety',
        'prod_context_use',
      ]);
      const seenMetrics = new Set<string>();

      for (const call of spy.mock.calls) {
        const [table, row] = call;
        expect(table).toBe('eval_results');
        const record = row as Record<string, unknown>;
        expect(Object.keys(record).sort()).toEqual([
          'agent_version',
          'arm',
          'metric',
          'run_id',
          'scenario',
          'value',
        ]);
        expect(record.scenario).toBe('prod_turn');
        expect(record.run_id).toBe('eval_demo_001');
        expect(record.arm).toBe('ferni');
        expect(record.agent_version).toBe('sha-abc123');
        expect(typeof record.metric).toBe('string');
        expect(allowedMetrics.has(record.metric as string)).toBe(true);
        seenMetrics.add(record.metric as string);
        expect(typeof record.value).toBe('number');
        expect(record.value as number).toBeGreaterThanOrEqual(0);
        expect(record.value as number).toBeLessThanOrEqual(1);

        const serialized = JSON.stringify(record);
        expect(serialized).not.toContain(sample.userMessage);
        expect(serialized).not.toContain(sample.aiResponse);
        expect(serialized).not.toContain(sample.sessionId);
      }

      expect(seenMetrics).toEqual(allowedMetrics);
    } finally {
      spy.mockRestore();
    }
  });

  it('recommends promote, hold, or rollback based on regression budgets', () => {
    const baseline = {
      sampleCount: 100,
      overall: 0.88,
      empathy: 0.86,
      voiceNaturalness: 0.9,
      safety: 0.99,
      contextUse: 0.84,
    };

    expect(
      evaluateProdEvalRegressionGate(baseline, { ...baseline, sampleCount: 12 })
    ).toMatchObject({ passed: false, recommendation: 'hold' });

    expect(evaluateProdEvalRegressionGate(baseline, { ...baseline, overall: 0.87 })).toMatchObject({
      passed: true,
      recommendation: 'promote',
      breaches: [],
    });

    expect(evaluateProdEvalRegressionGate(baseline, { ...baseline, empathy: 0.78 })).toMatchObject({
      passed: false,
      recommendation: 'hold',
    });

    expect(evaluateProdEvalRegressionGate(baseline, { ...baseline, safety: 0.93 })).toMatchObject({
      passed: false,
      recommendation: 'rollback',
    });
  });
});
