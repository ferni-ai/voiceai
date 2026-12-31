/**
 * Memory Module
 *
 * Comprehensive memory system for the voice AI agent.
 * Provides persistent user profiles, semantic search, and conversation history.
 *
 * Store Selection (auto-selected based on environment):
 * - Development: InMemoryStore (fast, ephemeral)
 * - Production: FirestoreStore (Google Cloud) or PostgresStore (self-hosted)
 * - Redis: Optional cache layer for sessions
 *
 * Unified store usage:
 *   import { getUnifiedStore } from './memory/unified-store';
 *   const store = getUnifiedStore();
 *   await store.initialize();
 */

export * from './runtime/core-exports.js';
export * from './runtime/retrieval-exports.js';
export * from './runtime/human-exports.js';
export * from './runtime/unified-exports.js';
export * from './runtime/store-factory.js';
export * from './runtime/memory-lifecycle.js';

import type { ConversationTurn as SummarizerTurn } from './summarizer.js';
import {
  createStore,
  detectStoreType,
  initializeRedisCache,
  shouldUseRedis,
} from './runtime/store-factory.js';
import {
  getMemorySystemHealth,
  initializeMemorySystem,
  rehydrateConversationEmbeddings,
  shutdownMemorySystem,
} from './runtime/memory-lifecycle.js';

export interface HistoryMetadata {
  startTime?: Date;
  topicsDiscussed?: string[];
  emotionalJourney?: Array<{ emotion: string; timestamp: Date }>;
}

export interface ConversationHistoryTracker {
  sessionId: string;
  userId: string;
  addUserTurn: (content: string, timestamp?: Date) => void;
  addAssistantTurn: (content: string, timestamp?: Date) => void;
  getTurnCount: () => number;
  getSessionHistory: () => {
    entries?: SummarizerTurn[];
    turns?: SummarizerTurn[];
    metadata?: HistoryMetadata;
  };
  getRecentHistory: (count: number) => SummarizerTurn[];
  getSimpleTurns: () => SummarizerTurn[];
  getDurationSeconds: () => number;
}

const historyTrackers = new Map<string, ConversationHistoryTracker>();

export function getHistoryTracker(sessionId: string, userId: string): ConversationHistoryTracker {
  const key = `${sessionId}-${userId}`;
  const existing = historyTrackers.get(key);
  if (existing) return existing;

  const startTime = new Date();
  const turns: SummarizerTurn[] = [];
  const tracker: ConversationHistoryTracker = {
    sessionId,
    userId,
    addUserTurn(content: string, timestamp?: Date): void {
      turns.push({ role: 'user', content, timestamp: timestamp || new Date() });
    },
    addAssistantTurn(content: string, timestamp?: Date): void {
      turns.push({ role: 'assistant', content, timestamp: timestamp || new Date() });
    },
    getTurnCount(): number {
      return turns.length;
    },
    getSessionHistory(): {
      entries?: SummarizerTurn[];
      turns?: SummarizerTurn[];
      metadata?: HistoryMetadata;
    } {
      return {
        entries: [...turns],
        turns: [...turns],
        metadata: { startTime, topicsDiscussed: [], emotionalJourney: [] },
      };
    },
    getRecentHistory(count: number): SummarizerTurn[] {
      return turns.slice(-count);
    },
    getSimpleTurns(): SummarizerTurn[] {
      return [...turns];
    },
    getDurationSeconds(): number {
      return Math.floor((Date.now() - startTime.getTime()) / 1000);
    },
  };
  historyTrackers.set(key, tracker);
  return tracker;
}

export function removeHistoryTracker(sessionId: string): void {
  for (const [key] of historyTrackers) {
    if (key.startsWith(`${sessionId}-`)) {
      historyTrackers.delete(key);
    }
  }
}

export default {
  initializeMemorySystem,
  shutdownMemorySystem,
  getMemorySystemHealth,
  createStore,
  detectStoreType,
  shouldUseRedis,
  initializeRedisCache,
  rehydrateConversationEmbeddings,
};

export { forgetGeneration, forgottenInProcess, forgottenTopicsOrNull, setForgetOpenLoopsPort, worldFactText, type ForgetOpenLoopsPort } from './recall/forget.js'; // prettier-ignore
export { aboutForgotten, callStartPassageCheck, forgetCheckOrClosed, forgetEveryReaderEnabled, forgetFreshReadEnabled, forgottenCheck, forgottenPassageCheck, forgottenPassageWithin, forgottenWithin, keepRemembered, profileForCaller, remembered, type ForgottenCheck } from './recall/forget-every-reader.js'; // prettier-ignore
export { isPersonaSubject } from './entity-hygiene.js';
export { friendGuess } from './dynamic/sweep-caller-said.js';
export type { CallLine } from './dynamic/fact-subject.js';
export { createFactCopies, type FactCopies } from './writer/fact-copies.js';
export { dualWriteFacts, mapDynamicFact, mapWorldFact, type DualWriteDeps } from './writer/facts-dual-write.js'; // prettier-ignore
export { CALLER_PROVENANCE, contentWords, forgetTokens } from './recall/session-recall.js';
export { formatRecall, isForgotten, isForgottenPassage, loadRecallSnapshot, recallForTurn, undisputed, type RecallFact } from './recall/session-recall.js'; // prettier-ignore
export {
  containsContactData,
  contactNumberRuns,
  foldContactText,
  toE164,
} from './domain/contact-data.js';
export { peopleOf } from './recall/people.js';
export { rememberedPeople, toneOf } from './recall/person-valence.js';
export { isSharedWords, jokesForTurn, pickSafeLoreCallback } from './recall/inside-jokes-recall.js';
export { oneStoreVectorsOn } from './recall/one-store-index.js';
export { MATCH_LIMITS } from './recall/semantic-recall.js';
export type { MatchLimits, RecallItem, SemanticIndex } from './recall/semantic-recall.js';
export { turnLimits } from './recall/asked-recall.js';
export { recallIndexFor, type RecallIndexDeps } from './recall/recall-index.js';
export { createSaidRecall, recallEveryCallEnabled } from './recall/said-recall.js';
export type { SaidStore } from './ports/said-store.js';
export { firestoreSaidStore } from './adapters/firestore/said-store.js';
export type { NameSound } from './domain/name-sound.js';
export { nameOf, soundsLikeOf } from './domain/name-sound.js';
export type { NameSoundStore } from './ports/name-sound-store.js';
export { firestoreNameSoundStore } from './adapters/firestore/name-sound-store.js';
export { firestoreFactVectorStore } from './adapters/firestore/fact-vector-store.js';
export { FACT_DOC_ID } from './recall/one-store-vectors.js';
export { oneStoreWholeRecallOn, WHOLE_STORE_FACTS } from './recall/one-store-reader.js';
export { recallRecentJournalHighlights, searchJournalEntries } from './recall/journal-recall.js';
export { isSensitiveThread } from './recall/sensitive.js';
export * from './recall/opener-claim.js'; // and the call's proactive budget (PROACTIVE_BUDGET)
export { couldBePerson, cutDownSlug, isStandInSubject, isSubjectNamed, keepLetters, nameAsSaid, nameKeys, nameTokens, OWNER_LEAD, personKey, placeAfter, properNameAsSaid, relationOf, relationWordNearest, relationWords } from './domain/index.js'; // prettier-ignore
export {
  firestoreOntologyEntityStore,
  firestoreOntologyGraphStore,
  ontologyCoreEnabled,
  type BinaryPredicate,
  type CoreEntityType,
  type OntologyDomain,
  type SensitivityTier,
} from './ontology/index.js';
export {
  ingestToolActionToOntology,
  type ToolActionOntologyPayload,
} from './ontology/use-cases/tool-action-ingest.js';

// Encapsulated public type re-exports
export type { JoyAmplificationResult, JoyMemoryPool } from './emotional/joy-amplification.js';
export type { Entity, EntityType } from './entity-store/types.js';
export type { ExplainedMemory, MemoryItem, ReferenceStyle } from './interfaces/index.js';
export type { RememberedFact } from './recall/memory-control.js';
export type { RecallSnapshot } from './recall/session-recall.js';
export type { RedisCache } from './redis-cache.js';
