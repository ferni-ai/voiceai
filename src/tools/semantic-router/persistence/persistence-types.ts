/**
 * Shared Firestore interfaces, collection names, and persisted record types
 * for the semantic router persistence subsystem.
 */

export interface FirestoreDB {
  collection: (path: string) => CollectionReference;
}

export interface CollectionReference {
  doc: (id: string) => DocumentReference;
  add: (data: Record<string, unknown>) => Promise<DocumentReference>;
  where: (field: string, op: string, value: unknown) => Query;
  orderBy: (field: string, direction?: 'asc' | 'desc') => Query;
  limit: (n: number) => Query;
  get: () => Promise<QuerySnapshot>;
}

export interface DocumentReference {
  id: string;
  set: (data: Record<string, unknown>, options?: { merge?: boolean }) => Promise<void>;
  get: () => Promise<DocumentSnapshot>;
  update: (data: Record<string, unknown>) => Promise<void>;
  delete: () => Promise<void>;
  collection: (name: string) => CollectionReference;
}

export interface DocumentSnapshot {
  exists: boolean;
  id: string;
  data: () => Record<string, unknown> | undefined;
}

interface QuerySnapshot {
  empty: boolean;
  docs: DocumentSnapshot[];
  size: number;
}

export interface Query {
  where: (field: string, op: string, value: unknown) => Query;
  orderBy: (field: string, direction?: 'asc' | 'desc') => Query;
  limit: (n: number) => Query;
  get: () => Promise<QuerySnapshot>;
}

export type CleanForFirestoreFn = <T>(value: T) => T;

export const COLLECTIONS = {
  CORRECTIONS: 'semantic_router_corrections',
  USER_PROFILES: 'user_tool_profiles',
  ROUTING_EVENTS: 'semantic_router_events',
  AB_TESTS: 'semantic_router_ab_tests',
  LEARNING_STATE: 'semantic_router_learning',
  TOOL_EMBEDDINGS: 'semantic_router_tool_embeddings',
} as const;

/** A routing correction, as stored (stored-without-words.ts): never the caller's words */
export interface PersistedCorrection {
  id: string;
  timestamp: Date;
  userId: string;
  sessionId: string;
  queryLength: number;
  predictedTool: string;
  predictedConfidence: number;
  actualTool: string | null;
  correctionSource: 'user_explicit' | 'user_implicit' | 'system';
  personaId: string;
  feedbackType: 'wrong_tool' | 'wrong_args' | 'should_not_call' | 'missed_tool';
}

export interface DomainAffinity {
  domain: string;
  usageCount: number;
  successRate: number;
  avgSatisfaction: number;
  lastUsed: Date;
}

export interface PersonaToolPreference {
  personaId: string;
  favoriteTools: string[];
  avoidedTools: string[];
  customBoosts: Record<string, number>;
  lastInteraction: Date;
}

export interface ToolOutcomeHistory {
  toolId: string;
  totalCalls: number;
  successCount: number;
  failureCount: number;
  avgLatencyMs: number;
  lastOutcome: 'success' | 'failure' | 'unknown';
  lastUsed: Date;
}

export interface LearningPreferences {
  /** How quickly user preferences should adapt (0.0 = slow, 1.0 = fast) */
  adaptationRate: number;
  /** Whether to use experimental tool suggestions */
  experimentalToolsEnabled: boolean;
  /** Preferred tool complexity level */
  preferredComplexity: 'simple' | 'standard' | 'advanced';
  /** Whether to allow multi-tool plans */
  allowMultiToolPlans: boolean;
}

export interface PersistedUserProfile {
  userId: string;
  toolBoosts: Record<string, number>;
  vocabulary: Record<string, string>;
  timePatterns: Record<string, Record<string, number>>;
  contextPatterns: Record<string, Record<string, number>>;
  totalInteractions: number;
  lastUpdated: Date;
  correctionRate: number;
  domainAffinities?: Record<string, DomainAffinity>;
  excludedTools?: string[];
  personaPreferences?: Record<string, PersonaToolPreference>;
  toolOutcomes?: Record<string, ToolOutcomeHistory>;
  learningPreferences?: LearningPreferences;
  profileVersion?: number;
  createdAt?: Date;
}

/**
 * A routing decision, as stored. None of it is the caller's words: how long the input
 * was, never the input (Seth, 2026-10-24). saveRoutingEvent writes only these fields.
 */
export interface PersistedRoutingEvent {
  id: string;
  timestamp: Date;
  userId: string;
  sessionId: string;
  personaId: string;
  inputLength: number;
  intentCategory?: string;
  actionType: string;
  toolId?: string;
  confidence?: number;
  matchedBy?: string[];
  latencyMs: number;
  outcome?: {
    toolExecuted: string | null;
    executionSuccess: boolean;
    corrected?: boolean;
    llmFallbackUsed: boolean;
  };
}

export interface PersistedABTest {
  testId: string;
  variants: Array<{
    name: string;
    weight: number;
    config: Record<string, unknown>;
  }>;
  metrics: string[];
  startDate: Date;
  endDate?: Date;
  results: Record<string, number[]>;
  status: 'running' | 'completed' | 'stopped';
}

export interface PersistedToolEmbeddingIndex {
  toolId: string;
  version: string;
  descriptionEmbedding: number[];
  exampleEmbeddings: number[][];
  embeddingModel: string;
  createdAt: Date;
  toolHash: string;
}

export interface PersistedLearningState {
  confusionMatrix: Record<string, Record<string, number>>;
  lastRetrainTime?: Date;
  accuracyHistory: Array<{ timestamp: Date; accuracy: number }>;
}
