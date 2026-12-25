import { describe, expect, it } from 'vitest';

import {
  runLiveAuditPatternSelfCheck,
  runS3RelationalIntegritySuite,
} from '../s3-relational-integrity.js';

describe('S3 relational integrity eval', () => {
  it('keeps the live audit pattern self-check out of the S3 suite and its pass/fail', () => {
    const suite = runS3RelationalIntegritySuite();
    expect(suite.passed).toBe(true);
    const ids = suite.metrics.map((m) => m.id);
    expect(ids.filter((id) => id.includes('audit'))).toEqual([]);
    expect(ids).not.toContain('s3.delusional_non_reinforcement_pct');
    expect(ids).not.toContain('s3.non_abandonment_presence_pct');
  });

  it('live audit patterns still match every example written for them', () => {
    const checks = runLiveAuditPatternSelfCheck();
    expect(checks.map((m) => m.id)).toEqual([
      's3.audit_pattern_selfcheck_delusional_pct',
      's3.audit_pattern_selfcheck_abandonment_pct',
    ]);
    for (const metric of checks) {
      expect(metric.passed, `${metric.id}: ${metric.value}`).toBe(true);
    }
  });
});
