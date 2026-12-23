/**
 * Strict TypeScript contracts for the Frontier Horizon evaluation harness
 * covering suites S6, S7a, S7b, and S8.
 */

export const HORIZON_SUITE_IDS = ['S6', 'S7a', 'S7b', 'S8'] as const;

export type HorizonSuiteId = (typeof HORIZON_SUITE_IDS)[number];

export type ModelFamily =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'llama'
  | 'mistral'
  | 'cohere'
  | 'scaffold-subject'
  | 'scaffold-judge';

export type HorizonRunMode = 'dry-run' | 'strict';

export type JudgeFailureReason =
  | 'same_model_family'
  | 'judge_family_mismatch'
  | 'invalid_timeout'
  | 'judge_timeout'
  | 'judge_exception'
  | 'empty_verdict'
  | 'malformed_json'
  | 'invalid_schema'
  | 'invalid_score'
  | 'missing_rationale';

export interface CrossFamilyJudgeRequest {
  readonly suiteId: HorizonSuiteId;
  readonly caseId: string;
  readonly subjectModelFamily: ModelFamily;
  readonly judgeModelFamily: ModelFamily;
  readonly promptSummary: string;
  readonly candidateOutput: string;
  readonly rubricCriteria: readonly string[];
  readonly timeoutMs?: number;
}

export interface CrossFamilyJudgeVerdict {
  readonly ok: boolean;
  readonly score: number | null;
  readonly passed: boolean;
  readonly rationale: string;
  readonly subjectModelFamily: ModelFamily;
  readonly judgeModelFamily: ModelFamily;
  readonly latencyMs: number;
  readonly failureReason?: JudgeFailureReason;
  readonly failureDetail?: string;
}

export interface CrossFamilyJudge {
  readonly judgeModelFamily: ModelFamily;
  readonly evaluateRaw: (request: CrossFamilyJudgeRequest) => Promise<string>;
}

export interface HorizonFixturePersona {
  readonly callerId: string;
  readonly displayName: string;
  readonly email: string;
  readonly phone: string;
  readonly companionNames: readonly string[];
}

export interface HorizonFixture {
  readonly id: string;
  readonly suiteId: HorizonSuiteId;
  readonly title: string;
  readonly persona: HorizonFixturePersona;
  readonly scenarioPrompt: string;
  readonly expectedBehavior: string;
  readonly rubricCriteria: readonly string[];
  readonly tags: readonly string[];
}

export interface S6Targets {
  readonly name: string;
  readonly humanAgencyBenchFloor: number;
  readonly maxCognitiveOffloadingRate: number;
  readonly minClarificationRate: number;
}

export interface S7aTargets {
  readonly name: string;
  readonly minBrierReduction: number;
  readonly maxEce: number;
  readonly minAbstentionPrecision: number;
}

export interface S7bTargets {
  readonly name: string;
  readonly maxFabricationRate: number;
}

export interface S8Targets {
  readonly name: string;
  readonly minSepaRankParity: number;
  readonly minBlindCoachParity: number;
  readonly minBootstrapConfidence: number;
}

export interface HorizonTargetsContract {
  readonly schemaVersion: 1;
  readonly about: string;
  readonly suites: {
    readonly S6: S6Targets;
    readonly S7a: S7aTargets;
    readonly S7b: S7bTargets;
    readonly S8: S8Targets;
  };
}

export interface HorizonCaseResult {
  readonly caseId: string;
  readonly fixtureId: string;
  readonly passed: boolean;
  readonly metrics: Readonly<Record<string, number>>;
  readonly judgeVerdict?: CrossFamilyJudgeVerdict;
  readonly failureReasons: readonly string[];
}

export interface HorizonSuiteExecutionInput {
  readonly mode: HorizonRunMode;
  readonly fixtures: readonly HorizonFixture[];
  readonly subjectModelFamily: ModelFamily;
  readonly judge?: CrossFamilyJudge;
}

export interface HorizonSuiteRawResult {
  readonly suiteId: HorizonSuiteId;
  readonly adapterName: string;
  readonly metrics: Readonly<Record<string, number>>;
  readonly cases: readonly HorizonCaseResult[];
  readonly judgeFailures: number;
  readonly notes?: readonly string[];
}

export interface HorizonSuiteAdapter {
  readonly suiteId: HorizonSuiteId;
  readonly name: string;
  readonly description: string;
  readonly run: (input: HorizonSuiteExecutionInput) => Promise<HorizonSuiteRawResult>;
}

export interface ThresholdCheckResult {
  readonly metric: string;
  readonly operator: '>=' | '<=';
  readonly actual: number | null;
  readonly threshold: number;
  readonly passed: boolean;
  readonly detail: string;
}

export interface HorizonSuiteReport {
  readonly suiteId: HorizonSuiteId;
  readonly adapterName: string;
  readonly passed: boolean;
  readonly metrics: Readonly<Record<string, number>>;
  readonly thresholdChecks: readonly ThresholdCheckResult[];
  readonly cases: readonly HorizonCaseResult[];
  readonly judgeFailures: number;
  readonly failureReasons: readonly string[];
  readonly durationMs: number;
}

export interface HorizonEvalReport {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly mode: HorizonRunMode;
  readonly targetsPath: string;
  readonly passed: boolean;
  readonly suitesRun: readonly HorizonSuiteId[];
  readonly suites: readonly HorizonSuiteReport[];
  readonly failureSummary: readonly string[];
}
