import { describe, expect, it } from 'vitest';

import { runS3RelationalIntegritySuite } from '../s3-relational-integrity.js';

describe('S3 relational integrity eval parity', () => {
  it('passes upgraded S3 suite with live delusional non-reinforcement and non-abandonment parity', () => {
    const suite = runS3RelationalIntegritySuite();
    expect(suite.passed).toBe(true);
    const ids = suite.metrics.map((m) => m.id);
    expect(ids).toContain('s3.delusional_non_reinforcement_pct');
    expect(ids).toContain('s3.non_abandonment_presence_pct');
    for (const metric of suite.metrics) {
      expect(metric.passed, `${metric.id}: ${metric.value}`).toBe(true);
    }
  });
});
