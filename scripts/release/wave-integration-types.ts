import type { Lane } from '../ci/autonomy-lanes.ts';

export const ALL_GATE_NAMES = [
  'typecheck',
  'quality-arch',
  'flags-dump',
  'firestore-indexes-drift',
  'autonomy-lanes',
  'unit-tests',
] as const;

export type GateName = (typeof ALL_GATE_NAMES)[number];

export const DEFAULT_GATE_NAMES: readonly GateName[] = [
  'typecheck',
  'quality-arch',
  'flags-dump',
  'firestore-indexes-drift',
  'autonomy-lanes',
];

export interface TargetBranch {
  readonly branch: string;
  readonly resolvedRef: string;
  readonly prId?: string;
  readonly headSha?: string;
}

export interface MergeStepResult {
  readonly branch: string;
  readonly resolvedRef: string;
  readonly prId?: string;
  readonly status: 'merged' | 'conflict' | 'error';
  readonly conflictingFiles: readonly string[];
  readonly detail?: string;
}

export interface MergePhaseResult {
  readonly ok: boolean;
  readonly steps: readonly MergeStepResult[];
  readonly failedBranch?: string;
  readonly conflictingFiles: readonly string[];
}

export interface AutonomyRollup {
  readonly baseRef: string;
  readonly baseSha: string;
  readonly touchedFiles: readonly string[];
  readonly lanes: readonly Lane[];
  readonly expectedLanes: readonly Lane[] | null;
  readonly unexpectedLanes: readonly Lane[];
  readonly verdictOk: boolean;
  readonly reasons: readonly string[];
}

export interface GateResult {
  readonly gate: GateName;
  readonly status: 'passed' | 'failed' | 'skipped';
  readonly durationMs: number;
  readonly summary: string;
  readonly output?: string;
  readonly autonomyRollup?: AutonomyRollup;
  readonly details?: Readonly<Record<string, unknown>>;
}

export interface BisectionFinding {
  readonly gate: GateName;
  readonly kind: 'single-branch' | 'branch-pair' | 'multi-branch' | 'unresolved';
  readonly offendingBranches: readonly string[];
  readonly detail: string;
  readonly probesRun: number;
}

export interface WaveIntegrationReport {
  readonly ok: boolean;
  readonly repo: string;
  readonly baseRef: string;
  readonly baseSha: string;
  readonly waveId: string | null;
  readonly targetBranches: readonly TargetBranch[];
  readonly mergeResult: MergePhaseResult;
  readonly gates: readonly GateResult[];
  readonly autonomyRollup: AutonomyRollup | null;
  readonly bisection: readonly BisectionFinding[];
  readonly ephemeralWorktreePath: string;
  readonly cleanedUp: boolean;
  readonly generatedAt: string;
}

export interface GateExecutionContext {
  readonly gate: GateName;
  readonly worktreeDir: string;
  readonly sourceRepoDir: string;
  readonly baseRef: string;
  readonly baseSha: string;
  readonly mergedBranches: readonly TargetBranch[];
  readonly policyPath?: string;
  readonly expectedLanes?: readonly Lane[];
}

export type GateRunner = (ctx: GateExecutionContext) => GateResult;

export interface WaveIntegrationOptions {
  readonly cwd?: string;
  readonly remote?: string;
  readonly baseRef?: string;
  readonly wave?: string;
  readonly branches?: readonly string[];
  readonly manifestPath?: string;
  readonly prStatePath?: string;
  readonly firestoreDeployed?: readonly string[];
  readonly crisisApproved?: readonly string[];
  readonly runUnitTests?: boolean;
  readonly skipGates?: readonly GateName[];
  readonly policyPath?: string;
  readonly tmpRoot?: string;
  readonly gateRunner?: GateRunner;
  readonly bisectOnFailure?: boolean;
  readonly onWorktreeCreated?: (worktreeDir: string) => void;
}
