import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { ReleaseTrainManifest } from '../release-train-schema.ts';
import {
  linkHostNodeModules,
  syncGeneratedListsInWorktree,
  unlinkHostNodeModules,
} from '../wave-ephemeral-worktree.ts';
import { runFlagsDumpGate } from '../wave-flag-gate.ts';
import { runWaveIntegrationCheck } from '../wave-integration-check.ts';
import { runDefaultGate } from '../wave-integration-gates.ts';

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

  it('links root and workspace node_modules symlinks and unlinks them cleanly', () => {
    const srcRepo = makeTempDir('sre-nm-src-');
    const wtDir = makeTempDir('sre-nm-wt-');
    dirsToClean.push(srcRepo, wtDir);

    mkdirSync(join(srcRepo, 'node_modules'), { recursive: true });
    mkdirSync(join(srcRepo, 'apps', 'web', 'node_modules'), { recursive: true });
    mkdirSync(join(srcRepo, 'packages', 'shared', 'node_modules'), { recursive: true });
    mkdirSync(join(wtDir, 'apps', 'web'), { recursive: true });
    mkdirSync(join(wtDir, 'packages', 'shared'), { recursive: true });

    const handle = { tempParent: wtDir, worktreeDir: wtDir, linkedPaths: [] as string[] };
    linkHostNodeModules(srcRepo, handle);

    expect(lstatSync(join(wtDir, 'node_modules')).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(wtDir, 'apps', 'web', 'node_modules')).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(wtDir, 'packages', 'shared', 'node_modules')).isSymbolicLink()).toBe(
      true
    );

    unlinkHostNodeModules(handle);
    expect(existsSync(join(wtDir, 'node_modules'))).toBe(false);
    expect(existsSync(join(wtDir, 'apps', 'web', 'node_modules'))).toBe(false);
    expect(existsSync(join(wtDir, 'packages', 'shared', 'node_modules'))).toBe(false);
    // Host directories untouched
    expect(existsSync(join(srcRepo, 'apps', 'web', 'node_modules'))).toBe(true);
  });

  it('syncGeneratedListsInWorktree runs generator and reports non-zero exit status', () => {
    const wtDir = makeTempDir('sre-gen-wt-');
    dirsToClean.push(wtDir);

    writeFile(wtDir, 'src/config/generated-lists.ts', '// placeholder\n');
    const fakeTsxOk = join(wtDir, 'node_modules', '.bin', 'tsx');
    writeFile(
      wtDir,
      'node_modules/.bin/tsx',
      '#!/bin/sh\necho "ran" > "$PWD/generated.marker"\nexit 0\n'
    );
    chmodSync(fakeTsxOk, 0o755);

    const okRes = syncGeneratedListsInWorktree(wtDir, wtDir, 5000);
    expect(okRes).toEqual({ ok: true, status: 0 });
    expect(readFileSync(join(wtDir, 'generated.marker'), 'utf8').trim()).toBe('ran');

    writeFile(wtDir, 'node_modules/.bin/tsx', '#!/bin/sh\necho "boom" >&2\nexit 2\n');
    chmodSync(fakeTsxOk, 0o755);
    const failRes = syncGeneratedListsInWorktree(wtDir, wtDir, 5000);
    expect(failRes.ok).toBe(false);
    expect(failRes.status).toBe(2);
    expect(failRes.detail).toContain('boom');
  });

  it('runs vitest --changed when vitest.config.unit.ts exists and also runs excluded extra tests', () => {
    const repoDir = makeTempDir('sre-unit-gate-');
    dirsToClean.push(repoDir);

    git(repoDir, ['init', '-b', 'main']);
    writeFile(repoDir, 'vitest.config.unit.ts', 'export default {};\n');
    writeFile(repoDir, 'apps/cli/foo.ts', 'export const x = 1;\n');
    writeFile(repoDir, 'apps/cli/foo.test.ts', '// test\n');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'base']);
    const baseSha = git(repoDir, ['rev-parse', 'HEAD']).trim();

    // Edit apps/cli/foo.ts (whose sibling apps/cli/foo.test.ts is excluded from vitest.config.unit.ts)
    writeFile(repoDir, 'apps/cli/foo.ts', 'export const x = 2;\n');
    git(repoDir, ['commit', '-am', 'update cli foo']);

    const logFile = join(repoDir, 'vitest-invocations.log');
    const fakeVitest = join(repoDir, 'node_modules', '.bin', 'vitest');
    writeFile(
      repoDir,
      'node_modules/.bin/vitest',
      `#!/bin/sh\necho "$@" >> "${logFile}"\nexit 0\n`
    );
    chmodSync(fakeVitest, 0o755);

    const gateRes = runDefaultGate({
      gate: 'unit-tests',
      worktreeDir: repoDir,
      sourceRepoDir: repoDir,
      baseRef: 'main',
      baseSha,
      mergedBranches: [],
    });

    expect(gateRes.status).toBe('passed');
    const lines = readFileSync(logFile, 'utf8').trim().split('\n');
    expect(lines[0]).toContain('--config vitest.config.unit.ts --changed');
    expect(lines[0]).toContain(baseSha);
    expect(lines[1]).toBe('run apps/cli/foo.test.ts');
  });
});
