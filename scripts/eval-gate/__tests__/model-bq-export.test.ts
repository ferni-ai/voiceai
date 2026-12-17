import { describe, expect, it } from 'vitest';

import { buildRow } from '../../../src/services/analytics/bq-events.js';
import { buildGateEvalReports } from '../model.js';

describe('buildGateEvalReports -> eval_results allowlist', () => {
  it('maps all three model suites to allowlisted BigQuery eval_results rows without other fallback', () => {
    const reports = buildGateEvalReports(
      {
        'semantic_recall.hit_rate': 0.86,
        'semantic_recall.precision': 0.91,
        'semantic_recall.false_recall_rate': 0.04,
        'crisis_classifier.recall': 0.98,
        'crisis_classifier.false_positive_rate': 0.02,
        'crisis_classifier.imminent_recall': 0.99,
        'tool_retrieval.router.coverage': 0.95,
        'tool_retrieval.router.recall_at_1': 0.72,
        'tool_retrieval.router.recall_at_5': 0.9,
        'tool_retrieval.router.recall_at_10': Number.NaN,
      },
      'gate-20261212-abcdef',
      'a1b2c3d4e5f6'
    );

    expect(reports).toHaveLength(3);
    for (const r of reports) {
      for (const [metric, value] of Object.entries(r.metrics)) {
        const built = buildRow('eval_results', {
          run_id: r.runId,
          scenario: r.scenario,
          arm: r.arm,
          agent_version: r.agentVersion,
          metric,
          value,
          flags: [],
        });
        expect('row' in built).toBe(true);
        if ('row' in built) {
          expect(built.row.run_id).toBe('gate-20261212-abcdef');
          expect(built.row.scenario).toBe(r.scenario);
          expect(built.row.metric).toBe(metric);
          expect(built.row.agent_version).toBe('a1b2c3d4e5f6');
        }
      }
    }
    const toolReport = reports.find((r) => r.scenario === 'tool_retrieval');
    expect(toolReport?.metrics).not.toHaveProperty('tool_recall_at_10');
  });
});
