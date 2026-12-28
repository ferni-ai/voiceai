import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { MergePhaseResult, MergeStepResult, TargetBranch } from './wave-integration-types.ts';

const GIT_MAX_BUFFER = 64 * 1024 * 1024;

export interface GitCommandResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface EphemeralWorktreeHandle {
  readonly tempParent: string;
  readonly worktreeDir: string;
  readonly linkedPaths: string[];
}

export function isolatedGitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: 'Ferni Wave Integration',
    GIT_AUTHOR_EMAIL: 'wave-integration@ferni.local',
    GIT_COMMITTER_NAME: 'Ferni Wave Integration',
    GIT_COMMITTER_EMAIL: 'wave-integration@ferni.local',
    GIT_TERMINAL_PROMPT: '0',
  };
}

export function runGitCommand(args: readonly string[], cwd: string): GitCommandResult {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER,
    env: isolatedGitEnv(),
  });
  return {
    status: res.status ?? 128,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? (res.error ? res.error.message : ''),
  };
}

export function createEphemeralWorktree(
  repoDir: string,
  baseSha: string,
  tmpRoot?: string
): EphemeralWorktreeHandle {
  const baseTmp = tmpRoot ?? process.env.TMPDIR ?? tmpdir();
  mkdirSync(baseTmp, { recursive: true });
  const tempParent = mkdtempSync(join(baseTmp, 'ferni-wave-check-'));
  const worktreeDir = join(tempParent, 'tree');

  const addRes = runGitCommand(['worktree', 'add', '--detach', worktreeDir, baseSha], repoDir);
  if (addRes.status !== 0) {
    rmSync(tempParent, { recursive: true, force: true });
    throw new Error(
      `Failed to create ephemeral worktree at "${worktreeDir}" from ${baseSha}: ${addRes.stderr.trim() || addRes.stdout.trim()}`
    );
  }

  return { tempParent, worktreeDir, linkedPaths: [] };
}

/**
 * Symlinks host `node_modules` directories into the ephemeral worktree after merges
 * so TypeScript, ESLint, tsx, and Vitest run without reinstalling packages.
 * Symlinks are always unlinked before worktree removal so host dependencies are never modified.
 */
export function linkHostNodeModules(sourceRepoDir: string, handle: EphemeralWorktreeHandle): void {
  const candidates: string[] = ['node_modules'];
  for (const group of ['apps', 'packages']) {
    const groupDir = join(sourceRepoDir, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (entry.isDirectory()) candidates.push(join(group, entry.name, 'node_modules'));
    }
  }
  for (const rel of candidates) {
    const src = join(sourceRepoDir, rel);
    const dst = join(handle.worktreeDir, rel);
    if (!existsSync(src) || existsSync(dst) || !existsSync(dirname(dst))) continue;
    symlinkSync(src, dst, 'dir');
    handle.linkedPaths.push(dst);
  }
}

/**
 * Refreshes gitignored generated flag/env barrels inside an ephemeral worktree so
 * gates work cleanly even when `typecheck` is skipped or during bisection.
 */
export function syncGeneratedListsInWorktree(
  sourceRepoDir: string,
  worktreeDir: string,
  timeoutMs = 30_000
): { readonly ok: boolean; readonly status: number; readonly detail?: string } {
  const genScript = join(worktreeDir, 'src', 'config', 'generated-lists.ts');
  if (!existsSync(genScript)) return { ok: true, status: 0 };
  const tsxBin = existsSync(join(worktreeDir, 'node_modules', '.bin', 'tsx'))
    ? join(worktreeDir, 'node_modules', '.bin', 'tsx')
    : join(sourceRepoDir, 'node_modules', '.bin', 'tsx');
  if (!existsSync(tsxBin)) return { ok: true, status: 0 };
  const res = spawnSync(tsxBin, [genScript], {
    cwd: worktreeDir,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER,
    timeout: timeoutMs,
  });
  const status = res.status ?? 128;
  if (status === 0 && !res.error) return { ok: true, status: 0 };
  const detail = (res.stderr || res.stdout || res.error?.message || '').trim().slice(0, 500);
  return { ok: false, status, ...(detail ? { detail } : {}) };
}

export function unlinkHostNodeModules(handle: EphemeralWorktreeHandle): void {
  while (handle.linkedPaths.length > 0) {
    const dst = handle.linkedPaths.pop();
    if (!dst) continue;
    try {
      const stat = lstatSync(dst);
      if (stat.isSymbolicLink()) unlinkSync(dst);
    } catch {
      // Already removed or missing.
    }
  }
}

export function removeEphemeralWorktree(repoDir: string, handle: EphemeralWorktreeHandle): boolean {
  unlinkHostNodeModules(handle);
  runGitCommand(['worktree', 'remove', '--force', handle.worktreeDir], repoDir);
  rmSync(handle.tempParent, { recursive: true, force: true });
  runGitCommand(['worktree', 'prune'], repoDir);
  return !existsSync(handle.tempParent) && !existsSync(handle.worktreeDir);
}

export interface EphemeralRunResult<T> {
  readonly value: T;
  readonly worktreeDir: string;
  readonly cleanedUp: boolean;
}

export function withEphemeralWorktree<T>(
  repoDir: string,
  baseSha: string,
  fn: (handle: EphemeralWorktreeHandle) => T,
  options: {
    readonly tmpRoot?: string;
    readonly onWorktreeCreated?: (worktreeDir: string) => void;
  } = {}
): EphemeralRunResult<T> {
  const handle = createEphemeralWorktree(repoDir, baseSha, options.tmpRoot);
  let cleaned = false;

  const ensureCleanup = (): boolean => {
    if (cleaned) return !existsSync(handle.tempParent);
    cleaned = true;
    return removeEphemeralWorktree(repoDir, handle);
  };

  const onSignal = (signal: NodeJS.Signals): void => {
    ensureCleanup();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    options.onWorktreeCreated?.(handle.worktreeDir);
    const value = fn(handle);
    const cleanedUp = ensureCleanup();
    return { value, worktreeDir: handle.worktreeDir, cleanedUp };
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    ensureCleanup();
  }
}

function collectConflictingFiles(worktreeDir: string): string[] {
  const diffRes = runGitCommand(['diff', '--name-only', '--diff-filter=U'], worktreeDir);
  const fromDiff = diffRes.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (fromDiff.length > 0) return [...new Set(fromDiff)].sort();

  const statusRes = runGitCommand(['status', '--porcelain'], worktreeDir);
  const conflictCodes = new Set(['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD']);
  const fromStatus = statusRes.stdout
    .split('\n')
    .filter((line) => line.length >= 4 && conflictCodes.has(line.slice(0, 2)))
    .map((line) => line.slice(3).trim());
  return [...new Set(fromStatus)].sort();
}

export function mergeBranchesSequentially(
  worktreeDir: string,
  branches: readonly TargetBranch[]
): MergePhaseResult {
  const steps: MergeStepResult[] = [];

  for (const target of branches) {
    const mergeRes = runGitCommand(
      [
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        'merge',
        '--no-ff',
        '--no-edit',
        '--no-verify',
        '-m',
        `wave-integration: merge ${target.branch}`,
        target.resolvedRef,
      ],
      worktreeDir
    );

    if (mergeRes.status === 0) {
      steps.push({
        branch: target.branch,
        resolvedRef: target.resolvedRef,
        ...(target.prId ? { prId: target.prId } : {}),
        status: 'merged',
        conflictingFiles: [],
      });
      continue;
    }

    const conflictingFiles = collectConflictingFiles(worktreeDir);
    runGitCommand(['merge', '--abort'], worktreeDir);
    const detail = (mergeRes.stderr || mergeRes.stdout).trim().slice(0, 1500);
    steps.push({
      branch: target.branch,
      resolvedRef: target.resolvedRef,
      ...(target.prId ? { prId: target.prId } : {}),
      status: conflictingFiles.length > 0 ? 'conflict' : 'error',
      conflictingFiles,
      ...(detail ? { detail } : {}),
    });
    return {
      ok: false,
      steps,
      failedBranch: target.branch,
      conflictingFiles,
    };
  }

  return {
    ok: true,
    steps,
    conflictingFiles: [],
  };
}
