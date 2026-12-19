import { describe, expect, it } from 'vitest';
import { analyzeFlagGraduations, type FlagTelemetryRecord } from '../flag-graduation-analyzer.js';

describe('flag-graduation-analyzer', () => {
  it('classifies graduated, removable, orphan, killswitch, and active experiment flags', () => {
    const flags: FlagTelemetryRecord[] = [
      {
        name: 'ENABLE_VOICE_SHIELD_V2',
        category: 'rollout',
        defaultEnabled: true,
        enabledCallRatio: 1.0,
        daysSinceLastToggle: 45,
        callSites: 8,
        guardrailRegressionCount: 0,
      },
      {
        name: 'LEGACY_ECHO_FALLBACK',
        category: 'experiment',
        defaultEnabled: false,
        enabledCallRatio: 0.0,
        daysSinceLastToggle: 60,
        callSites: 3,
        guardrailRegressionCount: 0,
      },
      {
        name: 'UNUSED_PROMPT_TOGGLE',
        category: 'experiment',
        defaultEnabled: true,
        enabledCallRatio: 1.0,
        daysSinceLastToggle: 90,
        callSites: 0,
        guardrailRegressionCount: 0,
      },
      {
        name: 'EMERGENCY_OUTBOUND_FREEZE',
        category: 'killswitch',
        defaultEnabled: false,
        enabledCallRatio: 0.0,
        daysSinceLastToggle: 120,
        callSites: 2,
        guardrailRegressionCount: 0,
      },
      {
        name: 'NEW_TTS_PROSODY_AB',
        category: 'experiment',
        defaultEnabled: false,
        enabledCallRatio: 0.5,
        daysSinceLastToggle: 7,
        callSites: 4,
        guardrailRegressionCount: 0,
      },
    ];

    const report = analyzeFlagGraduations(flags);
    expect(report.counts).toEqual({
      readyToGraduate: 1,
      readyToRemove: 1,
      staleOrphan: 1,
      activeExperiment: 1,
      permanentKillswitch: 1,
    });
    expect(report.topPruningCandidates.map((c) => c.name)).toEqual([
      'ENABLE_VOICE_SHIELD_V2',
      'UNUSED_PROMPT_TOGGLE',
      'LEGACY_ECHO_FALLBACK',
    ]);
  });

  it('blocks graduation when guardrail regressions are present', () => {
    const report = analyzeFlagGraduations([
      {
        name: 'RISKY_CACHE_REWRITE',
        category: 'rollout',
        defaultEnabled: true,
        enabledCallRatio: 1.0,
        daysSinceLastToggle: 50,
        callSites: 4,
        guardrailRegressionCount: 2,
      },
    ]);

    expect(report.decisions[0]?.action).toBe('active_experiment');
    expect(report.decisions[0]?.reason).toBe('guardrail_regressions_present');
  });

  it('computes BigQuery 200-flag cap overflow accurately', () => {
    const flags: FlagTelemetryRecord[] = Array.from({ length: 225 }, (_, i) => ({
      name: `FLAG_${String(i)}`,
      category: 'rollout',
      defaultEnabled: true,
      enabledCallRatio: 1.0,
      daysSinceLastToggle: 40,
      callSites: 2,
      guardrailRegressionCount: 0,
    }));

    const report = analyzeFlagGraduations(flags);
    expect(report.estimatedActivePerCall).toBe(225);
    expect(report.overBigQueryCapBy).toBe(25);
    expect(report.topPruningCandidates).toHaveLength(25);
  });

  it('handles empty flag inventory cleanly', () => {
    const report = analyzeFlagGraduations([]);
    expect(report.totalFlags).toBe(0);
    expect(report.overBigQueryCapBy).toBe(0);
    expect(report.topPruningCandidates).toEqual([]);
  });
});
