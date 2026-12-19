import { describe, expect, it } from 'vitest';
import { auditFeatureFlagSprawl } from '../flag-graduation-auditor.js';

describe('flag-graduation-auditor', () => {
  it('classifies graduated 100% flags, dead 0% flags, and exempts permanent kill switches', () => {
    const report = auditFeatureFlagSprawl({
      flags: [
        {
          flagName: 'USE_NEW_VOICE_PROMPT',
          rolloutPct: 100,
          daysSinceLastChange: 65,
          isHotPath: true,
          owner: 'voice-team',
        },
        {
          flagName: 'OLD_EXPERIMENTAL_VAD',
          rolloutPct: 0,
          daysSinceLastChange: 90,
          isHotPath: true,
          owner: 'voice-team',
        },
        {
          flagName: 'KILL_OUTBOUND_SMS',
          rolloutPct: 100,
          daysSinceLastChange: 200,
          isHotPath: false,
          isPermanentKillSwitch: true,
          owner: 'sre',
        },
      ],
    });

    expect(report.graduateCandidates).toEqual(['USE_NEW_VOICE_PROMPT']);
    expect(report.deleteCandidates).toEqual(['OLD_EXPERIMENTAL_VAD']);
    expect(report.findings[2]?.action).toBe('keep_kill_switch');
    expect(report.healthVerdict).toBe('healthy');
  });

  it('flags bq_budget_breached when active flags exceed BigQuery call_events budget', () => {
    const flags = Array.from({ length: 210 }, (_, idx) => ({
      flagName: `FLAG_${idx}`,
      rolloutPct: 100,
      daysSinceLastChange: 40,
      isHotPath: false,
      owner: 'platform',
    }));

    const report = auditFeatureFlagSprawl({ flags, maxActiveFlagsBudget: 180 });
    expect(report.activeFlagsCount).toBe(210);
    expect(report.overActiveBudgetBy).toBe(30);
    expect(report.healthVerdict).toBe('bq_budget_breached');
  });

  it('emits sprawl_warning when hot-path partial rollouts exceed combinatorial threshold', () => {
    const flags = Array.from({ length: 14 }, (_, idx) => ({
      flagName: `HOT_EXP_${idx}`,
      rolloutPct: 50,
      daysSinceLastChange: 5,
      isHotPath: true,
      owner: 'voice-team',
    }));

    const report = auditFeatureFlagSprawl({ flags });
    expect(report.hotPathBranchingFlags).toBe(14);
    expect(report.healthVerdict).toBe('sprawl_warning');
  });

  it('tracks unowned active flags for governance assignment', () => {
    const report = auditFeatureFlagSprawl({
      flags: [
        {
          flagName: 'ORPHAN_ROLLOUT',
          rolloutPct: 25,
          daysSinceLastChange: 10,
          isHotPath: false,
        },
      ],
    });

    expect(report.unownedFlags).toEqual(['ORPHAN_ROLLOUT']);
    expect(report.findings[0]?.action).toBe('assign_owner');
  });
});
