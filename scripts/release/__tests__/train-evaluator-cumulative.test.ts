import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const { mergeTreeErrorTrigger } = vi.hoisted(() => ({
  mergeTreeErrorTrigger: { failOnMergeBase: false },
}));

vi.mock('../git-merge-tree.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../git-merge-tree.ts')>();
  return {
    ...actual,
    runGitMergeTree: (refA: string, refB: string, cwd: string, mergeBase?: string) => {
      if (mergeTreeErrorTrigger.failOnMergeBase && mergeBase) {
        return {
          status: 'error' as const,
          refA,
          refB,
          conflictingFiles: [],
          error: 'simulated git merge-tree failure',
        };
      }
      return actual.runGitMergeTree(refA, refB, cwd, mergeBase);
    },
  };
});

import { runGitMergeTree } from '../git-merge-tree.ts';
import type { PrNode, ReleaseTrainManifest } from '../release-train-schema.ts';
import { evaluateMergeTrain } from '../train-evaluator.ts';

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

function makeTempRepo(): string {
  const baseTmp = process.env.TMPDIR || tmpdir();
  mkdirSync(baseTmp, { recursive: true });
  const repoDir = mkdtempSync(join(baseTmp, 'sre-train-cum-'));
  git(repoDir, ['init', '-b', 'main']);
  return repoDir;
}

function makePr(id: string, branch: string): PrNode {
  return {
    id,
    plan: 'test-plan',
    wave: 'w1',
    branch,
    baseBranch: 'main',
    dependsOn: [],
    autonomyLane: 'none',
    crisisApprovalRequired: false,
    flagsIntroduced: [],
    requiresFirestoreIndexDeployFirst: false,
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

describe('train-evaluator cumulative batch conflict check', () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    mergeTreeErrorTrigger.failOnMergeBase = false;
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('defers the 3rd branch when a conflict only appears when 3 pairwise-clean branches combine', () => {
    const repoDir = makeTempRepo();
    dirsToClean.push(repoDir);

    const baseLines = Array.from(
      { length: 12 },
      (_, idx) => `original-line-${String(idx + 1).padStart(2, '0')}-with-some-content`
    );
    writeRepoFile(repoDir, 'a.txt', `${baseLines.join('\n')}\n`);
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'base']);

    // P1 renames a.txt -> b.txt and rewrites lines 1..4 (67% unchanged)
    git(repoDir, ['checkout', '-b', 'feat/p1', 'main']);
    git(repoDir, ['mv', 'a.txt', 'b.txt']);
    const p1Lines = [
      ...Array.from({ length: 4 }, (_, i) => `p1-rewritten-0${i + 1}-completely-different`),
      ...baseLines.slice(4),
    ];
    writeRepoFile(repoDir, 'b.txt', `${p1Lines.join('\n')}\n`);
    git(repoDir, ['commit', '-am', 'p1 rename and top edit']);

    // P2 rewrites lines 9..12 of a.txt (67% unchanged)
    git(repoDir, ['checkout', '-b', 'feat/p2', 'main']);
    const p2Lines = [
      ...baseLines.slice(0, 8),
      ...Array.from({ length: 4 }, (_, i) => `p2-rewritten-${i + 9}-completely-different`),
    ];
    writeRepoFile(repoDir, 'a.txt', `${p2Lines.join('\n')}\n`);
    git(repoDir, ['commit', '-am', 'p2 bottom edit']);

    // P3 edits line 6 of a.txt (disjoint from both P1 and P2 pairwise)
    git(repoDir, ['checkout', '-b', 'feat/p3', 'main']);
    const p3Lines = [...baseLines.slice(0, 5), 'p3-middle-edit', ...baseLines.slice(6)];
    writeRepoFile(repoDir, 'a.txt', `${p3Lines.join('\n')}\n`);
    git(repoDir, ['commit', '-am', 'p3 middle edit']);
    git(repoDir, ['checkout', 'main']);

    // Confirm all three pairs are pairwise clean (pairwise check alone would miss this)
    expect(runGitMergeTree('feat/p1', 'feat/p2', repoDir).status).toBe('clean');
    expect(runGitMergeTree('feat/p1', 'feat/p3', repoDir).status).toBe('clean');
    expect(runGitMergeTree('feat/p2', 'feat/p3', repoDir).status).toBe('clean');

    const manifest = makeManifest([
      makePr('P1', 'feat/p1'),
      makePr('P2', 'feat/p2'),
      makePr('P3', 'feat/p3'),
    ]);
    const report = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });

    expect(report.readyToMerge.map((p) => p.prId)).toEqual(['P1', 'P2']);
    expect(report.deferredConflict).toHaveLength(1);
    expect(report.deferredConflict[0]?.pr.prId).toBe('P3');
    expect(report.deferredConflict[0]?.conflictsWith).toEqual([
      { prId: 'cumulative-batch', conflictingFiles: ['a.txt'] },
    ]);
    expect(report.summary.gitErrors).toBe(0);
  });

  it('does not falsely defer branches cut from an older main and admits 3 non-overlapping candidates', () => {
    const repoDir = makeTempRepo();
    dirsToClean.push(repoDir);

    writeRepoFile(repoDir, 'src/base.ts', 'export const base = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'm0']);
    const olderMainSha = git(repoDir, ['rev-parse', 'HEAD']).trim();

    // Advance main with a newer commit on a separate file
    writeRepoFile(repoDir, 'src/main-newer.ts', 'export const newer = true;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'm1 newer main']);

    // P1 and P2 are cut from the older main (M0), touching distinct files
    git(repoDir, ['checkout', '-b', 'feat/old-1', olderMainSha]);
    writeRepoFile(repoDir, 'src/one.ts', 'export const one = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'old-1']);

    git(repoDir, ['checkout', '-b', 'feat/old-2', olderMainSha]);
    writeRepoFile(repoDir, 'src/two.ts', 'export const two = 2;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'old-2']);

    // P3 is cut from current main (M1), touching a third distinct file
    git(repoDir, ['checkout', '-b', 'feat/new-3', 'main']);
    writeRepoFile(repoDir, 'src/three.ts', 'export const three = 3;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'new-3']);
    git(repoDir, ['checkout', 'main']);

    const manifest = makeManifest([
      makePr('P1', 'feat/old-1'),
      makePr('P2', 'feat/old-2'),
      makePr('P3', 'feat/new-3'),
    ]);
    const report = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });

    expect(report.readyToMerge.map((p) => p.prId)).toEqual(['P1', 'P2', 'P3']);
    expect(report.deferredConflict).toEqual([]);
    expect(report.summary.gitErrors).toBe(0);
  });

  it('fails closed and defers when cumulative git merge-tree returns an error', () => {
    const repoDir = makeTempRepo();
    dirsToClean.push(repoDir);

    writeRepoFile(repoDir, 'src/base.ts', 'export const base = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'base']);

    git(repoDir, ['checkout', '-b', 'feat/clean-1', 'main']);
    writeRepoFile(repoDir, 'src/one.ts', 'export const one = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'clean-1']);
    git(repoDir, ['checkout', 'main']);

    mergeTreeErrorTrigger.failOnMergeBase = true;

    const manifest = makeManifest([makePr('P1', 'feat/clean-1')]);
    const report = evaluateMergeTrain(manifest, { cwd: repoDir, remote: '' });

    expect(report.readyToMerge).toEqual([]);
    expect(report.deferredConflict).toHaveLength(1);
    expect(report.deferredConflict[0]?.pr.prId).toBe('P1');
    expect(report.deferredConflict[0]?.conflictsWith).toEqual([
      { prId: 'cumulative-batch', conflictingFiles: ['<git-merge-tree-error>'] },
    ]);
    expect(report.summary.gitErrors).toBeGreaterThanOrEqual(1);
  });
});
