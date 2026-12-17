import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runMergeTrainCli } from '../merge-train-order.ts';
import type { PrNode, ReleaseTrainManifest } from '../release-train-schema.ts';
import {
  parseRolloutIndexMarkdown,
  runStackRetargetCli,
  type StackRetargetReport,
} from '../stack-retarget-check.ts';
import { evaluateMergeTrain } from '../train-evaluator.ts';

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

function makeManifest(prs: PrNode[]): ReleaseTrainManifest {
  return {
    version: 1,
    repo: 'ferni-ai/voiceai',
    defaultBase: 'main',
    hotFiles: ['package.json'],
    waves: [{ id: 'w1', order: 1, plan: 'p', name: 'Wave 1', dependsOnWaves: [] }],
    prs,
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

function initBaseRepo(): string {
  const baseTmp = process.env.TMPDIR || tmpdir();
  mkdirSync(baseTmp, { recursive: true });
  const repoDir = mkdtempSync(join(baseTmp, 'sre-stack-gate-'));
  git(repoDir, ['init', '-b', 'main']);
  writeRepoFile(repoDir, 'src/base.ts', 'export const base = 1;\n');
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', 'init']);
  return repoDir;
}

describe('stack-retarget-check: squash-merge, orphan bases, parent movement & rollout parity', () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects squash-merged parent & blocks stale child until retargeted and rebased (Mutation M3)', () => {
    const repoDir = initBaseRepo();
    dirsToClean.push(repoDir);

    // Create parent with 2 commits, then child stacked on parent
    git(repoDir, ['checkout', '-b', 'cursor/parent-pr', 'main']);
    writeRepoFile(repoDir, 'src/parent.ts', 'export const p = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'parent commit 1']);
    writeRepoFile(repoDir, 'src/parent.ts', 'export const p = 2;\n');
    git(repoDir, ['commit', '-am', 'parent commit 2']);

    git(repoDir, ['checkout', '-b', 'cursor/child-pr', 'cursor/parent-pr']);
    writeRepoFile(repoDir, 'src/child.ts', 'export const c = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'child commit']);

    // Squash-merge parent onto main AND land another unrelated commit on main
    git(repoDir, ['checkout', 'main']);
    git(repoDir, ['merge', '--squash', 'cursor/parent-pr']);
    git(repoDir, ['commit', '-m', 'feat: parent (#101)']);
    writeRepoFile(repoDir, 'src/other.ts', 'export const other = true;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'unrelated main commit']);

    const manifest = makeManifest([
      makePr({ id: 'PARENT', branch: 'cursor/parent-pr' }),
      makePr({
        id: 'CHILD',
        branch: 'cursor/child-pr',
        baseBranch: 'cursor/parent-pr',
        dependsOn: ['PARENT'],
      }),
    ]);
    const manifestPath = join(repoDir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    const report = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });
    expect(report.merged.find((p) => p.prId === 'PARENT')?.mergedBy).toBe('squash');
    expect(report.stackIssues).toHaveLength(1);
    expect(report.stackIssues[0]?.code).toBe('stale-parent-squash-merged');
    expect(report.blocked.find((p) => p.prId === 'CHILD')).toBeDefined();

    // --check-stacks and --check-merge both exit 1
    expect(
      runMergeTrainCli(['--manifest', manifestPath, '--remote', '', '--check-stacks'], {
        cwd: repoDir,
      }).exitCode
    ).toBe(1);
    expect(
      runMergeTrainCli(['--manifest', manifestPath, '--remote', '', '--check-merge', 'CHILD'], {
        cwd: repoDir,
      }).exitCode
    ).toBe(1);

    // Even if GitHub retargets base to main WITHOUT rebasing, stale un-squashed parent commits are still caught
    const retargetedOnlyPath = join(repoDir, 'retargeted.json');
    writeFileSync(
      retargetedOnlyPath,
      JSON.stringify([{ branch: 'cursor/child-pr', state: 'OPEN', baseRefName: 'main' }]),
      'utf8'
    );
    const stillStale = runStackRetargetCli(
      ['--manifest', manifestPath, '--remote', '', '--pr-state', retargetedOnlyPath, '--json'],
      { cwd: repoDir }
    );
    expect(stillStale.exitCode).toBe(1);
    expect((JSON.parse(stillStale.stdout) as StackRetargetReport).stackIssues[0]?.code).toBe(
      'stale-parent-squash-merged'
    );

    // Rebase child onto main dropping parent commits -> passes cleanly!
    git(repoDir, ['rebase', '--onto', 'main', 'cursor/parent-pr', 'cursor/child-pr']);
    git(repoDir, ['checkout', 'main']);
    const afterRebase = runStackRetargetCli(
      ['--manifest', manifestPath, '--remote', '', '--pr-state', retargetedOnlyPath, '--json'],
      { cwd: repoDir }
    );
    expect(afterRebase.exitCode).toBe(0);
    expect(
      runMergeTrainCli(
        [
          '--manifest',
          manifestPath,
          '--remote',
          '',
          '--pr-state',
          retargetedOnlyPath,
          '--check-merge',
          'CHILD',
        ],
        { cwd: repoDir }
      ).exitCode
    ).toBe(0);
  });

  it('detects stale merge-commit parent, orphan target base, parent-moved stack & base mismatch', () => {
    const repoDir = initBaseRepo();
    dirsToClean.push(repoDir);

    // 1. Merge-commit parent + stale child
    git(repoDir, ['checkout', '-b', 'cursor/merged-parent', 'main']);
    writeRepoFile(repoDir, 'src/mp.ts', 'export const mp = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'mp']);
    git(repoDir, ['checkout', '-b', 'cursor/stale-child', 'cursor/merged-parent']);
    writeRepoFile(repoDir, 'src/sc.ts', 'export const sc = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'sc']);
    git(repoDir, ['checkout', 'main']);
    git(repoDir, ['merge', '--no-ff', 'cursor/merged-parent', '-m', 'merge mp']);

    // 2. Orphan target base: parent branch deleted before child retargeted
    git(repoDir, ['checkout', '-b', 'cursor/deleted-parent', 'main']);
    writeRepoFile(repoDir, 'src/dp.ts', 'export const dp = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'dp']);
    git(repoDir, ['checkout', '-b', 'cursor/orphan-child', 'cursor/deleted-parent']);
    writeRepoFile(repoDir, 'src/oc.ts', 'export const oc = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'oc']);
    git(repoDir, ['checkout', 'main']);
    git(repoDir, ['branch', '-D', 'cursor/deleted-parent']);

    // 3. Parent moved ahead of child
    git(repoDir, ['checkout', '-b', 'cursor/moving-parent', 'main']);
    writeRepoFile(repoDir, 'src/mv.ts', 'export const mv = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'mv 1']);
    git(repoDir, ['checkout', '-b', 'cursor/behind-child', 'cursor/moving-parent']);
    writeRepoFile(repoDir, 'src/bc.ts', 'export const bc = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'bc']);
    git(repoDir, ['checkout', 'cursor/moving-parent']);
    writeRepoFile(repoDir, 'src/mv.ts', 'export const mv = 2;\n');
    git(repoDir, ['commit', '-am', 'mv 2']);
    git(repoDir, ['checkout', 'main']);

    const manifest = makeManifest([
      makePr({ id: 'MP', branch: 'cursor/merged-parent' }),
      makePr({
        id: 'SC',
        branch: 'cursor/stale-child',
        baseBranch: 'cursor/merged-parent',
        dependsOn: ['MP'],
      }),
      makePr({ id: 'DP', branch: 'cursor/deleted-parent' }),
      makePr({
        id: 'OC',
        branch: 'cursor/orphan-child',
        baseBranch: 'cursor/deleted-parent',
        dependsOn: ['DP'],
      }),
      makePr({ id: 'MV', branch: 'cursor/moving-parent' }),
      makePr({
        id: 'BC',
        branch: 'cursor/behind-child',
        baseBranch: 'cursor/moving-parent',
        dependsOn: ['MV'],
      }),
    ]);

    const report = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });
    const byPr = new Map(report.stackIssues.map((i) => [i.prId, i.code]));
    expect(byPr.get('SC')).toBe('stale-parent-merged');
    expect(byPr.get('OC')).toBe('orphan-target-base');
    expect(byPr.get('BC')).toBe('stale-stack-parent-moved');

    // Also test base-mismatch when PR targets main prematurely before unmerged parent
    const mismatchReport = evaluateMergeTrain(manifest, {
      cwd: repoDir,
      remote: '',
      prStates: [{ branch: 'cursor/behind-child', state: 'OPEN', baseRefName: 'main' }],
    });
    expect(mismatchReport.stackIssues.find((i) => i.prId === 'BC')?.code).toBe('base-mismatch');
  });

  it('verifies rollout-index HEAD SHA parity across both markdown table formats', () => {
    const repoDir = initBaseRepo();
    dirsToClean.push(repoDir);

    git(repoDir, ['checkout', '-b', 'cursor/pr-one', 'main']);
    writeRepoFile(repoDir, 'src/one.ts', 'export const one = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'one']);
    const shaOne = git(repoDir, ['rev-parse', 'HEAD']).trim();

    git(repoDir, ['checkout', '-b', 'cursor/pr-two', 'main']);
    writeRepoFile(repoDir, 'src/two.ts', 'export const two = 2;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'two']);
    const shaTwo = git(repoDir, ['rev-parse', 'HEAD']).trim();
    git(repoDir, ['checkout', 'main']);

    const manifest = makeManifest([
      makePr({ id: 'P1', branch: 'cursor/pr-one' }),
      makePr({ id: 'P2', branch: 'cursor/pr-two' }),
    ]);
    const manifestPath = join(repoDir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    const goodIndex = [
      '| PR | Branch & Link | Verified HEAD SHA |',
      '|---|---|---|',
      `| **P1** | [cursor/pr-one](https://github.com/ferni-ai/voiceai/compare/main...cursor/pr-one) | \`${shaOne.slice(0, 12)}\` |`,
      `| **P2** | \`cursor/pr-two\` | \`${shaTwo.slice(0, 10)}\` |`,
    ].join('\n');
    const goodPath = join(repoDir, 'rollout-good.md');
    writeFileSync(goodPath, goodIndex, 'utf8');

    expect(parseRolloutIndexMarkdown(goodIndex, goodPath)).toHaveLength(2);
    const passRes = runStackRetargetCli(
      ['--manifest', manifestPath, '--remote', '', '--rollout-index', goodPath, '--json'],
      { cwd: repoDir }
    );
    expect(passRes.exitCode).toBe(0);

    const driftedIndex = [
      '| PR | Branch | Exact HEAD |',
      '|---|---|---|',
      '| **P1** | `cursor/pr-one` | `000000000000` |',
      '| **P3** | `cursor/does-not-exist` | `abcdef123456` |',
    ].join('\n');
    const badPath = join(repoDir, 'rollout-bad.md');
    writeFileSync(badPath, driftedIndex, 'utf8');

    const failRes = runStackRetargetCli(
      ['--manifest', manifestPath, '--remote', '', '--rollout-index', badPath, '--json'],
      { cwd: repoDir }
    );
    expect(failRes.exitCode).toBe(1);
    const parsedFail = JSON.parse(failRes.stdout) as StackRetargetReport;
    expect(parsedFail.rolloutParity.map((p) => p.status)).toEqual(['mismatch', 'missing-branch']);
  });
});
