import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { ReleaseTrainManifest } from '../release-train-schema.ts';
import {
  runWaveIntegrationCheck,
  runWaveIntegrationCli,
  type WaveIntegrationReport,
} from '../wave-integration-check.ts';

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Wave Test',
      GIT_AUTHOR_EMAIL: 'wave-test@ferni.local',
      GIT_COMMITTER_NAME: 'Wave Test',
      GIT_COMMITTER_EMAIL: 'wave-test@ferni.local',
    },
  });
}

function writeRepoFile(repoDir: string, relPath: string, content: string): void {
  const fullPath = join(repoDir, relPath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, 'utf8');
}

function makeTempDir(prefix: string): string {
  const baseTmp = process.env.TMPDIR || tmpdir();
  mkdirSync(baseTmp, { recursive: true });
  return mkdtempSync(join(baseTmp, prefix));
}

function commitBranch(
  repoDir: string,
  branch: string,
  files: Readonly<Record<string, string>>,
  message: string
): void {
  git(repoDir, ['checkout', '-b', branch, 'main']);
  for (const [relPath, content] of Object.entries(files)) {
    writeRepoFile(repoDir, relPath, content);
  }
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', message]);
  git(repoDir, ['checkout', 'main']);
}

function createBaseTsRepo(): string {
  const repoDir = makeTempDir('sre-wave-check-repo-');
  git(repoDir, ['init', '-b', 'main']);
  writeRepoFile(
    repoDir,
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        noEmit: true,
      },
      include: ['src/**/*.ts'],
    })
  );
  writeRepoFile(
    repoDir,
    'src/math.ts',
    'export function greet(name: string): string {\n  return `hello ${name}`;\n}\n'
  );
  writeRepoFile(
    repoDir,
    'src/config/flag-manifest-entries.ts',
    'export const BASE_FLAGS = {\n  EXISTING_FLAG: { default: "off", owner: "platform", kind: "experiment" },\n} as const;\n'
  );
  writeRepoFile(
    repoDir,
    'src/config/flags/ALPHA_FLAG.ts',
    'export const ALPHA_FLAG = { default: "off", owner: "platform", kind: "experiment" } as const;\n'
  );
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', 'base commit']);
  return repoDir;
}

function worktreeCount(repoDir: string): number {
  return git(repoDir, ['worktree', 'list', '--porcelain'])
    .split('\n')
    .filter((line) => line.startsWith('worktree ')).length;
}

describe('wave-integration-check: ephemeral octo-merge, semantic gates, bisection & cleanup', () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('passes clean octo-merge of 3+ non-conflicting branches and cleans up temp worktrees', () => {
    const repoDir = createBaseTsRepo();
    const tmpRoot = makeTempDir('sre-wave-tmp-');
    dirsToClean.push(repoDir, tmpRoot);

    commitBranch(repoDir, 'feat/branch-a', { 'src/a.ts': 'export const featureA = 1;\n' }, 'a');
    commitBranch(repoDir, 'feat/branch-b', { 'src/b.ts': 'export const featureB = 2;\n' }, 'b');
    commitBranch(
      repoDir,
      'feat/branch-c',
      {
        'src/config/flags/BETA_FLAG.ts':
          'export const BETA_FLAG = { default: "off", owner: "platform", kind: "experiment" } as const;\n',
      },
      'c'
    );

    const headBefore = git(repoDir, ['rev-parse', 'HEAD']).trim();
    const report = runWaveIntegrationCheck({
      cwd: repoDir,
      remote: '',
      baseRef: 'main',
      branches: ['feat/branch-a', 'feat/branch-b', 'feat/branch-c'],
      tmpRoot,
    });

    expect(report.ok).toBe(true);
    expect(report.mergeResult.ok).toBe(true);
    expect(report.mergeResult.steps).toHaveLength(3);
    expect(report.gates.find((g) => g.gate === 'typecheck')?.status).toBe('passed');
    expect(report.gates.find((g) => g.gate === 'flags-dump')?.status).toBe('passed');
    expect(report.bisection).toHaveLength(0);
    expect(report.cleanedUp).toBe(true);
    expect(existsSync(report.ephemeralWorktreePath)).toBe(false);
    expect(worktreeCount(repoDir)).toBe(1);
    expect(git(repoDir, ['rev-parse', 'HEAD']).trim()).toBe(headBefore);
    expect(git(repoDir, ['status', '--porcelain']).trim()).toBe('');
  });

  it('catches duplicate flag key across two individually valid branches and bisects exact pair', () => {
    const repoDir = createBaseTsRepo();
    const tmpRoot = makeTempDir('sre-wave-tmp-');
    dirsToClean.push(repoDir, tmpRoot);

    commitBranch(repoDir, 'feat/innocent', { 'src/innocent.ts': 'export const ok = true;\n' }, 'c');
    commitBranch(
      repoDir,
      'feat/dup-legacy',
      {
        'src/config/flag-manifest-entries.ts': [
          'export const BASE_FLAGS = {',
          '  EXISTING_FLAG: { default: "off", owner: "platform", kind: "experiment" },',
          '  SHARED_DUP_FLAG: { default: "off", owner: "voice", kind: "experiment" },',
          '} as const;',
          '',
        ].join('\n'),
      },
      'add SHARED_DUP_FLAG in manifest'
    );
    commitBranch(
      repoDir,
      'feat/dup-file',
      {
        'src/config/flags/SHARED_DUP_FLAG.ts':
          'export const SHARED_DUP_FLAG = { default: "off", owner: "voice", kind: "experiment" } as const;\n',
      },
      'add SHARED_DUP_FLAG file'
    );

    for (const branch of ['feat/innocent', 'feat/dup-legacy', 'feat/dup-file']) {
      const solo = runWaveIntegrationCheck({
        cwd: repoDir,
        remote: '',
        baseRef: 'main',
        branches: [branch],
        skipGates: ['quality-arch', 'firestore-indexes-drift', 'autonomy-lanes'],
        tmpRoot,
      });
      expect(solo.ok).toBe(true);
    }

    const cliRes = runWaveIntegrationCli(
      [
        '--remote=',
        '--base',
        'main',
        '--branches',
        'feat/innocent,feat/dup-legacy,feat/dup-file',
        '--skip-gates',
        'quality-arch,firestore-indexes-drift,autonomy-lanes',
        '--json',
      ],
      { cwd: repoDir, tmpRoot }
    );

    expect(cliRes.exitCode).toBe(1);
    const parsed = JSON.parse(cliRes.stdout) as WaveIntegrationReport;
    expect(parsed.ok).toBe(false);
    const flagGate = parsed.gates.find((g) => g.gate === 'flags-dump');
    expect(flagGate?.status).toBe('failed');
    expect(flagGate?.summary).toContain('SHARED_DUP_FLAG');

    const finding = parsed.bisection.find((b) => b.gate === 'flags-dump');
    expect(finding?.kind).toBe('branch-pair');
    expect(finding?.offendingBranches).toEqual(['feat/dup-legacy', 'feat/dup-file']);
    expect(worktreeCount(repoDir)).toBe(1);
  });

  it('catches cross-branch TypeScript signature break and bisects offending branch pair', () => {
    const repoDir = createBaseTsRepo();
    const tmpRoot = makeTempDir('sre-wave-tmp-');
    dirsToClean.push(repoDir, tmpRoot);

    commitBranch(
      repoDir,
      'feat/sig-change',
      {
        'src/math.ts':
          'export function greet(name: string, excited: boolean): string {\n  return excited ? `HELLO ${name}!` : `hello ${name}`;\n}\n',
      },
      'require excited parameter'
    );
    commitBranch(repoDir, 'feat/unrelated', { 'src/unrelated.ts': 'export const v = 42;\n' }, 'u');
    commitBranch(
      repoDir,
      'feat/old-caller',
      { 'src/caller.ts': 'import { greet } from "./math.js";\nexport const m = greet("Ferni");\n' },
      'add caller with old signature'
    );

    for (const branch of ['feat/sig-change', 'feat/unrelated', 'feat/old-caller']) {
      const solo = runWaveIntegrationCheck({
        cwd: repoDir,
        remote: '',
        baseRef: 'main',
        branches: [branch],
        skipGates: ['quality-arch', 'flags-dump', 'firestore-indexes-drift', 'autonomy-lanes'],
        tmpRoot,
      });
      expect(solo.ok).toBe(true);
    }

    const report = runWaveIntegrationCheck({
      cwd: repoDir,
      remote: '',
      baseRef: 'main',
      branches: ['feat/sig-change', 'feat/unrelated', 'feat/old-caller'],
      skipGates: ['quality-arch', 'flags-dump', 'firestore-indexes-drift', 'autonomy-lanes'],
      tmpRoot,
    });

    expect(report.ok).toBe(false);
    expect(report.mergeResult.ok).toBe(true);
    const tcGate = report.gates.find((g) => g.gate === 'typecheck');
    expect(tcGate?.status).toBe('failed');
    expect(tcGate?.output).toContain('TS2554');

    const finding = report.bisection.find((b) => b.gate === 'typecheck');
    expect(finding?.kind).toBe('branch-pair');
    expect(finding?.offendingBranches).toEqual(['feat/sig-change', 'feat/old-caller']);
    expect(existsSync(report.ephemeralWorktreePath)).toBe(false);
    expect(worktreeCount(repoDir)).toBe(1);
  });

  it('reports git merge conflicts with exact paths and leaves caller checkout untouched', () => {
    const repoDir = createBaseTsRepo();
    const tmpRoot = makeTempDir('sre-wave-tmp-');
    dirsToClean.push(repoDir, tmpRoot);

    commitBranch(repoDir, 'feat/conflict-1', { 'src/math.ts': 'export const v = "one";\n' }, 'c1');
    commitBranch(repoDir, 'feat/conflict-2', { 'src/math.ts': 'export const v = "two";\n' }, 'c2');

    const headBefore = git(repoDir, ['rev-parse', 'HEAD']).trim();
    const refsBefore = git(repoDir, ['show-ref']);

    const cliRes = runWaveIntegrationCli(
      ['--remote=', '--base', 'main', '--branches', 'feat/conflict-1,feat/conflict-2', '--json'],
      { cwd: repoDir, tmpRoot }
    );

    expect(cliRes.exitCode).toBe(1);
    const parsed = JSON.parse(cliRes.stdout) as WaveIntegrationReport;
    expect(parsed.ok).toBe(false);
    expect(parsed.mergeResult.ok).toBe(false);
    expect(parsed.mergeResult.failedBranch).toBe('feat/conflict-2');
    expect(parsed.mergeResult.conflictingFiles).toEqual(['src/math.ts']);
    expect(parsed.cleanedUp).toBe(true);
    expect(existsSync(parsed.ephemeralWorktreePath)).toBe(false);
    expect(worktreeCount(repoDir)).toBe(1);
    expect(git(repoDir, ['rev-parse', 'HEAD']).trim()).toBe(headBefore);
    expect(git(repoDir, ['show-ref'])).toBe(refsBefore);
    expect(git(repoDir, ['status', '--porcelain']).trim()).toBe('');
  });

  it('cleans up ephemeral worktree and temp dir even when a gate throws an exception', () => {
    const repoDir = createBaseTsRepo();
    const tmpRoot = makeTempDir('sre-wave-tmp-');
    dirsToClean.push(repoDir, tmpRoot);

    commitBranch(repoDir, 'feat/boom', { 'src/boom.ts': 'export const boom = 1;\n' }, 'boom');

    let capturedWorktree = '';
    expect(() =>
      runWaveIntegrationCheck({
        cwd: repoDir,
        remote: '',
        baseRef: 'main',
        branches: ['feat/boom'],
        tmpRoot,
        onWorktreeCreated: (dir) => {
          capturedWorktree = dir;
          expect(existsSync(dir)).toBe(true);
        },
        gateRunner: () => {
          throw new Error('simulated gate crash');
        },
      })
    ).toThrow('simulated gate crash');

    expect(capturedWorktree.length).toBeGreaterThan(0);
    expect(existsSync(capturedWorktree)).toBe(false);
    expect(existsSync(dirname(capturedWorktree))).toBe(false);
    expect(worktreeCount(repoDir)).toBe(1);
  });

  it('resolves wave ready batch from release-train-manifest.json via --wave', () => {
    const repoDir = createBaseTsRepo();
    const tmpRoot = makeTempDir('sre-wave-tmp-');
    dirsToClean.push(repoDir, tmpRoot);

    commitBranch(repoDir, 'feat/w1-a', { 'src/w1a.ts': 'export const w1a = 1;\n' }, 'w1a');
    commitBranch(repoDir, 'feat/w1-b', { 'src/w1b.ts': 'export const w1b = 2;\n' }, 'w1b');

    const manifest: ReleaseTrainManifest = {
      version: 1,
      repo: 'ferni-ai/voiceai',
      defaultBase: 'main',
      hotFiles: ['package.json'],
      waves: [{ id: 'w1', order: 1, plan: 'p', name: 'Wave 1', dependsOnWaves: [] }],
      prs: [
        {
          id: 'PR-1',
          plan: 'p',
          wave: 'w1',
          branch: 'feat/w1-a',
          baseBranch: 'main',
          dependsOn: [],
          autonomyLane: 'none',
          crisisApprovalRequired: false,
          flagsIntroduced: [],
          requiresFirestoreIndexDeployFirst: false,
        },
        {
          id: 'PR-2',
          plan: 'p',
          wave: 'w1',
          branch: 'feat/w1-b',
          baseBranch: 'main',
          dependsOn: [],
          autonomyLane: 'none',
          crisisApprovalRequired: false,
          flagsIntroduced: [],
          requiresFirestoreIndexDeployFirst: false,
        },
      ],
    };
    const manifestPath = join(tmpRoot, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');

    const cliRes = runWaveIntegrationCli(
      ['--remote=', '--wave', 'w1', '--manifest', manifestPath, '--json'],
      { cwd: repoDir, tmpRoot }
    );

    expect(cliRes.exitCode).toBe(0);
    const parsed = JSON.parse(cliRes.stdout) as WaveIntegrationReport;
    expect(parsed.ok).toBe(true);
    expect(parsed.waveId).toBe('w1');
    expect(parsed.targetBranches.map((b) => b.prId)).toEqual(['PR-1', 'PR-2']);
    expect(worktreeCount(repoDir)).toBe(1);
  });
});
