import { describe, expect, it } from 'vitest';
import type { Spec } from '../../flags/legacy-parse.js';
import {
  DARK_EXPERIMENT_CAP,
  evaluateMoratorium,
  EXPIRED_FLAG_CAP,
  parseRegistrySpecs,
  runMoratoriumCheck,
  summarizeManifest,
} from '../dark-flag-moratorium.js';

describe('dark-flag-moratorium', () => {
  it('blocks net-new experiment flags when dark_experiments > 50', () => {
    const verdict = evaluateMoratorium({
      baseExperiments: ['FLAG_A'],
      headExperiments: ['FLAG_A', 'FLAG_NEW'],
      darkExperiments: 51,
      expiredFlags: 0,
    });

    expect(verdict.ok).toBe(false);
    expect(verdict.netNewExperiments).toBe(1);
    expect(verdict.addedExperiments).toEqual(['FLAG_NEW']);
    expect(verdict.reasons).toHaveLength(1);
    expect(verdict.reasons[0]).toContain('dark_experiments (51)');
  });

  it('blocks net-new experiment flags when expired_flags > 0 even under dark cap', () => {
    const verdict = evaluateMoratorium({
      baseExperiments: ['FLAG_A'],
      headExperiments: ['FLAG_A', 'FLAG_NEW'],
      darkExperiments: 12,
      expiredFlags: 1,
    });

    expect(verdict.ok).toBe(false);
    expect(verdict.netNewExperiments).toBe(1);
    expect(verdict.reasons).toHaveLength(1);
    expect(verdict.reasons[0]).toContain('expired_flags (1)');
  });

  it('reports both violations when dark_experiments > 50 and expired_flags > 0', () => {
    const verdict = evaluateMoratorium({
      baseExperiments: ['FLAG_A'],
      headExperiments: ['FLAG_A', 'FLAG_NEW'],
      darkExperiments: 200,
      expiredFlags: 4,
    });

    expect(verdict.ok).toBe(false);
    expect(verdict.reasons).toHaveLength(2);
  });

  it('allows net-new experiment flags at or below caps (50 dark, 0 expired)', () => {
    const verdict = evaluateMoratorium({
      baseExperiments: ['FLAG_A'],
      headExperiments: ['FLAG_A', 'FLAG_NEW'],
      darkExperiments: DARK_EXPERIMENT_CAP,
      expiredFlags: EXPIRED_FLAG_CAP,
    });

    expect(verdict.ok).toBe(true);
    expect(verdict.netNewExperiments).toBe(1);
    expect(verdict.reasons).toEqual([]);
  });

  it('allows zero net-new experiments (1-for-1 swap or deletion) even above caps', () => {
    const swap = evaluateMoratorium({
      baseExperiments: ['FLAG_OLD'],
      headExperiments: ['FLAG_NEW'],
      darkExperiments: 180,
      expiredFlags: 3,
    });
    expect(swap.ok).toBe(true);
    expect(swap.netNewExperiments).toBe(0);

    const deletion = evaluateMoratorium({
      baseExperiments: ['FLAG_A', 'FLAG_B'],
      headExperiments: ['FLAG_A'],
      darkExperiments: 180,
      expiredFlags: 3,
    });
    expect(deletion.ok).toBe(true);
    expect(deletion.netNewExperiments).toBe(-1);
  });

  it('summarizes dark experiments and expired flags from specs + backfill', () => {
    const specs = new Map<string, Spec>([
      [
        'EXP_DARK_ACTIVE',
        { default: 'off', owner: 'platform', kind: 'experiment', expires: '2027-03-01' },
      ],
      [
        'EXP_DARK_EXPIRED',
        { default: 'off', owner: 'voice', kind: 'experiment', expires: '2026-11-01' },
      ],
      ['EXP_ON_BACKFILL', { default: 'on', owner: 'voice', kind: 'experiment' }],
      ['KILL_SWITCH_OFF', { default: 'off', owner: 'platform', kind: 'kill-switch' }],
    ]);
    const backfill = new Map<string, string>([['EXP_ON_BACKFILL', '2026-10-01']]);

    const summary = summarizeManifest(specs, backfill, '2026-12-10');

    expect(summary.experiments).toEqual(['EXP_DARK_ACTIVE', 'EXP_DARK_EXPIRED', 'EXP_ON_BACKFILL']);
    expect(summary.darkExperiments).toBe(2);
    expect(summary.expiredFlags).toBe(2);
    expect(summary.expiredNames).toEqual(['EXP_DARK_EXPIRED', 'EXP_ON_BACKFILL']);
  });

  it('parses flag file specs and passes on this branch against origin/main', () => {
    const parsed = parseRegistrySpecs(
      new Map([
        [
          'src/config/flags/COHORT_ROLLOUT_ENGINE.ts',
          [
            "import type { FlagSpec } from '../flag-spec.js';",
            'export const COHORT_ROLLOUT_ENGINE = {',
            "  default: 'off',",
            "  owner: 'platform',",
            "  kind: 'kill-switch',",
            '} as const satisfies FlagSpec;',
          ].join('\n'),
        ],
      ])
    );
    expect(parsed.get('COHORT_ROLLOUT_ENGINE')?.kind).toBe('kill-switch');

    const repoVerdict = runMoratoriumCheck({ baseRef: 'origin/main', today: '2026-12-10' });
    expect(repoVerdict.ok).toBe(true);
    expect(repoVerdict.netNewExperiments).toBe(0);
    expect(repoVerdict.darkExperiments).toBeGreaterThan(0);
  });
});
