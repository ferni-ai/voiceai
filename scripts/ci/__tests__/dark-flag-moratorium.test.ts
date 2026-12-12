import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Spec } from '../../flags/legacy-parse.js';
import {
  DARK_EXPERIMENT_CAP,
  evaluateMoratorium,
  EXPIRED_FLAG_CAP,
  parseRegistrySpecs,
  runMoratoriumCheck,
  summarizeManifest,
} from '../dark-flag-moratorium.js';

let tempRepoRoot: string | undefined;

afterEach(() => {
  vi.unstubAllEnvs();
  if (tempRepoRoot) {
    rmSync(tempRepoRoot, { recursive: true, force: true });
    tempRepoRoot = undefined;
  }
});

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

  it('parses flag file specs and passes on this branch against HEAD', () => {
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

    const repoVerdict = runMoratoriumCheck({ baseRef: 'HEAD', today: '2026-12-10' });
    expect(repoVerdict.ok).toBe(true);
    expect(repoVerdict.netNewExperiments).toBe(0);
    expect(repoVerdict.darkExperiments).toBeGreaterThan(0);
  });

  it('resolves base via resolveBase(repoRoot) and blocks a net-new experiment over cap', () => {
    const root = mkdtempSync(join(tmpdir(), 'dark-flag-moratorium-'));
    tempRepoRoot = root;
    const git = (...args: string[]): string =>
      execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
        cwd: root,
        encoding: 'utf8',
      }).trim();
    const write = (relPath: string, text: string): void => {
      const fullPath = join(root, relPath);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, text);
    };

    const baseEntries = Array.from(
      { length: DARK_EXPERIMENT_CAP + 1 },
      (_, idx) => `  DARK_EXP_${idx}: { default: 'off', owner: 'platform', kind: 'experiment' },`
    ).join('\n');
    write('src/config/flag-manifest-blocks.ts', `export const FLAGS = {\n${baseEntries}\n};\n`);
    write('src/config/flag-lifecycle-backfill.ts', 'export const BACKFILL = {};\n');
    write(
      'src/config/flags/BASE_SWITCH.ts',
      [
        "import type { FlagSpec } from '../flag-spec.js';",
        'export const BASE_SWITCH = {',
        "  default: 'off',",
        "  owner: 'platform',",
        "  kind: 'kill-switch',",
        '} as const satisfies FlagSpec;',
      ].join('\n')
    );

    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    const baseSha = git('rev-parse', 'HEAD');

    write(
      'src/config/flags/NET_NEW_EXPERIMENT.ts',
      [
        "import type { FlagSpec } from '../flag-spec.js';",
        'export const NET_NEW_EXPERIMENT = {',
        "  default: 'off',",
        "  owner: 'platform',",
        "  kind: 'experiment',",
        "  expires: '2027-06-01',",
        '} as const satisfies FlagSpec;',
      ].join('\n')
    );

    vi.stubEnv('GITHUB_ACTIONS', '');
    vi.stubEnv('GITHUB_EVENT_PATH', '');
    vi.stubEnv('QUALITY_BASE', baseSha);

    const verdict = runMoratoriumCheck({ repoRoot: root, today: '2026-12-10' });
    expect(verdict.ok).toBe(false);
    expect(verdict.netNewExperiments).toBe(1);
    expect(verdict.addedExperiments).toEqual(['NET_NEW_EXPERIMENT']);
    expect(verdict.darkExperiments).toBe(DARK_EXPERIMENT_CAP + 2);
  });
});
