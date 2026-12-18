import { spawnSync } from 'node:child_process';

const GIT_MAX_BUFFER = 64 * 1024 * 1024;

export interface GitMergeTreeResult {
  readonly status: 'clean' | 'conflict' | 'error';
  readonly refA: string;
  readonly refB: string;
  readonly conflictingFiles: readonly string[];
  readonly treeOid?: string;
  readonly error?: string;
}

interface GitRunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runGit(args: readonly string[], cwd: string): GitRunResult {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER,
  });
  return {
    status: res.status ?? 128,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? (res.error ? res.error.message : ''),
  };
}

export function resolveGitRef(branch: string, remote: string, cwd: string): string | null {
  const candidates = remote ? [`${remote}/${branch}`, branch] : [branch];
  for (const ref of candidates) {
    const check = runGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd);
    if (check.status === 0 && check.stdout.trim().length > 0) {
      return ref;
    }
  }
  return null;
}

export function commitShaOf(ref: string, cwd: string): string | null {
  const res = runGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd);
  return res.status === 0 ? res.stdout.trim() : null;
}

export function isGitAncestor(refA: string, refB: string, cwd: string): boolean {
  return runGit(['merge-base', '--is-ancestor', refA, refB], cwd).status === 0;
}

export function mergeBaseOf(refA: string, refB: string, cwd: string): string | null {
  const res = runGit(['merge-base', refA, refB], cwd);
  const sha = res.stdout.trim();
  return res.status === 0 && sha.length > 0 ? sha : null;
}

/**
 * Runs modern `git merge-tree --write-tree` against two commit-ish refs without
 * touching the working tree or index. Fails closed on exit codes > 1.
 */
export function runGitMergeTree(
  refA: string,
  refB: string,
  cwd: string,
  mergeBase?: string
): GitMergeTreeResult {
  const args = ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z'];
  if (mergeBase) args.push(`--merge-base=${mergeBase}`);
  args.push(refA, refB);

  const res = runGit(args, cwd);
  const tokens = res.stdout.split('\0').filter((part) => part.length > 0);
  const treeOid = tokens[0];

  if (res.status === 0 && treeOid) {
    return { status: 'clean', refA, refB, conflictingFiles: [], treeOid };
  }
  if (res.status === 1 && treeOid) {
    const conflictingFiles = [...new Set(tokens.slice(1))].sort();
    return { status: 'conflict', refA, refB, conflictingFiles, treeOid };
  }
  return {
    status: 'error',
    refA,
    refB,
    conflictingFiles: [],
    error: res.stderr.trim() || `git merge-tree exited with code ${res.status}`,
  };
}
