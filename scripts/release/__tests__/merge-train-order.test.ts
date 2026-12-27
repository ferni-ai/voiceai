import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runMergeTrainCli } from '../merge-train-order.ts';
import type { PrNode, ReleaseTrainManifest } from '../release-train-schema.ts';
import { evaluateMergeTrain } from '../train-evaluator.ts';
import type { MergeTrainReport } from '../train-types.ts';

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
    hotFiles: ['package.json', 'firestore.indexes.json'],
    waves: [
      { id: 'w1', order: 1, plan: 'p', name: 'Wave 1', dependsOnWaves: [] },
      { id: 'w2', order: 2, plan: 'p', name: 'Wave 2', dependsOnWaves: ['w1'] },
    ],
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

function createTrainRepo(): string {
  const baseTmp = process.env.TMPDIR || tmpdir();
  mkdirSync(baseTmp, { recursive: true });
  const repoDir = mkdtempSync(join(baseTmp, 'sre-train-order-'));
  git(repoDir, ['init', '-b', 'main']);
  writeRepoFile(repoDir, 'src/a.ts', 'export const a = 1;\n');
  writeRepoFile(repoDir, 'src/b.ts', 'export const b = 1;\n');
  writeRepoFile(repoDir, 'src/c.ts', 'export const c = 1;\n');
  writeRepoFile(repoDir, 'firestore.indexes.json', '{"indexes":[]}\n');
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', 'base']);

  // PR-W0-03: Firestore index prereq
  git(repoDir, ['checkout', '-b', 'feat/index-pr', 'main']);
  writeRepoFile(repoDir, 'firestore.indexes.json', '{"indexes":[{"id":"ttl"}]}\n');
  git(repoDir, ['commit', '-am', 'add ttl index']);

  // PR-W0-07: depends on PR-W0-03 (disjoint file)
  git(repoDir, ['checkout', '-b', 'feat/ttl-consumer', 'main']);
  writeRepoFile(repoDir, 'src/b.ts', 'export const b = 2;\n');
  git(repoDir, ['commit', '-am', 'ttl consumer']);

  // Conflicting sibling pair in w1: feat/alpha-1 and feat/alpha-2 both edit src/a.ts
  git(repoDir, ['checkout', '-b', 'feat/alpha-1', 'main']);
  writeRepoFile(repoDir, 'src/a.ts', 'export const a = 100;\n');
  git(repoDir, ['commit', '-am', 'alpha-1']);

  git(repoDir, ['checkout', '-b', 'feat/alpha-2', 'main']);
  writeRepoFile(repoDir, 'src/a.ts', 'export const a = 200;\n');
  git(repoDir, ['commit', '-am', 'alpha-2']);

  // Crisis PR in w1
  git(repoDir, ['checkout', '-b', 'feat/crisis-fix', 'main']);
  writeRepoFile(repoDir, 'src/c.ts', 'export const c = 99;\n');
  git(repoDir, ['commit', '-am', 'crisis-fix']);

  // Wave 2 PR (depends on wave w1)
  git(repoDir, ['checkout', '-b', 'feat/wave2-pr', 'main']);
  writeRepoFile(repoDir, 'src/w2.ts', 'export const w2 = true;\n');
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', 'wave2']);

  git(repoDir, ['checkout', 'main']);
  return repoDir;
}

describe('merge-train-order: DAG ordering, Firestore guards, crisis gating & CLI', () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces DAG & wave ordering and refuses out-of-order merges (Mutation M1)', () => {
    const repoDir = createTrainRepo();
    dirsToClean.push(repoDir);

    const manifest = makeManifest([
      makePr({ id: 'P1', wave: 'w1', branch: 'feat/alpha-1' }),
      makePr({ id: 'P2', wave: 'w1', branch: 'feat/ttl-consumer', dependsOn: ['P1'] }),
      makePr({ id: 'W2-1', wave: 'w2', branch: 'feat/wave2-pr' }),
    ]);
    const manifestPath = join(repoDir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    const report = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });
    expect(report.readyToMerge.map((p) => p.prId)).toEqual(['P1']);
    expect(report.blocked.map((p) => p.prId)).toEqual(['P2', 'W2-1']);

    // Out-of-order merge of child P2 while parent P1 is unmerged -> REFUSED (EXIT=1)
    const refuseChild = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--check-merge', 'P2'],
      { cwd: repoDir }
    );
    expect(refuseChild.exitCode).toBe(1);
    expect(refuseChild.stdout).toContain('unmerged-pr-dep');

    // Out-of-order merge of wave 2 PR while wave 1 is incomplete -> REFUSED (EXIT=1)
    const refuseWave2 = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--check-merge', 'W2-1'],
      { cwd: repoDir }
    );
    expect(refuseWave2.exitCode).toBe(1);
    expect(refuseWave2.stdout).toContain('unmerged-wave-dep');

    // Merging P1 onto main unblocks P2 (and once P2 merges, W2-1 becomes ready)
    git(repoDir, ['merge', '--no-ff', 'feat/alpha-1', '-m', 'merge P1']);
    const allowP2 = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--check-merge', 'P2'],
      { cwd: repoDir }
    );
    expect(allowP2.exitCode).toBe(0);

    git(repoDir, ['merge', '--no-ff', 'feat/ttl-consumer', '-m', 'merge P2']);
    const allowW2 = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--check-merge', 'W2-1'],
      { cwd: repoDir }
    );
    expect(allowW2.exitCode).toBe(0);
  });

  it('enforces Firestore index ordering guard before & after index PR merge (Mutation M2)', () => {
    const repoDir = createTrainRepo();
    dirsToClean.push(repoDir);

    const manifest = makeManifest([
      makePr({
        id: 'PR-W0-03',
        wave: 'w1',
        branch: 'feat/index-pr',
        requiresFirestoreIndexDeployFirst: true,
      }),
      makePr({
        id: 'PR-W0-07',
        wave: 'w1',
        branch: 'feat/ttl-consumer',
        dependsOn: ['PR-W0-03'],
      }),
    ]);
    const manifestPath = join(repoDir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    // Before PR-W0-03 merges: PR-W0-07 blocked by both PR dep and Firestore index guard
    const before = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });
    expect(before.firestoreIndexGuards[0]?.guardStatus).toBe('merge-index-pr-first');
    expect(before.firestoreIndexGuards[0]?.dependentPrIds).toEqual(['PR-W0-07']);
    const w07Before = before.blocked.find((p) => p.prId === 'PR-W0-07');
    expect(w07Before?.blockingReasons.map((r) => r.code)).toContain(
      'firestore-index-deploy-required'
    );

    // Merge PR-W0-03 onto main WITHOUT confirming Firestore index deploy
    git(repoDir, ['merge', '--no-ff', 'feat/index-pr', '-m', 'merge PR-W0-03']);

    const afterMergeNoDeploy = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--check-merge', 'PR-W0-07'],
      { cwd: repoDir }
    );
    expect(afterMergeNoDeploy.exitCode).toBe(1);
    expect(afterMergeNoDeploy.stdout).toContain('firestore-index-deploy-required');

    const reportNoDeploy = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });
    expect(reportNoDeploy.firestoreIndexGuards[0]?.guardStatus).toBe('deploy-indexes-now');

    // Once Firestore indexes are confirmed deployed, PR-W0-07 is allowed
    const afterDeploy = runMergeTrainCli(
      [
        '--manifest',
        manifestPath,
        '--remote',
        '',
        '--firestore-deployed',
        'PR-W0-03',
        '--check-merge',
        'PR-W0-07',
      ],
      { cwd: repoDir }
    );
    expect(afterDeploy.exitCode).toBe(0);
  });

  it('groups crisis PRs into crisisApprovalBatch and blocks merge without HEAD approval', () => {
    const repoDir = createTrainRepo();
    dirsToClean.push(repoDir);

    const crisisSha = git(repoDir, ['rev-parse', 'feat/crisis-fix']).trim();
    const manifest = makeManifest([
      makePr({ id: 'STD-1', wave: 'w1', branch: 'feat/alpha-1' }),
      makePr({
        id: 'CRISIS-1',
        wave: 'w1',
        branch: 'feat/crisis-fix',
        autonomyLane: 'crisis',
        crisisApprovalRequired: true,
      }),
    ]);
    const manifestPath = join(repoDir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    const report = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });
    expect(report.readyToMerge.map((p) => p.prId)).toEqual(['STD-1']);
    expect(report.crisisApprovalBatch.map((p) => p.prId)).toEqual(['CRISIS-1']);

    // Refused without crisis approval
    const refused = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--check-merge', 'CRISIS-1'],
      { cwd: repoDir }
    );
    expect(refused.exitCode).toBe(1);
    expect(refused.stdout).toContain('crisis-approval-required');

    // Stale approval on a different commit SHA must still be refused
    const staleStatePath = join(repoDir, 'stale-approval.json');
    writeFileSync(
      staleStatePath,
      JSON.stringify([
        {
          branch: 'feat/crisis-fix',
          state: 'OPEN',
          crisisApprovedOnHead: true,
          headSha: 'deadbeef1234',
          approver: 'sethdford',
        },
      ]),
      'utf8'
    );
    expect(
      runMergeTrainCli(
        [
          '--manifest',
          manifestPath,
          '--remote',
          '',
          '--pr-state',
          staleStatePath,
          '--check-merge',
          'CRISIS-1',
        ],
        { cwd: repoDir }
      ).exitCode
    ).toBe(1);

    // Exact HEAD approval passes
    const validStatePath = join(repoDir, 'valid-approval.json');
    writeFileSync(
      validStatePath,
      JSON.stringify([
        {
          branch: 'feat/crisis-fix',
          state: 'OPEN',
          crisisApprovedOnHead: true,
          headSha: crisisSha.slice(0, 12),
          approver: 'sethdford',
        },
      ]),
      'utf8'
    );
    expect(
      runMergeTrainCli(
        [
          '--manifest',
          manifestPath,
          '--remote',
          '',
          '--pr-state',
          validStatePath,
          '--check-merge',
          'CRISIS-1',
        ],
        { cwd: repoDir }
      ).exitCode
    ).toBe(0);

    // Explicit --crisis-approved flag also passes
    expect(
      runMergeTrainCli(
        [
          '--manifest',
          manifestPath,
          '--remote',
          '',
          '--crisis-approved',
          'CRISIS-1',
          '--check-merge',
          'CRISIS-1',
        ],
        { cwd: repoDir }
      ).exitCode
    ).toBe(0);
  });

  it('splits conflicting siblings into parallel batch vs deferredConflict and enforces CLI exit codes', () => {
    const repoDir = createTrainRepo();
    dirsToClean.push(repoDir);

    const manifest = makeManifest([
      makePr({ id: 'A1', wave: 'w1', branch: 'feat/alpha-1' }),
      makePr({ id: 'A2', wave: 'w1', branch: 'feat/alpha-2' }),
      makePr({ id: 'B1', wave: 'w1', branch: 'feat/ttl-consumer' }),
      makePr({ id: 'MISSING', wave: 'w1', branch: 'feat/not-pushed-yet' }),
    ]);
    const manifestPath = join(repoDir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    const jsonRes = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--next-batch', '--json'],
      { cwd: repoDir }
    );
    expect(jsonRes.exitCode).toBe(0);
    const parsed = JSON.parse(jsonRes.stdout) as MergeTrainReport;
    expect(parsed.readyToMerge.map((p) => p.prId)).toEqual(['A1', 'B1']);
    expect(parsed.deferredConflict.map((d) => d.pr.prId)).toEqual(['A2']);
    expect(parsed.deferredConflict[0]?.conflictsWith[0]?.prId).toBe('A1');
    expect(parsed.planned.map((p) => p.prId)).toEqual(['MISSING']);

    // Simultaneous --check-merge on conflicting pair A1,A2 -> REFUSED (EXIT=1)
    const batchConflict = runMergeTrainCli(
      ['--manifest', manifestPath, '--remote', '', '--check-merge', 'A1,A2'],
      { cwd: repoDir }
    );
    expect(batchConflict.exitCode).toBe(1);
    expect(batchConflict.stdout).toContain('intra-batch-conflict');

    // Missing branch -> REFUSED (EXIT=1)
    expect(
      runMergeTrainCli(['--manifest', manifestPath, '--remote', '', '--check-merge', 'MISSING'], {
        cwd: repoDir,
      }).exitCode
    ).toBe(1);

    // Unknown wave / bad argument -> EXIT=2
    expect(
      runMergeTrainCli(['--manifest', manifestPath, '--remote', '', '--wave', 'nope'], {
        cwd: repoDir,
      }).exitCode
    ).toBe(2);
    expect(runMergeTrainCli(['--bogus-flag'], { cwd: repoDir }).exitCode).toBe(2);
  });
});
