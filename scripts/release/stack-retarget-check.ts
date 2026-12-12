#!/usr/bin/env npx tsx
/**
 * Stacked-PR base retarget detector & rollout-index HEAD SHA parity checker.
 *
 * Strictly read-only: detects stale stacked bases (when a parent merged or
 * squash-merged onto main), orphan/deleted target bases, parent-moved stacks,
 * base mismatches, and HEAD SHA drift against markdown rollout indexes.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { isGitAncestor, resolveGitRef } from './git-merge-tree.ts';
import { buildManifestSnapshots, type BranchGitSnapshot } from './git-train-ops.ts';
import {
  DEFAULT_MANIFEST_PATH,
  loadReleaseTrainManifest,
  type PrNode,
  type ReleaseTrainManifest,
} from './release-train-schema.ts';
import {
  parseRolloutIndexMarkdown,
  verifyRolloutIndexParity,
  type RolloutIndexEntry,
  type RolloutParityItem,
} from './rollout-index-parity.ts';
import {
  loadOpenPrStates,
  type OpenPrState,
  type StackIssue,
  type StackIssueCode,
} from './train-types.ts';

export {
  loadOpenPrStates,
  parseRolloutIndexMarkdown,
  verifyRolloutIndexParity,
  type OpenPrState,
  type RolloutIndexEntry,
  type RolloutParityItem,
  type StackIssue,
  type StackIssueCode,
};

export interface StackRetargetReport {
  readonly repo: string;
  readonly defaultBaseRef: string;
  readonly remote: string;
  readonly generatedAt: string;
  readonly stackIssues: readonly StackIssue[];
  readonly rolloutParity: readonly RolloutParityItem[];
  readonly ok: boolean;
}

export interface StackCheckOptions {
  readonly cwd?: string;
  readonly remote?: string;
  readonly prStates?: readonly OpenPrState[];
  readonly rolloutIndexPaths?: readonly string[];
}

interface SingleStackContext {
  readonly manifest: ReleaseTrainManifest;
  readonly byBranch: ReadonlyMap<string, PrNode>;
  readonly snapshots: ReadonlyMap<string, BranchGitSnapshot>;
  readonly stateByBranch: ReadonlyMap<string, OpenPrState>;
  readonly remote: string;
  readonly cwd: string;
}

function isParentMerged(
  parentSnap: BranchGitSnapshot | undefined,
  parentState: OpenPrState | undefined
): { readonly merged: boolean; readonly squash: boolean } {
  if (parentSnap?.merged) {
    return { merged: true, squash: parentSnap.mergedBy === 'squash' };
  }
  if (parentState?.state === 'MERGED') {
    const squash = Boolean(parentSnap?.exists && parentSnap.mergedBy !== 'ancestry');
    return { merged: true, squash };
  }
  return { merged: false, squash: false };
}

function remoteBaseLabel(ctx: SingleStackContext): string {
  return `${ctx.remote ? `${ctx.remote}/` : ''}${ctx.manifest.defaultBase}`;
}

function makeStackIssue(
  pr: PrNode,
  observedBase: string,
  parentPrId: string | null,
  detail: { readonly code: StackIssueCode; readonly message: string; readonly action: string }
): StackIssue {
  return {
    code: detail.code,
    prId: pr.id,
    branch: pr.branch,
    declaredBaseBranch: pr.baseBranch,
    observedBaseBranch: observedBase,
    parentPrId,
    message: detail.message,
    recommendedAction: detail.action,
  };
}

function checkDefaultBaseStack(
  pr: PrNode,
  snap: BranchGitSnapshot,
  observedBase: string,
  ctx: SingleStackContext
): StackIssue | null {
  if (pr.baseBranch === ctx.manifest.defaultBase) return null;
  const declaredParent = ctx.byBranch.get(pr.baseBranch);
  if (!declaredParent) return null;

  const parentSnap = ctx.snapshots.get(declaredParent.id);
  const parentMerged = isParentMerged(parentSnap, ctx.stateByBranch.get(declaredParent.branch));

  if (!parentMerged.merged) {
    return makeStackIssue(pr, observedBase, declaredParent.id, {
      code: 'base-mismatch',
      message: `PR ${pr.id} targets "${observedBase}" while stacked parent ${declaredParent.id} ("${pr.baseBranch}") is unmerged`,
      action: `Retarget PR ${pr.id} base to "${pr.baseBranch}" or wait for ${declaredParent.id} to merge`,
    });
  }

  if (
    parentMerged.squash &&
    parentSnap?.resolvedRef &&
    snap.resolvedRef &&
    isGitAncestor(parentSnap.resolvedRef, snap.resolvedRef, ctx.cwd)
  ) {
    return makeStackIssue(pr, observedBase, declaredParent.id, {
      code: 'stale-parent-squash-merged',
      message: `PR ${pr.id} still carries un-squashed commits from squash-merged parent ${declaredParent.id} ("${pr.baseBranch}")`,
      action: `Rebase onto ${ctx.manifest.defaultBase}: git rebase --onto ${remoteBaseLabel(ctx)} ${parentSnap.resolvedRef} ${pr.branch}`,
    });
  }
  return null;
}

function buildMergedParentIssue(
  params: {
    readonly pr: PrNode;
    readonly observedBase: string;
    readonly targetParent: PrNode | undefined;
    readonly parentRef: string | null | undefined;
    readonly squash: boolean;
  },
  ctx: SingleStackContext
): StackIssue {
  const { pr, observedBase, targetParent, parentRef, squash } = params;
  const parentLabel = targetParent ? `${targetParent.id} ("${observedBase}")` : `"${observedBase}"`;
  return makeStackIssue(pr, observedBase, targetParent?.id ?? null, {
    code: squash ? 'stale-parent-squash-merged' : 'stale-parent-merged',
    message: squash
      ? `PR ${pr.id} targets squash-merged parent ${parentLabel}`
      : `PR ${pr.id} targets already-merged parent ${parentLabel}`,
    action: squash
      ? `Retarget PR ${pr.id} to "${ctx.manifest.defaultBase}" and run git rebase --onto ${remoteBaseLabel(ctx)} ${parentRef ?? observedBase} ${pr.branch}`
      : `Retarget PR ${pr.id} base branch from "${observedBase}" to "${ctx.manifest.defaultBase}"`,
  });
}

function checkParentBaseStack(
  pr: PrNode,
  snap: BranchGitSnapshot,
  prState: OpenPrState | undefined,
  observedBase: string,
  ctx: SingleStackContext
): StackIssue | null {
  const targetParent = ctx.byBranch.get(observedBase);
  const parentId = targetParent?.id ?? null;
  const targetParentSnap = targetParent ? ctx.snapshots.get(targetParent.id) : undefined;
  const parentMerged = isParentMerged(targetParentSnap, ctx.stateByBranch.get(observedBase));

  if (parentMerged.merged) {
    return buildMergedParentIssue(
      {
        pr,
        observedBase,
        targetParent,
        parentRef: targetParentSnap?.resolvedRef,
        squash: parentMerged.squash,
      },
      ctx
    );
  }

  const targetBaseRef = resolveGitRef(observedBase, ctx.remote, ctx.cwd);
  if (!targetBaseRef) {
    return makeStackIssue(pr, observedBase, parentId, {
      code: 'orphan-target-base',
      message: `PR ${pr.id} targets nonexistent/deleted base branch "${observedBase}"`,
      action: `Retarget PR ${pr.id} to "${ctx.manifest.defaultBase}" (if parent merged) or push "${observedBase}"`,
    });
  }
  const hasBaseMismatch = Boolean(prState?.baseRefName && prState.baseRefName !== pr.baseBranch);
  if (hasBaseMismatch) {
    return makeStackIssue(pr, observedBase, parentId, {
      code: 'base-mismatch',
      message: `PR ${pr.id} targets "${observedBase}" instead of manifest baseBranch "${pr.baseBranch}"`,
      action: `Retarget PR ${pr.id} base branch to "${pr.baseBranch}" or update manifest`,
    });
  }
  const isParentMoved = Boolean(
    snap.resolvedRef && !isGitAncestor(targetBaseRef, snap.resolvedRef, ctx.cwd)
  );
  if (isParentMoved) {
    return makeStackIssue(pr, observedBase, parentId, {
      code: 'stale-stack-parent-moved',
      message: `Stacked parent "${observedBase}" moved ahead of PR ${pr.id} ("${pr.branch}")`,
      action: `Rebase "${pr.branch}" onto "${targetBaseRef}" and lease-push`,
    });
  }
  return null;
}

function collectStackIssues(ctx: SingleStackContext): readonly StackIssue[] {
  const stackIssues: StackIssue[] = [];
  for (const pr of ctx.manifest.prs) {
    const snap = ctx.snapshots.get(pr.id);
    const prState = ctx.stateByBranch.get(pr.branch);
    if (!snap || !snap.exists || snap.merged || prState?.state === 'MERGED') continue;
    const observedBase = prState?.baseRefName ?? pr.baseBranch;
    const issue =
      observedBase === ctx.manifest.defaultBase
        ? checkDefaultBaseStack(pr, snap, observedBase, ctx)
        : checkParentBaseStack(pr, snap, prState, observedBase, ctx);
    if (issue) stackIssues.push(issue);
  }
  return stackIssues;
}

export function checkStackRetargets(
  manifest: ReleaseTrainManifest,
  snapshots: ReadonlyMap<string, BranchGitSnapshot>,
  defaultBaseRef: string,
  options: StackCheckOptions = {}
): StackRetargetReport {
  const cwd = options.cwd ?? process.cwd();
  const remote = options.remote ?? 'origin';
  const prStates = options.prStates ?? [];
  const rolloutIndexPaths = options.rolloutIndexPaths ?? [];

  const ctx: SingleStackContext = {
    manifest,
    byBranch: new Map(manifest.prs.map((pr) => [pr.branch, pr])),
    snapshots,
    stateByBranch: new Map(prStates.map((state) => [state.branch, state])),
    remote,
    cwd,
  };
  const stackIssues = collectStackIssues(ctx);

  const rolloutEntries: RolloutIndexEntry[] = [];
  for (const indexPath of rolloutIndexPaths) {
    rolloutEntries.push(...parseRolloutIndexMarkdown(readFileSync(indexPath, 'utf8'), indexPath));
  }
  const rolloutParity = verifyRolloutIndexParity(rolloutEntries, manifest, { cwd, remote });
  const hasParityError = rolloutParity.some((item) => item.status !== 'match');

  return {
    repo: manifest.repo,
    defaultBaseRef,
    remote: remote || 'local',
    generatedAt: new Date().toISOString(),
    stackIssues,
    rolloutParity,
    ok: stackIssues.length === 0 && !hasParityError,
  };
}

interface StackCliOptions {
  readonly json: boolean;
  readonly remote: string;
  readonly manifestPath: string;
  readonly prStatePath?: string;
  readonly rolloutIndexPaths: readonly string[];
  readonly cwd?: string;
}

interface MutableStackCliState {
  json: boolean;
  remote: string;
  manifestPath: string;
  prStatePath?: string;
  rolloutIndexPaths: string[];
}

function consumeStackValueFlag(flag: string, value: string, state: MutableStackCliState): boolean {
  if (flag === '--remote') state.remote = value;
  else if (flag === '--manifest') state.manifestPath = value;
  else if (flag === '--pr-state') state.prStatePath = value;
  else if (flag === '--rollout-index') state.rolloutIndexPaths.push(value);
  else return false;
  return true;
}

const STACK_VALUE_FLAGS = new Set(['--remote', '--manifest', '--pr-state', '--rollout-index']);

function parseStackCliArgs(argv: readonly string[]): StackCliOptions {
  const state: MutableStackCliState = {
    json: false,
    remote: 'origin',
    manifestPath: DEFAULT_MANIFEST_PATH,
    rolloutIndexPaths: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    else if (arg === '--json') state.json = true;
    else if (arg.includes('=')) {
      const eq = arg.indexOf('=');
      if (!consumeStackValueFlag(arg.slice(0, eq), arg.slice(eq + 1), state)) {
        throw new Error(`Unknown argument: "${arg}"`);
      }
    } else if (STACK_VALUE_FLAGS.has(arg) && argv[i + 1] !== undefined) {
      consumeStackValueFlag(arg, argv[++i], state);
    } else {
      throw new Error(`Unknown or incomplete argument: "${arg}"`);
    }
  }
  return state;
}

function formatStackCliText(report: StackRetargetReport): string {
  const drifted = report.rolloutParity.filter((p) => p.status !== 'match');
  const lines = [
    `Stack Retarget & Rollout Parity (${report.repo}, base=${report.defaultBaseRef})`,
    `Stack issues: ${report.stackIssues.length} | Rollout parity checked: ${report.rolloutParity.length} (${drifted.length} drifted)`,
    ...report.stackIssues.map(
      (i) => `  - [${i.code}] ${i.prId}: ${i.message} -> ${i.recommendedAction}`
    ),
    ...drifted.map(
      (p) =>
        `  - [rollout-${p.status}] ${p.prLabel} (${p.branch}): index=${p.recordedSha} live=${p.liveHeadSha?.slice(0, 12) ?? 'missing'}`
    ),
  ];
  return `${lines.join('\n')}\n`;
}

export function runStackRetargetCli(
  argv: readonly string[],
  overrides: Partial<Pick<StackCliOptions, 'cwd'>> = {}
): { readonly exitCode: number; readonly stdout: string; readonly stderr: string } {
  let options: StackCliOptions;
  try {
    options = { ...parseStackCliArgs(argv), ...overrides };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { exitCode: 2, stdout: '', stderr: `${msg}\n` };
  }

  try {
    const cwd = options.cwd ?? process.cwd();
    const manifest = loadReleaseTrainManifest(options.manifestPath);
    const defaultBaseRef = resolveGitRef(manifest.defaultBase, options.remote, cwd);
    if (!defaultBaseRef) throw new Error(`Default base branch "${manifest.defaultBase}" not found`);
    const prStates = options.prStatePath ? loadOpenPrStates(options.prStatePath) : [];
    const mergedOverride = new Set(
      prStates.filter((s) => s.state === 'MERGED').map((s) => s.branch)
    );
    const snapshots = buildManifestSnapshots(
      manifest,
      options.remote,
      defaultBaseRef,
      mergedOverride,
      cwd
    );
    const report = checkStackRetargets(manifest, snapshots, defaultBaseRef, {
      cwd,
      remote: options.remote,
      prStates,
      rolloutIndexPaths: options.rolloutIndexPaths,
    });
    const stdout = options.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : formatStackCliText(report);
    return { exitCode: report.ok ? 0 : 1, stdout, stderr: '' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { exitCode: 1, stdout: '', stderr: `${msg}\n` };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = runStackRetargetCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}
