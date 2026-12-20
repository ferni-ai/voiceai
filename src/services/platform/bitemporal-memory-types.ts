/**
 * Shared types for the Bi-Temporal Memory Supersession & Provenance Engine.
 *
 * @module services/platform/bitemporal-memory-types
 */

export type FactSourceKind =
  'user_explicit' | 'user_implicit' | 'tool_verified' | 'agent_inferred' | 'imported_sync';

interface FactNode {
  factId: string;
  entityId: string;
  predicate: string;
  value: string;
  validFromMs: number;
  recordedAtMs: number;
  sourceKind: FactSourceKind;
  sourceTurnId?: string;
  embedding?: number[];
}

export interface BiTemporalFactInput extends FactNode {
  validToMs?: number;
  confidence: number;
}

export interface BiTemporalQueryInput {
  entityId?: string;
  predicate?: string;
  queryText?: string;
  queryEmbedding?: number[];
  asOfValidMs: number;
  asOfRecordedMs?: number;
  includeSuperseded?: boolean;
  topK?: number;
}

export interface BiTemporalEvalInput {
  facts: BiTemporalFactInput[];
  query: BiTemporalQueryInput;
}

export interface ResolvedFact extends FactNode {
  validToMs: number | null;
  effectiveConfidence: number;
  status: 'active' | 'superseded' | 'expired';
  supersedesFactId: string | null;
  supersededByFactId: string | null;
}

export interface ContradictionEvent {
  entityId: string;
  predicate: string;
  priorFactId: string;
  priorValue: string;
  newFactId: string;
  newValue: string;
  resolution: 'superseded_prior' | 'retained_prior_higher_authority';
  effectiveAtMs: number;
}

export interface RankedMemoryHit {
  factId: string;
  entityId: string;
  predicate: string;
  value: string;
  status: 'active' | 'superseded' | 'expired';
  denseScore: number;
  lexicalScore: number;
  recencyScore: number;
  combinedScore: number;
  supersedesFactId: string | null;
  supersededByFactId: string | null;
}

export interface BiTemporalEvalReport {
  status: 'consistent' | 'superseded_conflicts' | 'empty';
  totalFactsIngested: number;
  activeFactsAtAsOf: number;
  supersededFactCount: number;
  contradictionsResolved: ContradictionEvent[];
  provenanceChains: Array<{ slotKey: string; factIds: string[] }>;
  hits: RankedMemoryHit[];
}
