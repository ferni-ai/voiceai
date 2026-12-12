import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { ReleaseTrainManifest } from '../release-train-schema.ts';
import { runFlagsDumpGate } from '../wave-flag-gate.ts';
import { runWaveIntegrationCheck } from '../wave-integration-check.ts';

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Gate Test',
      GIT_AUTHOR_EMAIL: 'gate-test@ferni.local',
      GIT_COMMITTER_NAME: 'Gate Test',
      GIT_COMMITTER_EMAIL: 'gate-test@ferni.local',
    },
  });
}

function writeFile(root: string, relPath: string, content: string): void {
  const fullPath = join(root, relPath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf8');
}

function makeTempDir(prefix: string): string {
  const baseTmp = process.env.TMPDIR || tmpdir();
  mkdirSync(baseTmp, { recursive: true });
  return mkdtempSync(join(baseTmp, prefix));
}

function writeTestPolicy(dir: string): string {
  writeFile(
    dir,
    'crisis-symbols/src/protected-zone/rule.ts.generated.json',
    JSON.stringify({ exported: [], screened: [], previouslyScreened: [] })
  );
  const policy = {
    version: 1,
    lanes: {
      crisis: {
        paths: ['src/protected-zone/**'],
        changedLinePatterns: [],
        joinedLinePatterns: [],
        importFallbackPattern: '(?!)',
        symbolsDir: 'crisis-symbols',
        alwaysScreen: [],
        unscreened: [],
      },
      privacy: { paths: ['src/**'], pathPattern: 'secret-ledger' },
      evaluator: { paths: ['evals/baselines/*.json'] },
    },
    loopAllowed: { paths: [], screenContent: [] },
    approvers: { crisis: ['sethdford'] },
    evaluatorAuthors: [],
    loopAuthors: [],
    loopBranchPrefix: 'loop/',
  };
  writeFile(dir, 'autonomy-policy.json', JSON.stringify(policy));
  return join(dir, 'autonomy-policy.json');
}

function createFlagsDumpFixture(dumpScriptBody: string): string {
  const dir = makeTempDir('sre-flags-dump-');
  writeFile(
    dir,
    'package.json',
    JSON.stringify({ name: 'flags-fixture', scripts: { 'flags:dump': 'node dump.mjs' } })
  );
  writeFile(dir, 'dump.mjs', dumpScriptBody);
  return dir;
}

describe('wave-integration-gates: autonomy-lanes verdict & flags:dump determinism', () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces autonomy-lanes verdict against wave manifest and bisects offending branch', () => {
    const repoDir = makeTempDir('sre-autonomy-repo-');
    const tmpRoot = makeTempDir('sre-autonomy-tmp-');
    dirsToClean.push(repoDir, tmpRoot);

    git(repoDir, ['init', '-b', 'main']);
    writeFile(repoDir, 'src/base.ts', 'export const base = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'base']);

    git(repoDir, ['checkout', '-b', 'feat/clean-pr', 'main']);
    writeFile(repoDir, 'src/clean.ts', 'export const clean = true;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'clean change']);

    git(repoDir, ['checkout', '-b', 'feat/protected-touch', 'main']);
    writeFile(repoDir, 'src/protected-zone/rule.ts', 'export const rule = 1;\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'touch protected zone']);
    git(repoDir, ['checkout', 'main']);

    const policyPath = writeTestPolicy(tmpRoot);
    const makeManifest = (prs: ReleaseTrainManifest['prs']): string => {
      const path = join(tmpRoot, `manifest-${prs.length}.json`);
      const manifest: ReleaseTrainManifest = {
        version: 1,
        repo: 'ferni-ai/voiceai',
        defaultBase: 'main',
        hotFiles: ['package.json'],
        waves: [{ id: 'w1', order: 1, plan: 'p', name: 'Wave 1', dependsOnWaves: [] }],
        prs,
      };
      writeFileSync(path, JSON.stringify(manifest), 'utf8');
      return path;
    };

    const cleanPr = {
      id: 'PR-CLEAN',
      plan: 'p',
      wave: 'w1',
      branch: 'feat/clean-pr',
      baseBranch: 'main',
      dependsOn: [],
      autonomyLane: 'none' as const,
      crisisApprovalRequired: false,
      flagsIntroduced: [],
      requiresFirestoreIndexDeployFirst: false,
    };
    const badPr = {
      ...cleanPr,
      id: 'PR-PROTECTED',
      branch: 'feat/protected-touch',
    };

    const cleanReport = runWaveIntegrationCheck({
      cwd: repoDir,
      remote: '',
      wave: 'w1',
      manifestPath: makeManifest([cleanPr]),
      policyPath,
      skipGates: ['typecheck', 'quality-arch', 'flags-dump', 'firestore-indexes-drift'],
      tmpRoot,
    });
    expect(cleanReport.ok).toBe(true);
    expect(cleanReport.gates.find((g) => g.gate === 'autonomy-lanes')?.status).toBe('passed');
    expect(cleanReport.autonomyRollup?.verdictOk).toBe(true);
    expect(cleanReport.autonomyRollup?.lanes).toEqual([]);

    const badReport = runWaveIntegrationCheck({
      cwd: repoDir,
      remote: '',
      wave: 'w1',
      manifestPath: makeManifest([cleanPr, badPr]),
      policyPath,
      skipGates: ['typecheck', 'quality-arch', 'flags-dump', 'firestore-indexes-drift'],
      tmpRoot,
    });
    expect(badReport.ok).toBe(false);
    expect(badReport.gates.find((g) => g.gate === 'autonomy-lanes')?.status).toBe('failed');
    expect(badReport.autonomyRollup?.verdictOk).toBe(false);
    expect(badReport.autonomyRollup?.unexpectedLanes).toContain('crisis');
    expect(badReport.bisection).toEqual([
      expect.objectContaining({
        gate: 'autonomy-lanes',
        kind: 'single-branch',
        offendingBranches: ['feat/protected-touch'],
      }),
    ]);
  });

  it('fails flags:dump when keysSorted is false, fails when non-deterministic, and passes when valid', () => {
    const unsortedDir = createFlagsDumpFixture(
      'console.log(JSON.stringify({ count: 2, keysSorted: false, entriesSha256: "a", keyOrderSha256: "b", effectiveSettingsHash: "c" }));\n'
    );
    const flakyDir = createFlagsDumpFixture(
      [
        'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
        'const n = existsSync("counter.txt") ? Number(readFileSync("counter.txt", "utf8")) + 1 : 1;',
        'writeFileSync("counter.txt", String(n));',
        'console.log(JSON.stringify({ count: 2, keysSorted: true, entriesSha256: `sha-${n}`, keyOrderSha256: "b", effectiveSettingsHash: "c" }));',
        '',
      ].join('\n')
    );
    const validDir = createFlagsDumpFixture(
      'console.log(JSON.stringify({ count: 3, keysSorted: true, entriesSha256: "same", keyOrderSha256: "ord", effectiveSettingsHash: "eff" }));\n'
    );
    dirsToClean.push(unsortedDir, flakyDir, validDir);

    const makeCtx = (worktreeDir: string) => ({
      gate: 'flags-dump' as const,
      worktreeDir,
      sourceRepoDir: worktreeDir,
      baseRef: 'main',
      baseSha: '0000000',
      mergedBranches: [],
    });
    const scripts = { 'flags:dump': 'node dump.mjs' };

    const unsorted = runFlagsDumpGate(makeCtx(unsortedDir), scripts);
    expect(unsorted.status).toBe('failed');
    expect(unsorted.summary).toMatch(/not sorted/i);

    const flaky = runFlagsDumpGate(makeCtx(flakyDir), scripts);
    expect(flaky.status).toBe('failed');
    expect(flaky.summary).toMatch(/non-deterministic/i);

    const valid = runFlagsDumpGate(makeCtx(validDir), scripts);
    expect(valid.status).toBe('passed');
    expect(valid.summary).toContain('3 flags');
  });
});
