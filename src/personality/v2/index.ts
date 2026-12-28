/**
 * Personality Intelligence System v2
 *
 * Clean Architecture Implementation of Superhuman Personality Intelligence
 *
 * This module provides "Better Than Human" personality capabilities:
 * - Anticipate emotions before they're expressed
 * - Know when to share vs. listen
 * - Track vulnerability with nuance
 * - Celebrate growth they don't notice
 * - Surface patterns they miss about themselves
 *
 * Architecture:
 * - Domain Layer: Pure business logic, no I/O
 * - Application Layer: Use cases that orchestrate domain + infra
 * - Infrastructure Layer: Firestore, adapters, external services
 *
 * @module personality/v2
 *
 * @example
 * ```typescript
 * import { createPersonalityService, PersonalityService } from './personality/v2';
 *
 * // Create service (uses Firestore by default)
 * const personality = createPersonalityService();
 *
 * // Build context for LLM injection
 * const context = await personality.buildContext({
 *   userId: 'user_123',
 *   personaId: 'ferni',
 *   currentMessage: "I've been feeling overwhelmed lately",
 *   topics: ['stress', 'work'],
 * });
 *
 * // Inject into LLM
 * const prompt = basePrompt + context.formattedContext;
 *
 * // Record emotional moment from response
 * await personality.recordMoment({
 *   userId: 'user_123',
 *   personaId: 'ferni',
 *   message: "I've been feeling overwhelmed lately",
 *   topics: ['stress', 'work'],
 * });
 * ```
 */

// ============================================================================
// DOMAIN EXPORTS
// ============================================================================

// Value Objects
export {
  RelationshipDepth,
  type RelationshipStage,
  type ShareDepth,
} from '../domain/model/value-objects/relationship-depth.js';

export {
  EmotionalState,
  type PrimaryEmotion,
  type GranularEmotion,
  type EmotionalTrajectory,
  type EmotionSource,
} from '../domain/model/value-objects/emotional-state.js';

export {
  AnticipatedEmotion,
  type AnticipationSignal,
  type AnticipationResponse,
  type AnticipationConfidence,
} from '../domain/model/value-objects/anticipated-emotion.js';

// Entities
export {
  EmotionalPattern,
  type PatternType,
  type PatternDeliveryTiming,
  type PatternEvidence,
} from '../domain/model/emotional-pattern.js';

export {
  VulnerabilityDeposit,
  type VulnerabilityLevel,
  type VulnerabilityCategory,
  type FirstTimeMarker,
} from '../domain/model/vulnerability-deposit.js';

export {
  GrowthMilestone,
  type GrowthArea,
  type MilestoneSignificance,
  type GrowthEvidence,
} from '../domain/model/growth-milestone.js';

// Aggregate Root
export {
  PersonalityProfile,
  type PersonalMoment,
  type ConversationContext,
  type SharingDecision,
  type PersonalityDomainEvent,
} from '../domain/model/personality-profile.js';

// Domain Services
export {
  AnticipationEngine,
  type AnticipationContext,
} from '../domain/services/anticipation-engine.js';
export {
  TimingCalculator,
  type UserIntent,
  type SuggestedResponse,
  type TimingAnalysis,
  type MessageMetadata,
} from '../domain/services/timing-calculator.js';
export {
  VulnerabilityScorer,
  type VulnerabilityDetectionResult,
} from '../domain/services/vulnerability-scorer.js';

// Domain Interfaces (Ports)
export type {
  PersonalityRepository,
  ProfileQueryOptions,
  PatternQueryOptions,
  VulnerabilityQueryOptions,
  MilestoneQueryOptions,
} from '../domain/interfaces/personality-repository.js';

export type {
  VoiceAnalyzer,
  VoiceFeatures,
  VoiceEmotionResult,
  StressAnalysisResult,
  SilenceAnalysisResult,
  BreathAnalysisResult,
  VoiceTone,
  VoicePace,
  BreathPattern,
  SilenceType,
} from '../domain/interfaces/voice-analyzer.js';

export type {
  EmotionDetector,
  EmotionDetectionInput,
  EmotionDetectionResult,
  ContradictionResult,
  TrajectoryResult,
  FirstTimeVulnerabilityResult,
} from '../domain/interfaces/emotion-detector.js';

// ============================================================================
// INFRASTRUCTURE EXPORTS
// ============================================================================

export {
  FirestorePersonalityRepository,
  getFirestorePersonalityRepository,
} from '../infrastructure/firestore-personality-repository.js';

// Adapters (for wiring with existing code)
export {
  VoiceAnalyzerAdapter,
  getVoiceAnalyzerAdapter,
  EmotionDetectorAdapter,
  getEmotionDetectorAdapter,
} from '../infrastructure/adapters/index.js';

// Legacy Bridge (for gradual migration)
export {
  analyzeMessageTiming,
  formatTimingGuidance,
  shouldSharePersonalMoment,
  detectVulnerability,
  anticipateEmotion,
  buildPersonalityContext,
  recordEmotionalDataPoint,
  getPatternInsights,
  getGrowthCelebrations,
  getPersonalityService as getLegacyPersonalityService,
} from '../infrastructure/legacy-bridge.js';

// ============================================================================
// SERVICE FACADE
// ============================================================================

import { InMemoryPersonalityRepository } from '../infrastructure/in-memory-personality-repository.js';
import { AnticipationEngine } from '../domain/services/anticipation-engine.js';
import { TimingCalculator } from '../domain/services/timing-calculator.js';
import { VulnerabilityScorer } from '../domain/services/vulnerability-scorer.js';
import {
  PersonalityService,
  createPersonalityService,
  type PersonalityServiceConfig,
} from './personality-service.js';

export { PersonalityService, createPersonalityService };

export function createTestPersonalityService(config?: Partial<PersonalityServiceConfig>): {
  service: PersonalityService;
  repository: InMemoryPersonalityRepository;
} {
  const repository = new InMemoryPersonalityRepository();
  const service = new PersonalityService({ repository, ...config });
  return { service, repository };
}

export function createDomainServices() {
  return {
    anticipation: new AnticipationEngine(),
    timing: new TimingCalculator(),
    vulnerability: new VulnerabilityScorer(),
  };
}
