/**
 * Enhanced human-centric memory system re-exports (interfaces, associative memory,
 * communication preferences, LLM signal extraction, references, threading, patterns,
 * Firestore persistence, orchestrator, and signal routing).
 *
 * @module memory/runtime/human-exports
 */

export type {
  ApproachGuidance,
  AssociativeMemoryService,
  AssociativeTrigger,
  BehavioralPattern,
  BehavioralPatternDetector,
  CommunicationPreferencesService,
  EmotionalThread,
  EmotionalThreadingService,
  ExtractedSignals,
  GeneratedReference,
  HumanSignalExtractor,
  ConnectionType as IConnectionType,
  DecayResult as IDecayResult,
  ExplainedMemory as IExplainedMemory,
  MemoryItem as IMemoryItem,
  InteractionPreference,
  RetrievalContext as IRetrievalContext,
  RetrievedMemory as IRetrievedMemory,
  VectorDocument as IVectorDocument,
  VectorSearchOptions as IVectorSearchOptions,
  VectorSearchResult as IVectorSearchResult,
  MemoryOrchestrator,
  NaturalReferenceGenerator,
  OrchestratedMemory,
  PatternType,
  PreferenceDimension,
  RecallContext,
  ReferenceStyle,
  SessionEmotionalContext,
  TriggeredMemory,
} from '../interfaces/index.js';

export {
  AssociativeMemory,
  clearAssociativeMemory,
  getAssociativeMemory,
  saveAssociativeMemory,
} from '../associative-memory.js';

export {
  CommunicationPreferences,
  getCommunicationPreferences,
  resetCommunicationPreferences,
} from '../communication-preferences.js';

export {
  configureLLMSignalExtractor,
  getLLMSignalExtractor,
  LLMSignalExtractor,
  resetLLMSignalExtractor,
} from '../llm-signal-extractor.js';

export {
  generateNaturalReference,
  getNaturalReferenceGenerator,
  NaturalReferenceGeneratorImpl,
  resetNaturalReferenceGenerator,
} from '../natural-reference-generator.js';

export {
  EmotionalThreading,
  getEmotionalThreading,
  resetEmotionalThreading,
} from '../emotional-threading.js';

export {
  BehavioralPatternDetectorImpl,
  getBehavioralPatternDetector,
  loadPatternsFromPersistence,
  resetBehavioralPatternDetector,
  savePatternsToPeristence,
} from '../behavioral-pattern-detector.js';

export {
  FirestoreMemoryPersistence,
  getFirestoreMemoryPersistence,
  resetFirestoreMemoryPersistence,
} from '../firestore-memory-persistence.js';

export {
  configureFirestoreExtended,
  deleteAllExtendedUserData,
  getAllPersonaBonds,
  getCachedInsight,
  getPersonaBond,
  getQualityMetrics,
  getRecentIntents,
  getRecentSessions,
  getSessionState,
  getToolExecutions,
  getVoiceProfile,
  logToolExecution,
  logUserIntent,
  savePersonaBond,
  saveQualityMetrics,
  saveSessionState,
  saveVoiceProfile,
  setCachedInsight,
  type CachedInsight,
  type PersonaBond,
  type QualityMetrics,
  type SessionState,
  type ToolExecution,
  type UserIntent,
  type VoiceProfile,
} from '../firestore-extended-persistence.js';

export {
  getMemoryOrchestrator,
  MemoryOrchestratorImpl,
  resetMemoryOrchestrator,
} from '../orchestrator.js';

export { routeSignalsToSuperhuman } from '../superhuman-signal-router.js';
