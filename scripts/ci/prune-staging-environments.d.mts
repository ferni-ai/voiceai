export const STAGING_PREFIX: string;
export const DEFAULT_OLDER_THAN_DAYS: number;
export const DEFAULT_REPO: string;
export const PROTECTED_ENVIRONMENTS: Set<string>;

export interface GitHubEnvironment {
  name?: string;
  updated_at?: string | null;
  created_at?: string | null;
}

export interface GitHubPullRequest {
  number?: number | null;
  head?: { ref?: string | null } | null;
}

export type GitHubBranch = string | { name?: string | null };

export interface EnvironmentDecision {
  name: string;
  ageDays: number | null;
  reason:
    | 'active-open-pr'
    | 'deleted-branch'
    | 'older-than-cutoff'
    | 'recent-active-branch'
    | 'within-retention-window';
}

export interface SkippedEnvironment {
  name: string;
  reason: 'non-staging-or-protected';
}

export interface OrphanSelectionResult {
  candidates: EnvironmentDecision[];
  kept: EnvironmentDecision[];
  skippedNonStaging: SkippedEnvironment[];
}

export interface PruneCliOptions {
  apply: boolean;
  dryRun: boolean;
  repo: string;
  olderThanDays: number;
  limit: number | null;
  json: boolean;
  help: boolean;
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  json?(): Promise<unknown>;
  headers?: { get?(name: string): string | null } | null;
}

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string> }
) => Promise<FetchResponseLike>;

export interface DeleteEnvironmentResult {
  name?: string;
  status?: 'deleted' | 'already-deleted' | string;
}

export interface GitHubEnvironmentsApi {
  listEnvironments(): Promise<GitHubEnvironment[]>;
  listOpenPullRequests(): Promise<GitHubPullRequest[]>;
  listBranches(): Promise<GitHubBranch[]>;
  deleteEnvironment(name: string): Promise<DeleteEnvironmentResult | undefined | void>;
}

export interface PruneFailure {
  name: string;
  error: string;
}

export interface PruneResult {
  dryRun: boolean;
  totalEnvironments: number;
  stagingCount: number;
  candidates: EnvironmentDecision[];
  toDelete: EnvironmentDecision[];
  kept: EnvironmentDecision[];
  skippedNonStaging: SkippedEnvironment[];
  deleted: string[];
  alreadyDeleted: string[];
  failed: PruneFailure[];
}

export function sanitizeBranchName(branch: string | null | undefined): string;
export function stagingEnvName(branch: string | null | undefined): string | null;
export function isPrunableStagingEnvName(name: unknown): boolean;

export function selectOrphanedEnvironments(opts?: {
  environments?: readonly GitHubEnvironment[];
  openPullRequests?: readonly GitHubPullRequest[];
  activeBranches?: readonly GitHubBranch[] | null;
  olderThanDays?: number;
  nowMs?: number;
}): OrphanSelectionResult;

export function parseArgs(
  argv: readonly string[],
  env?: Readonly<Record<string, string | undefined>>
): PruneCliOptions;

export function createGitHubApi(opts?: {
  repo?: string;
  token?: string;
  fetchImpl?: FetchLike;
  apiBaseUrl?: string;
}): GitHubEnvironmentsApi & {
  deleteEnvironment(name: string): Promise<{ name: string; status: 'deleted' | 'already-deleted' }>;
};

export function pruneStagingEnvironments(opts?: {
  apply?: boolean;
  olderThanDays?: number;
  limit?: number | null;
  nowMs?: number;
  api: GitHubEnvironmentsApi;
}): Promise<PruneResult>;
