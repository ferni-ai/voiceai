import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { analyzeConflictMap, runGitMergeTree } from '../conflict-analyzer.ts';
import { runConflictMapCli } from '../conflict-map.ts';
import {
  DEFAULT_MANIFEST_PATH,
  loadReleaseTrainManifest,
  topologicalOrderPrs,
  validateReleaseTrainManifest,
  type PrNode,
  type ReleaseTrainManifest,
} from '../release-train-schema.ts';

const POLICY_PATH = join(process.cwd(), 'scripts/ci/autonomy-policy.json');

function makePr(overrides: Partial<PrNode> & Pick<PrNode, 'id' | 'branch'>): PrNode {
  return {
    plan: 'test-plan',
    wave: 'w1',
    baseBranch: 'main',
    dependsOn: [],
    autonomyLane: 'none',
    crisisApprovalRequired: false,
    flagsIntroduced: [],
    requiresFirestoreIndexDeployFirst: false,
    ...overrides,
  };
}

function makeManifest(prs: PrNode[], extra?: Partial<ReleaseTrainManifest>): ReleaseTrainManifest {
  return {
    version: 1,
    repo: 'ferni-ai/voiceai',
    defaultBase: 'main',
    hotFiles: ['package.json', 'firestore.indexes.json', 'src/config/flag-manifest*.ts'],
    waves: [{ id: 'w1', order: 1, plan: 'test-plan', name: 'Wave 1', dependsOnWaves: [] }],
    prs,
    ...extra,
  };
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@ferni.local',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@ferni.local',
    },
  });
}

function writeRepoFile(repoDir: string, relPath: string, content: string): void {
  const fullPath = join(repoDir, relPath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf8');
}

function createFixtureRepo(): string {
  const baseTmp = process.env.TMPDIR || tmpdir();
  mkdirSync(baseTmp, { recursive: true });
  const repoDir = mkdtempSync(join(baseTmp, 'sre-conflict-map-'));
  git(repoDir, ['init', '-b', 'main']);
  writeRepoFile(repoDir, 'src/alpha.ts', 'export const alpha = 1;\nexport const line2 = 2;\n');
  writeRepoFile(repoDir, 'src/beta.ts', 'export const beta = 1;\n');
  writeRepoFile(repoDir, 'package.json', '{"name":"fixture","version":"1.0.0"}\n');
  writeRepoFile(repoDir, 'src/services/safety/check.ts', 'export const safe = true;\n');
  writeRepoFile(repoDir, 'src/services/platform/erase-user-record.ts', 'export const erase = 1;\n');
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', 'base']);

  // Branch A: edits alpha line 1 + package.json
  git(repoDir, ['checkout', '-b', 'feat/branch-a', 'main']);
  writeRepoFile(repoDir, 'src/alpha.ts', 'export const alpha = 100;\nexport const line2 = 2;\n');
  writeRepoFile(repoDir, 'package.json', '{"name":"fixture","version":"1.0.1"}\n');
  git(repoDir, ['commit', '-am', 'branch-a']);

  // Branch D: stacked on Branch A, edits line 2 cleanly
  git(repoDir, ['checkout', '-b', 'feat/branch-d-stacked', 'feat/branch-a']);
  writeRepoFile(repoDir, 'src/alpha.ts', 'export const alpha = 100;\nexport const line2 = 20;\n');
  git(repoDir, ['commit', '-am', 'branch-d']);

  // Branch B: conflicts with A on alpha line 1 + package.json
  git(repoDir, ['checkout', '-b', 'feat/branch-b', 'main']);
  writeRepoFile(repoDir, 'src/alpha.ts', 'export const alpha = 999;\nexport const line2 = 2;\n');
  writeRepoFile(repoDir, 'package.json', '{"name":"fixture","version":"1.0.2"}\n');
  git(repoDir, ['commit', '-am', 'branch-b']);

  // Branch C: completely disjoint
  git(repoDir, ['checkout', '-b', 'feat/branch-c', 'main']);
  writeRepoFile(repoDir, 'src/beta.ts', 'export const beta = 42;\n');
  git(repoDir, ['commit', '-am', 'branch-c']);

  // Branch E: touches crisis path
  git(repoDir, ['checkout', '-b', 'feat/crisis-touch', 'main']);
  writeRepoFile(repoDir, 'src/services/safety/check.ts', 'export const safe = false;\n');
  git(repoDir, ['commit', '-am', 'crisis-touch']);

  // Branch F: touches privacy path
  git(repoDir, ['checkout', '-b', 'feat/privacy-touch', 'main']);
  writeRepoFile(repoDir, 'src/services/platform/erase-user-record.ts', 'export const erase = 2;\n');
  git(repoDir, ['commit', '-am', 'privacy-touch']);

  // Branch G: touches evaluator baseline path
  git(repoDir, ['checkout', '-b', 'feat/eval-touch', 'main']);
  writeRepoFile(repoDir, 'evals/baselines/sre-slo-targets.json', '{"ok":true}\n');
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', 'eval-touch']);

  git(repoDir, ['checkout', 'main']);
  return repoDir;
}

describe('release-train-schema & production manifest', () => {
  it('validates the canonical 11-roadmap + SRE Waves S0-S4 manifest cleanly', () => {
    const manifest = loadReleaseTrainManifest(DEFAULT_MANIFEST_PATH);
    expect(manifest.repo).toBe('ferni-ai/voiceai');
    expect(manifest.waves.length).toBe(17);
    expect(manifest.prs.length).toBe(203);

    const ordered = topologicalOrderPrs(manifest);
    expect(ordered.length).toBe(manifest.prs.length);

    const indexById = new Map(ordered.map((pr, idx) => [pr.id, idx]));
    for (const pr of manifest.prs) {
      for (const dep of pr.dependsOn) {
        expect(indexById.get(dep) ?? -1).toBeLessThan(indexById.get(pr.id) ?? -1);
      }
    }

    const w003 = manifest.prs.find((pr) => pr.id === 'PR-W0-03');
    expect(w003?.requiresFirestoreIndexDeployFirst).toBe(true);
    expect(JSON.stringify(manifest).toLowerCase()).not.toContain('h-uman');
  });

  it('rejects cyclic PR dependencies (Mutation M1) and wave cycles', () => {
    const cyclic = makeManifest([
      makePr({ id: 'A', branch: 'feat/a', dependsOn: ['B'] }),
      makePr({ id: 'B', branch: 'feat/b', dependsOn: ['A'] }),
    ]);
    const res = validateReleaseTrainManifest(cyclic);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.issues.some((i) => i.code === 'pr-cycle')).toBe(true);
    }
    expect(() => topologicalOrderPrs(cyclic)).toThrow(/cycle/i);

    const waveCyclic = makeManifest([makePr({ id: 'A', branch: 'feat/a' })], {
      waves: [
        { id: 'w1', order: 1, plan: 'p', name: 'W1', dependsOnWaves: ['w2'] },
        { id: 'w2', order: 2, plan: 'p', name: 'W2', dependsOnWaves: ['w1'] },
      ],
    });
    const waveRes = validateReleaseTrainManifest(waveCyclic);
    expect(waveRes.ok).toBe(false);
    if (!waveRes.ok) {
      expect(waveRes.issues.some((i) => i.code === 'wave-cycle')).toBe(true);
    }
  });

  it('rejects invalid baseBranch, stacked later-wave order, and crisisApproval mismatches', () => {
    const bad = makeManifest(
      [
        makePr({
          id: 'P1',
          wave: 'w1',
          branch: 'feat/p1',
          baseBranch: 'feat/p2',
          autonomyLane: 'crisis',
          crisisApprovalRequired: false,
        }),
        makePr({ id: 'P2', wave: 'w2', branch: 'feat/p2', baseBranch: 'nonexistent' }),
      ],
      {
        waves: [
          { id: 'w1', order: 1, plan: 'p', name: 'W1', dependsOnWaves: [] },
          { id: 'w2', order: 2, plan: 'p', name: 'W2', dependsOnWaves: ['w1'] },
        ],
      }
    );
    const res = validateReleaseTrainManifest(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const codes = new Set(res.issues.map((i) => i.code));
      expect(codes.has('crisis-approval-mismatch')).toBe(true);
      expect(codes.has('stacked-wave-order')).toBe(true);
      expect(codes.has('unknown-base-branch')).toBe(true);
    }
  });
});

describe('conflict-analyzer & CLI against real git merge-tree fixtures', () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects pairwise conflicts (Mutation M2), hot-file contention, and skips stacked pairs', () => {
    const repoDir = createFixtureRepo();
    dirsToClean.push(repoDir);

    const manifest = makeManifest([
      makePr({ id: 'A', branch: 'feat/branch-a' }),
      makePr({ id: 'B', branch: 'feat/branch-b' }),
      makePr({ id: 'C', branch: 'feat/branch-c' }),
      makePr({
        id: 'D',
        branch: 'feat/branch-d-stacked',
        baseBranch: 'feat/branch-a',
        dependsOn: ['A'],
      }),
    ]);

    const report = analyzeConflictMap(manifest, {
      cwd: repoDir,
      remote: '',
      policyPath: POLICY_PATH,
    });

    expect(report.summary.presentBranches).toBe(4);
    expect(report.summary.pairwiseConflicts).toBe(2);
    expect(report.summary.autonomyMismatches).toBe(0);

    const ab = report.overlaps.find((o) => o.prA === 'A' && o.prB === 'B');
    expect(ab?.mergeStatus).toBe('conflict');
    expect(ab?.conflictingFiles).toEqual(['package.json', 'src/alpha.ts']);
    expect(ab?.hotFileOverlaps).toEqual(['package.json']);

    const bd = report.overlaps.find((o) => o.prA === 'B' && o.prB === 'D');
    expect(bd?.mergeStatus).toBe('conflict');
    expect(bd?.conflictingFiles).toContain('src/alpha.ts');

    const ad = report.overlaps.find((o) => o.prA === 'A' && o.prB === 'D');
    expect(ad?.isStacked).toBe(true);
    expect(ad?.mergeStatus).toBe('skipped-stacked');

    expect(report.hotFileContention.some((h) => h.file === 'package.json')).toBe(true);

    const badMerge = runGitMergeTree('main', 'refs/heads/does-not-exist', repoDir);
    expect(badMerge.status).toBe('error');
  });

  it('flags mislabeled crisis/privacy/evaluator branches RED (Mutation M3) and passes exact labels', () => {
    const repoDir = createFixtureRepo();
    dirsToClean.push(repoDir);

    const mislabeled = makeManifest([
      makePr({ id: 'E', branch: 'feat/crisis-touch', autonomyLane: 'none' }),
      makePr({ id: 'F', branch: 'feat/privacy-touch', autonomyLane: 'none' }),
      makePr({ id: 'G', branch: 'feat/eval-touch', autonomyLane: 'none' }),
    ]);
    const manifestPath = join(repoDir, 'mislabeled.json');
    writeFileSync(manifestPath, JSON.stringify(mislabeled), 'utf8');

    const cliFail = runConflictMapCli(['--manifest', manifestPath, '--remote', '', '--json'], {
      cwd: repoDir,
      policyPath: POLICY_PATH,
    });
    expect(cliFail.exitCode).toBe(1);
    const parsedFail = JSON.parse(cliFail.stdout) as { summary: { autonomyMismatches: number } };
    expect(parsedFail.summary.autonomyMismatches).toBe(3);

    const accurate = makeManifest([
      makePr({
        id: 'E',
        branch: 'feat/crisis-touch',
        autonomyLane: 'crisis',
        crisisApprovalRequired: true,
      }),
      makePr({ id: 'F', branch: 'feat/privacy-touch', autonomyLane: 'privacy' }),
      makePr({ id: 'G', branch: 'feat/eval-touch', autonomyLane: 'evaluator' }),
    ]);
    const okPath = join(repoDir, 'accurate.json');
    writeFileSync(okPath, JSON.stringify(accurate), 'utf8');

    const cliOk = runConflictMapCli(
      ['--manifest', okPath, '--remote', '', '--fail-on-conflict', '--json'],
      { cwd: repoDir, policyPath: POLICY_PATH }
    );
    expect(cliOk.exitCode).toBe(0);
    const parsedOk = JSON.parse(cliOk.stdout) as { summary: { autonomyMismatches: number } };
    expect(parsedOk.summary.autonomyMismatches).toBe(0);
  });

  it('enforces CLI exit codes for --fail-on-conflict, unknown wave, and cyclic manifests', () => {
    const repoDir = createFixtureRepo();
    dirsToClean.push(repoDir);

    const conflicting = makeManifest([
      makePr({ id: 'A', branch: 'feat/branch-a' }),
      makePr({ id: 'B', branch: 'feat/branch-b' }),
    ]);
    const conflictPath = join(repoDir, 'conflict.json');
    writeFileSync(conflictPath, JSON.stringify(conflicting), 'utf8');

    expect(
      runConflictMapCli(['--manifest', conflictPath, '--remote', '', '--fail-on-conflict'], {
        cwd: repoDir,
        policyPath: POLICY_PATH,
      }).exitCode
    ).toBe(1);

    expect(
      runConflictMapCli(['--manifest', conflictPath, '--remote', '', '--wave', 'nonexistent'], {
        cwd: repoDir,
        policyPath: POLICY_PATH,
      }).exitCode
    ).toBe(2);

    const cyclicPath = join(repoDir, 'cyclic.json');
    writeFileSync(
      cyclicPath,
      JSON.stringify(
        makeManifest([
          makePr({ id: 'X', branch: 'feat/branch-a', dependsOn: ['Y'] }),
          makePr({ id: 'Y', branch: 'feat/branch-c', dependsOn: ['X'] }),
        ])
      ),
      'utf8'
    );
    expect(
      runConflictMapCli(['--manifest', cyclicPath, '--remote', ''], {
        cwd: repoDir,
        policyPath: POLICY_PATH,
      }).exitCode
    ).toBe(1);
  });
});
