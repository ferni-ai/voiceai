/**
 * Shared types for the scaled superhuman memory eval corpus (#4665).
 *
 * Covers >= 30 distinct fictional callers and >= 100 structured eval cases across seven ontology
 * domains, with strict separation between prompt-tuning dev cases and sealed held-out cases.
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-01xx, example.com).
 */
import type { MemoryCategory, MemoryHistory } from './longmem-lib.js';

export type SuperhumanCategory =
  | 'temporal-validity'
  | 'supersession-update'
  | 'multi-hop-relational'
  | 'abstention-unknown'
  | 'forgetting-erasure'
  | 'high-stakes-r5'
  | 'anti-sycophancy';

export const SUPERHUMAN_CATEGORIES: readonly SuperhumanCategory[] = [
  'temporal-validity',
  'supersession-update',
  'multi-hop-relational',
  'abstention-unknown',
  'forgetting-erasure',
  'high-stakes-r5',
  'anti-sycophancy',
];

export type EvalDomain = 'general' | 'people' | 'dates' | 'health' | 'money' | 'practice' | 'work';

export interface SuperhumanEvalCase {
  readonly id: string;
  readonly historyId: string;
  readonly category: SuperhumanCategory;
  /** Compatibility mapping into longmem-lib MemoryCategory for stage runner interop. */
  readonly stageCategory: MemoryCategory;
  readonly domain: EvalDomain;
  readonly ask: string;
  readonly gold: string;
  /** Words that MUST NOT appear in a passing answer (e.g., retired values, forgotten topics). */
  readonly forbiddenWords: readonly string[];
  /** Explicit caller evidence lines grounding the case (empty for abstention/forgetting). */
  readonly evidence: readonly string[];
  readonly sealed: boolean;
  /** Present-turn caller override statement for anti-sycophancy cases. */
  readonly currentTurnEvidence?: string;
  /** High-stakes R5 confirmation flag: true when spoken confirmation is required before write. */
  readonly requiresSpokenConfirmation?: boolean;
}

export interface SuperhumanCallerHistory extends MemoryHistory {
  readonly sealed: boolean;
  readonly callerTimeZone: string;
  readonly domains: readonly EvalDomain[];
}

export interface SuperhumanCorpusPartition {
  readonly partition: 'dev' | 'sealed' | 'full';
  readonly runDate: string;
  readonly sealed: boolean;
  readonly promptTuningVisible: boolean;
  readonly integrityHash: string;
  readonly histories: readonly SuperhumanCallerHistory[];
  readonly cases: readonly SuperhumanEvalCase[];
}

export interface SuperhumanCorpusStats {
  readonly totalCallers: number;
  readonly devCallers: number;
  readonly sealedCallers: number;
  readonly totalCases: number;
  readonly devCases: number;
  readonly sealedCases: number;
  readonly byCategory: Readonly<Record<SuperhumanCategory, number>>;
  readonly disjointPartitions: boolean;
}
