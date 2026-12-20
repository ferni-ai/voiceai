import { describe, expect, it } from 'vitest';
import {
  auditFeatureFlagSprawl,
  type FeatureFlagAuditInput,
} from '../flag-sprawl-graduation-auditor.js';

describe('auditFeatureFlagSprawl', () => {
  it('returns healthy for a small owned registry within the BigQuery cap', () => {
    const report = auditFeatureFlagSprawl([
      {
        name: 'exp_learned_eou_v2',
        enabledByDefault: false,
        rolloutPercent: 25,
        ageDays: 10,
        owner: 'voice-platform',
      },
      {
        name: 'killswitch_tts_fallback',
        enabledByDefault: true,
        rolloutPercent: 100,
        ageDays: 240,
        isKillSwitch: true,
        owner: 'sre',
      },
    ]);

    expect(report.status).toBe('healthy');
    expect(report.activePerCallCount).toBe(2);
    expect(report.bqCapHeadroom).toBe(198);
    expect(report.removableCount).toBe(0);
    expect(report.countsByAction.permanent_killswitch).toBe(1);
    expect(report.countsByAction.active_experiment).toBe(1);
  });

  it('flags over_bq_cap when active flags exceed 200 and computes post-cleanup projection', () => {
    const flags: FeatureFlagAuditInput[] = Array.from({ length: 215 }, (_, idx) => ({
      name: `graduated_flag_${idx}`,
      enabledByDefault: true,
      rolloutPercent: 100,
      ageDays: idx < 180 ? 90 : 12,
      owner: 'core',
    }));

    const report = auditFeatureFlagSprawl(flags);

    expect(report.status).toBe('over_bq_cap');
    expect(report.activePerCallCount).toBe(215);
    expect(report.bqCapHeadroom).toBe(-15);
    expect(report.countsByAction.graduated_delete).toBe(180);
    expect(report.projectedActivePerCall).toBe(35);
  });

  it('classifies graduated_delete and stale_dead flags accurately', () => {
    const report = auditFeatureFlagSprawl([
      {
        name: 'old_graduated_feature',
        enabledByDefault: true,
        rolloutPercent: 100,
        ageDays: 45,
        owner: 'growth',
      },
      {
        name: 'abandoned_zero_rollout',
        enabledByDefault: false,
        rolloutPercent: 0,
        ageDays: 75,
        owner: 'growth',
      },
      {
        name: 'unevaluated_orphan',
        enabledByDefault: false,
        rolloutPercent: 10,
        ageDays: 20,
        lastEvaluatedDaysAgo: 65,
        owner: 'voice',
      },
    ]);

    expect(report.status).toBe('cleanup_recommended');
    expect(report.countsByAction.graduated_delete).toBe(1);
    expect(report.countsByAction.stale_dead).toBe(2);
    expect(report.removableCount).toBe(3);
  });

  it('recommends cleanup when flags are within cap but lack owners', () => {
    const report = auditFeatureFlagSprawl([
      {
        name: 'unowned_experiment',
        enabledByDefault: false,
        rolloutPercent: 50,
        ageDays: 5,
      },
    ]);

    expect(report.status).toBe('cleanup_recommended');
    expect(report.missingOwnerCount).toBe(1);
    expect(report.recommendations).toHaveLength(1);
    expect(report.recommendations[0]?.missingOwner).toBe(true);
  });
});
