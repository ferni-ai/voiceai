import { readFileSync } from 'node:fs';

import { z } from 'zod';

import type { MergeDetectionKind } from './git-train-ops.ts';
import type { AutonomyLane } from './release-train-schema.ts';
import type { RolloutParityItem } from './rollout-index-parity.ts';

export const OpenPrStateSchema = z.object({
  prId: z.string().min(1).optional(),
  branch: z.string().min(1),
  number: z.number().int().positive().optional(),
  state: z.enum(['OPEN', 'MERGED', 'CLOSED']),
  baseRefName: z.string().min(1).optional(),
  headSha: z.string().min(7).optional(),
  crisisApprovedOnHead: z.boolean().optional(),
  approver: z.string().min(1).optional(),
});
export type OpenPrState = z.infer<typeof OpenPrStateSchema>;

export const OpenPrStateListSchema = z.array(OpenPrStateSchema);

export function loadOpenPrStates(filePath: string): readonly OpenPrState[] {
  const raw: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
  return OpenPrStateListSchema.parse(raw);
}

export type StackIssueCode =
  | 'stale-parent-merged'
  | 'stale-parent-squash-merged'
  | 'orphan-target-base'
  | 'stale-stack-parent-moved'
  | 'base-mismatch';

export interface StackIssue {
  readonly code: StackIssueCode;
  readonly prId: string;
  readonly branch: string;
  readonly declaredBaseBranch: string;
  readonly observedBaseBranch: string;
  readonly parentPrId: string | null;
  readonly message: string;
  readonly recommendedAction: string;
}

export type BlockingReasonCode =
  | 'unmerged-pr-dep'
  | 'unmerged-wave-dep'
  | 'firestore-index-deploy-required'
  | 'base-merge-conflict'
  | 'stale-stack'
  | 'orphan-target-base'
  | 'git-error';

export interface BlockingReason {
  readonly code: BlockingReasonCode;
  readonly blockerId: string;
  readonly message: string;
}

export interface PrTrainItem {
  readonly prId: string;
  readonly wave: string;
  readonly waveOrder: number;
  readonly branch: string;
  readonly baseBranch: string;
  readonly autonomyLane: AutonomyLane;
  readonly crisisApprovalRequired: boolean;
  readonly crisisApprovedOnHead: boolean;
  readonly requiresFirestoreIndexDeployFirst: boolean;
  readonly headSha: string | null;
  readonly mergedBy: MergeDetectionKind;
  readonly blockingReasons: readonly BlockingReason[];
}

export interface DeferredConflictItem {
  readonly pr: PrTrainItem;
  readonly conflictsWith: ReadonlyArray<{
    readonly prId: string;
    readonly conflictingFiles: readonly string[];
  }>;
}

export interface FirestoreIndexGuard {
  readonly indexPrId: string;
  readonly branch: string;
  readonly wave: string;
  readonly merged: boolean;
  readonly indexDeployed: boolean;
  readonly dependentPrIds: readonly string[];
  readonly guardStatus: 'satisfied' | 'deploy-indexes-now' | 'merge-index-pr-first';
}

export interface MergeTrainSummary {
  readonly totalManifestPrs: number;
  readonly scopedPrs: number;
  readonly merged: number;
  readonly readyToMerge: number;
  readonly deferredConflict: number;
  readonly crisisApprovalBatch: number;
  readonly blocked: number;
  readonly planned: number;
  readonly stackIssues: number;
  readonly activeFirestoreGuards: number;
  readonly rolloutParityMismatches: number;
  readonly gitErrors: number;
}

export interface MergeTrainReport {
  readonly manifestVersion: number;
  readonly repo: string;
  readonly waveFilter: string | null;
  readonly remote: string;
  readonly defaultBaseRef: string;
  readonly generatedAt: string;
  readonly summary: MergeTrainSummary;
  readonly readyToMerge: readonly PrTrainItem[];
  readonly deferredConflict: readonly DeferredConflictItem[];
  readonly crisisApprovalBatch: readonly PrTrainItem[];
  readonly blocked: readonly PrTrainItem[];
  readonly merged: readonly PrTrainItem[];
  readonly planned: readonly PrTrainItem[];
  readonly firestoreIndexGuards: readonly FirestoreIndexGuard[];
  readonly stackIssues: readonly StackIssue[];
  readonly rolloutParity: readonly RolloutParityItem[];
}

export interface EvaluateTrainOptions {
  readonly cwd?: string;
  readonly remote?: string;
  readonly wave?: string;
  readonly prStates?: readonly OpenPrState[];
  readonly firestoreIndexesDeployed?: ReadonlySet<string>;
  readonly crisisApprovedPrIds?: ReadonlySet<string>;
  readonly rolloutIndexPaths?: readonly string[];
}
