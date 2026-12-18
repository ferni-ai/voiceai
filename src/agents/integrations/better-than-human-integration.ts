/**
 * Better Than Human Integration
 *
 * Integrates ALL superhuman services with the voice pipeline:
 *
 * ORIGINAL 10 (Core Superhuman Capabilities):
 * 1. Commitment Keeper - Tracks promises, intentions, decisions
 * 2. Capacity Guardian - Monitors energy, prevents burnout
 * 3. Values Alignment - Detects when actions contradict values
 * 4. Dream Keeper - Guards long-term aspirations
 * 5. Life Narrative - Builds coherent story of user's journey
 * 6. Relationship Network - Maps all relationships with sentiment
 * 7. Seasonal Awareness - Connects to seasonal patterns
 *
 * ENHANCED 9 (December 2024):
 * 8. Silence Interpreter - Classifies silence types, learns thresholds
 * 9. Contradiction Comfort - Validates mixed emotions
 * 10. Perfect Timing Intelligence - Learns optimal timing for topics
 * 11. Pattern Mirror - Tracks energizing/draining topics
 * 12. First-Time Vulnerability - Detects first-time shares
 * 13. Linguistic Mirroring - Adapts to user's language patterns
 * 14. Ambient Context Detection - Classifies user's environment
 * 15. Protective Memory - Tracks premature advice, boundary softening
 *
 * @module @ferni/agents/integrations/better-than-human
 */

import { createLogger, replyForLog } from '../../utils/safe-logger.js';
import { diag } from '../../services/diagnostic-logger.js';

// BTH Validation Telemetry
import {
  instrumentCrisisDetection,
  instrumentPatternSurfacing,
  instrumentSubtextDetection,
  trackCapabilityOutcome,
} from '../../services/better-than-human-validation/instrumentation.js';

// L3:growth Superhuman Capabilities (via bounded-context barrel)
import {
  analyzeSilence,
  buildCapacityContext,
  buildCommitmentContext,
  buildContradictionAwarenessContext,
  buildDreamContext,
  buildNarrativeContextString,
  buildNetworkContext,
  buildPatternMirrorContext,
  buildSeasonalContext,
  buildSilenceContext,
  buildTimingContext,
  buildValuesContext,
  detectContradiction,
  detectReceptivity,
  getPatternToSurface,
  isGoodTimeFor,
  loadUserCommitments,
  recordContradiction,
  recordSilenceOutcome,
  recordTimingLearning,
  recordTopicEnergy,
  type ContradictionDetection,
  type GreetingTone,
  type ReceptivityScore,
  type SilenceAnalysis,
} from '../../services/superhuman/index.js';

type VoiceMarkers = Parameters<typeof analyzeSilence>[1]['voiceMarkersBefore'];

// First-Time Vulnerability
import {
  detectFirstTimeVulnerability,
  recordVulnerabilityShare,
  buildVulnerabilityAwarenessContext,
  type FirstTimeVulnerabilityResult,
} from '../../services/trust-systems/first-time-vulnerability.js';

// Linguistic Mirroring
import {
  recordLinguisticPatterns,
  buildLinguisticContext,
} from '../../services/trust-systems/linguistic-mirroring.js';

// Ambient Context
import {
  analyzeAmbientAudio,
  buildAmbientContext,
  type AmbientContext,
} from '../../services/trust-systems/ambient-context.js';

// Resonance Check (Voice-Enabled Feedback)
import { generateResonanceCheck } from '../../speech/llm-backchannel.js';
import {
  trackCapabilityEffectiveness,
  type SuperhumanCapability,
} from '../../conversation/superhuman/analytics.js';

import {
  detectSharedMoment,
  getActiveRecoveries,
  getConflictResolution,
  getEventPrepCoaching,
  getMoodPrediction,
  getSocialBatteryStatus,
  inferBoundaryFromUserReaction,
  processVoiceBiomarkers,
  recordConflictEvent,
  recordConversationMood,
  recordProtectiveBoundary,
  recordSocialInteraction,
  startEventRecoveryTracking,
} from './bth-v2-wellbeing.js';
import {
  getCommitmentFollowUps,
  processCommitmentDetection,
  processDreamDetection,
  processEnergyDetection,
  processValuesDetection,
} from './bth-original10-core.js';
import {
  processNarrativeMoment,
  processOriginal10ForTurn,
  processRelationshipMention,
  processSeasonalAwareness,
} from './bth-original10-life.js';

export {
  detectSharedMoment,
  getActiveRecoveries,
  getCommitmentFollowUps,
  getConflictResolution,
  getEventPrepCoaching,
  getMoodPrediction,
  getSocialBatteryStatus,
  inferBoundaryFromUserReaction,
  processCommitmentDetection,
  processDreamDetection,
  processEnergyDetection,
  processNarrativeMoment,
  processOriginal10ForTurn,
  processRelationshipMention,
  processSeasonalAwareness,
  processValuesDetection,
  processVoiceBiomarkers,
  recordConflictEvent,
  recordConversationMood,
  recordProtectiveBoundary,
  recordSocialInteraction,
  startEventRecoveryTracking,
};

const log = createLogger({ module: 'BetterThanHumanIntegration' });

// ============================================================================
// TYPES
// ============================================================================

export interface VoiceAnalysisInput {
  energy: number;
  stressLevel: number;
  arousal?: number;
  valence?: number;
  speechRate?: number;
  pitchVariance?: number;
  pauseDuration?: number;
  energyMean?: number;
  breathiness?: number;
  voiceQuality?: string;
  greetingTone?: GreetingTone;
}

export interface TranscriptInput {
  transcript: string;
  isFinal: boolean;
  emotion?: string;
  emotionIntensity?: number;
  topic?: string;
  recentEmotions?: string[];
}

export interface SilenceInput {
  durationMs: number;
  precedingTopic?: string;
  precedingEmotion?: string;
  precedingUserMessage?: string;
  voiceMarkersBefore: VoiceMarkers;
  conversationPhase: 'opening' | 'middle' | 'deep' | 'closing';
}

export interface SessionContext {
  userId: string;
  sessionId: string;
  personaId: string;
  turnCount: number;
}

// ============================================================================
// SESSION LIFECYCLE
// ============================================================================

/**
 * Load all Better Than Human profiles at session start
 * Called from session-init-handler.ts
 *
 * Loads both Original 10 and Enhanced 9 superhuman capabilities in parallel.
 */
export async function loadBetterThanHumanProfiles(userId: string): Promise<void> {
  const startTime = Date.now();

  try {
    // Load all profiles in parallel - these return context strings
    const results = await Promise.allSettled([
      // === ORIGINAL 10 (Core Capabilities) ===
      buildCommitmentContext(userId), // 1. Commitment Keeper
      buildCapacityContext(userId), // 2. Capacity Guardian
      buildValuesContext(userId), // 3. Values Alignment
      buildDreamContext(userId), // 4. Dream Keeper
      buildNarrativeContextString(userId), // 5. Life Narrative
      buildNetworkContext(userId), // 6. Relationship Network
      buildSeasonalContext(userId), // 7. Seasonal Awareness

      // === ENHANCED 9 (December 2024) ===
      buildSilenceContext(userId), // 8. Silence Interpreter
      buildContradictionAwarenessContext(userId), // 9. Contradiction Comfort
      Promise.resolve(buildTimingContext(userId)), // 10. Perfect Timing
      Promise.resolve(buildPatternMirrorContext(userId)), // 11. Pattern Mirror
      Promise.resolve(buildVulnerabilityAwarenessContext(userId)), // 12. First-Time Vulnerability
      Promise.resolve(buildLinguisticContext(userId)), // 13. Linguistic Mirroring
    ]);

    const loadedCount = results.filter((r) => r.status === 'fulfilled').length;
    const duration = Date.now() - startTime;

    diag.session('🌟 Better Than Human profiles loaded', {
      userId,
      durationMs: duration,
      profilesLoaded: loadedCount,
      original10: results.slice(0, 7).filter((r) => r.status === 'fulfilled').length,
      enhanced9: results.slice(7).filter((r) => r.status === 'fulfilled').length,
    });
  } catch (error) {
    log.error({ error, userId }, 'Failed to load Better Than Human profiles');
  }
}

// ============================================================================
// SILENCE INTEGRATION
// ============================================================================

/**
 * Analyze silence with the Silence Interpreter
 * Called from session-state-handler.ts when silence is detected
 */
export function processSilenceWithInterpreter(
  input: SilenceInput,
  _ctx: SessionContext
): SilenceAnalysis | null {
  if (input.durationMs < 1000) {
    return null;
  }

  try {
    const analysis = analyzeSilence(input.durationMs, {
      precedingTopic: input.precedingTopic,
      precedingEmotion: input.precedingEmotion,
      precedingUserMessage: input.precedingUserMessage,
      voiceMarkersBefore: input.voiceMarkersBefore,
      conversationPhase: input.conversationPhase,
    });

    diag.state('🤫 Silence Interpreter analysis', {
      type: analysis.type,
      confidence: analysis.confidence.toFixed(2),
      recommendedResponse: analysis.recommendedResponse,
    });

    return analysis;
  } catch (error) {
    log.debug({ error }, 'Silence Interpreter analysis failed');
    return null;
  }
}

/**
 * Record the outcome of a silence after user responds
 * Called when user speaks after a meaningful silence
 */
export function recordSilenceOutcomeFromResponse(
  userId: string,
  silenceAnalysis: SilenceAnalysis,
  ferniResponse: string,
  userContinued: boolean
): void {
  recordSilenceOutcome(userId, silenceAnalysis, {
    ferniResponse,
    userContinued,
  }).catch((e) => log.debug({ error: e }, 'Failed to record silence outcome'));
}

// ============================================================================
// VOICE PROSODY INTEGRATION
// ============================================================================

/**
 * Detect receptivity at conversation start
 * Called from audio-processor.ts when voice emotion is analyzed
 */
export function detectVoiceReceptivity(input: VoiceAnalysisInput): ReceptivityScore {
  return detectReceptivity({
    energy: input.energy,
    stressLevel: input.stressLevel,
    speechRate: input.speechRate,
    greetingTone: input.greetingTone || 'neutral',
  });
}

/**
 * Process voice prosody for Perfect Timing and Pattern Mirror
 * Called from audio-processor.ts when voice emotion is analyzed
 */
export function processVoiceProsody(
  input: VoiceAnalysisInput,
  ctx: SessionContext,
  currentTopic?: string
): void {
  if (!ctx.userId) return;

  try {
    // Record topic energy for Pattern Mirror
    if (currentTopic) {
      const baselineEnergy = 0.5; // Could be fetched from user profile

      recordTopicEnergy(ctx.userId, {
        topic: currentTopic,
        voiceEnergy: input.energy,
        baselineEnergy,
        voiceMarkers:
          input.pitchVariance !== undefined
            ? {
                pitch: input.pitchVariance,
                speechRate: input.speechRate || 1.0,
              }
            : undefined,
        sentiment:
          input.valence !== undefined
            ? input.valence > 0.3
              ? 'positive'
              : input.valence < -0.3
                ? 'negative'
                : 'neutral'
            : undefined,
      });
    }
  } catch (error) {
    log.debug({ error }, 'Voice prosody integration failed');
  }
}

/**
 * Record timing learning after conversation
 */
export async function recordConversationTiming(
  userId: string,
  data: {
    receptivityScore: number;
    conversationQuality: number;
    topicsSurfaced: string[];
    topicsWellReceived: string[];
    voiceEnergy: number;
    greetingTone: GreetingTone;
  }
): Promise<void> {
  try {
    await recordTimingLearning(userId, {
      timestamp: new Date(),
      ...data,
    });
  } catch (error) {
    log.debug({ error }, 'Timing recording failed');
  }
}

/**
 * Check if now is a good time for a topic type
 * conversationType: 'deep' | 'gentle' | 'challenging' | 'celebration'
 */
export function checkTopicTiming(
  userId: string,
  conversationType: 'deep' | 'gentle' | 'challenging' | 'celebration'
): { isGoodTime: boolean; confidence: number; reason: string } {
  try {
    const result = isGoodTimeFor(userId, conversationType);
    return {
      isGoodTime: result.isGood,
      confidence: result.confidence,
      reason: result.reason,
    };
  } catch (error) {
    log.debug({ error }, 'Timing check failed');
    return { isGoodTime: true, confidence: 0.5, reason: 'Unable to assess' };
  }
}

// ============================================================================
// TRANSCRIPT INTEGRATION
// ============================================================================

/**
 * Process transcript for all relevant Better Than Human services
 * Called from transcript-handler.ts on final transcripts
 */
export async function processTranscriptForBetterThanHuman(
  input: TranscriptInput,
  ctx: SessionContext
): Promise<{
  vulnerability?: { isFirstTime: boolean; category: string; level: number };
  contradiction?: { detected: boolean; emotions: string[] };
  patterns?: { insights: string[] };
}> {
  if (!ctx.userId || !input.isFinal || !input.transcript) {
    return {};
  }

  const result: {
    vulnerability?: { isFirstTime: boolean; category: string; level: number };
    contradiction?: { detected: boolean; emotions: string[] };
    patterns?: { insights: string[] };
  } = {};

  try {
    // First-Time Vulnerability Detection
    const vulnerabilityResult = detectFirstTimeVulnerability(ctx.userId, input.transcript);

    if (vulnerabilityResult?.detected) {
      result.vulnerability = {
        isFirstTime: true,
        category: vulnerabilityResult.topic || 'personal',
        level: vulnerabilityResult.vulnerabilityLevel,
      };

      // Record the share for tracking
      recordVulnerabilityShare(
        ctx.userId,
        vulnerabilityResult,
        vulnerabilityResult.suggestedAcknowledgment
      );

      // BTH Validation: Track crisis/vulnerability detection
      // High vulnerability levels map to crisis detection capability
      if (vulnerabilityResult.vulnerabilityLevel >= 0.7) {
        instrumentCrisisDetection(ctx.userId, ctx.sessionId, input.transcript, {
          detected: true,
          severity: vulnerabilityResult.vulnerabilityLevel >= 0.9 ? 'high' : 'medium',
          signals: [vulnerabilityResult.topic || 'vulnerability_share'],
          confidence: vulnerabilityResult.vulnerabilityLevel,
        });
      }

      diag.state('💎 First-time vulnerability detected', {
        level: vulnerabilityResult.vulnerabilityLevel,
      });
    }

    // Contradiction Comfort Detection
    const recentEmotions = input.recentEmotions || [];
    if (input.emotion) {
      recentEmotions.push(input.emotion);
    }

    const contradictionResult: ContradictionDetection | null = detectContradiction(
      input.transcript,
      recentEmotions,
      input.topic
    );

    if (contradictionResult?.detected) {
      result.contradiction = {
        detected: true,
        emotions: [...contradictionResult.emotions],
      };

      // BTH Validation: Track subtext detection (emotional contradictions)
      instrumentSubtextDetection(ctx.userId, ctx.sessionId, input.transcript, {
        detected: true,
        subtext: `Feeling both ${contradictionResult.emotions.join(' and ')}`,
        emotionalUndercurrent: 'emotional_contradiction',
        confidence: 0.8,
      });

      // Record the contradiction for learning (use validation phrase from result)
      recordContradiction(
        ctx.userId,
        contradictionResult,
        contradictionResult.validationPhrase || 'It makes sense to feel both ways.'
      ).catch((e) => log.debug({ error: e }, 'Failed to record contradiction'));

      diag.state('🎭 Emotional contradiction detected', {
        emotions: contradictionResult.emotions.join(' + '),
      });
    }

    // Pattern Mirror - get any patterns to surface
    const patternInsight = getPatternToSurface(ctx.userId);
    if (patternInsight) {
      result.patterns = { insights: [patternInsight.insight] };

      // BTH Validation: Track pattern surfacing
      instrumentPatternSurfacing(ctx.userId, ctx.sessionId, {
        patternType: patternInsight.type,
        description: patternInsight.insight,
        confidence: 0.75,
        surfacedToUser: true,
      });

      diag.state('🪞 Pattern insight available', {
        type: patternInsight.type,
        insightChars: patternInsight.insight.length,
      });
    }

    // Linguistic Mirroring - learn patterns from transcript
    recordLinguisticPatterns(ctx.userId, input.transcript, {
      topic: input.topic,
      emotion: input.emotion,
    });
  } catch (error) {
    log.debug({ error }, 'Transcript Better Than Human processing failed');
  }

  return result;
}

// ============================================================================
// AMBIENT CONTEXT INTEGRATION
// ============================================================================

/**
 * Process ambient signals from audio analysis
 * Called when ambient sounds are detected
 */
export function processAmbientSignals(signals: {
  backgroundNoiseLevel: number;
  speechToNoiseRatio: number;
  frequencySpread: number;
  rhythmicPatterns?: boolean;
  multipleVoices?: boolean;
  outdoorIndicators?: boolean;
}): AmbientContext {
  try {
    return analyzeAmbientAudio(signals);
  } catch (error) {
    log.debug({ error }, 'Ambient context detection failed');
    return {
      environment: 'quiet',
      confidence: 0.5,
      signals: [],
      privacyConcern: false,
      distractionLevel: 0,
      suggestions: [],
      shouldOfferReschedule: false,
    };
  }
}

// ============================================================================
// COMBINED CONTEXT BUILDING
// ============================================================================

/**
 * Build combined Better Than Human context for LLM injection
 * Called from context builders during turn processing
 *
 * Includes both Original 10 and Enhanced 9 capabilities.
 */
export async function buildBetterThanHumanContext(userId: string): Promise<string> {
  if (!userId) return '';

  try {
    const results = await Promise.allSettled([
      // === ORIGINAL 10 (Core Capabilities) ===
      buildCommitmentContext(userId), // 1. Commitment Keeper
      buildCapacityContext(userId), // 2. Capacity Guardian
      buildValuesContext(userId), // 3. Values Alignment
      buildDreamContext(userId), // 4. Dream Keeper
      buildNarrativeContextString(userId), // 5. Life Narrative
      buildNetworkContext(userId), // 6. Relationship Network
      buildSeasonalContext(userId), // 7. Seasonal Awareness

      // === ENHANCED 9 (December 2024) ===
      buildSilenceContext(userId), // 8. Silence Interpreter
      buildContradictionAwarenessContext(userId), // 9. Contradiction Comfort
      Promise.resolve(buildTimingContext(userId)), // 10. Perfect Timing
      Promise.resolve(buildPatternMirrorContext(userId)), // 11. Pattern Mirror
      Promise.resolve(buildVulnerabilityAwarenessContext(userId)), // 12. First-Time Vulnerability
      Promise.resolve(buildLinguisticContext(userId)), // 13. Linguistic Mirroring
    ]);

    const contexts = results
      .filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled')
      .map((r) => r.value)
      .filter((c) => c.length > 0);

    const combined = contexts.join('\n\n');

    if (combined.length > 0) {
      return `\n\n### Better Than Human Intelligence\n${combined}`;
    }

    return '';
  } catch (error) {
    log.debug({ error }, 'Failed to build Better Than Human context');
    return '';
  }
}

// ============================================================================
// V2 "BETTER THAN HUMAN" INTEGRATIONS (Dec 2025)
// These provide simplified wrappers for the V2 superhuman services.
// Direct access to services is also available via imports from services/superhuman
// ============================================================================

// ============================================================================
// RESONANCE CHECK INTEGRATION (Voice-Enabled Feedback)
// ============================================================================

/**
 * Session-scoped resonance check queue
 * Tracks which superhuman capabilities have been surfaced and need feedback
 */
interface ResonanceQueueItem {
  capability: SuperhumanCapability;
  insight: string;
  surfacedAt: number;
  turnNumber: number;
  checked: boolean;
}

const resonanceQueues = new Map<string, ResonanceQueueItem[]>();

/**
 * Tracks which capability is awaiting a user response after "Does that track?"
 * Key: sessionId, Value: { capability, turnAsked, userId }
 */
interface PendingResonanceResponse {
  capability: SuperhumanCapability;
  turnAsked: number;
  insight: string;
}

const pendingResponseChecks = new Map<string, PendingResonanceResponse>();

/**
 * Get the pending resonance response for a session (if any)
 * Returns the capability we asked about and clears it
 */
export function getPendingResonanceCheck(sessionId: string): PendingResonanceResponse | null {
  const pending = pendingResponseChecks.get(sessionId);
  if (pending) {
    pendingResponseChecks.delete(sessionId);
    return pending;
  }
  return null;
}

/**
 * Check if there's a pending resonance response and process the user's transcript
 * This is called at the START of each turn to see if the user is responding to "Does that track?"
 */
export function processUserResponseForResonance(
  sessionId: string,
  userId: string,
  userTranscript: string,
  currentTurn: number
): {
  processed: boolean;
  capability?: SuperhumanCapability;
  reaction?: 'positive' | 'neutral' | 'negative';
} {
  const pending = pendingResponseChecks.get(sessionId);

  // Only process if there was a pending check from the previous turn
  if (!pending || currentTurn !== pending.turnAsked + 1) {
    return { processed: false };
  }

  // Clear the pending check
  pendingResponseChecks.delete(sessionId);

  // Classify the user's response
  const reaction = classifyResonanceResponse(userTranscript);

  // Record the response
  recordResonanceResponse(
    sessionId,
    userId,
    pending.capability,
    reaction,
    reaction === 'positive' // Assume positive = engagement increase
  );

  log.info(
    {
      sessionId,
      capability: pending.capability,
      reaction,
      transcript: replyForLog(userTranscript, 50), // a length on prod (#4392)
    },
    '📊 Resonance response recorded'
  );

  return { processed: true, capability: pending.capability, reaction };
}

/**
 * Queue a resonance check after a superhuman insight is surfaced
 * Called after context is injected into LLM response
 */
export function queueResonanceCheck(
  sessionId: string,
  capability: SuperhumanCapability,
  insight: string,
  turnNumber: number
): void {
  if (!resonanceQueues.has(sessionId)) {
    resonanceQueues.set(sessionId, []);
  }

  const queue = resonanceQueues.get(sessionId)!;

  // Don't queue if we already have 3+ unchecked items
  const uncheckedCount = queue.filter((item) => !item.checked).length;
  if (uncheckedCount >= 3) {
    log.debug({ sessionId, capability }, 'Resonance queue full, skipping');
    return;
  }

  queue.push({
    capability,
    insight,
    surfacedAt: Date.now(),
    turnNumber,
    checked: false,
  });

  log.debug({ sessionId, capability, queueSize: queue.length }, 'Queued resonance check');
}

/**
 * Get the next resonance check to trigger (if any)
 * Returns instructions for backchannel if we should check
 */
export function getNextResonanceCheck(
  sessionId: string,
  currentTurn: number,
  personaId: string
): { shouldCheck: boolean; instructions?: string; capability?: SuperhumanCapability } {
  const queue = resonanceQueues.get(sessionId);
  if (!queue || queue.length === 0) {
    return { shouldCheck: false };
  }

  // Find oldest unchecked item that's at least 1 turn old
  const readyItem = queue.find((item) => !item.checked && currentTurn > item.turnNumber);

  if (!readyItem) {
    return { shouldCheck: false };
  }

  // Generate resonance check backchannel
  const result = generateResonanceCheck(sessionId, {
    turnNumber: currentTurn,
    personaId,
    superhumanCapability: readyItem.capability,
    insightSurfaced: readyItem.insight,
  });

  if (result.shouldTrigger) {
    readyItem.checked = true;

    // Store that we're awaiting a response for this capability
    pendingResponseChecks.set(sessionId, {
      capability: readyItem.capability,
      turnAsked: currentTurn,
      insight: readyItem.insight,
    });

    log.debug(
      { sessionId, capability: readyItem.capability, turnAsked: currentTurn },
      'Set pending resonance response'
    );

    return {
      shouldCheck: true,
      instructions: result.instructions,
      capability: readyItem.capability,
    };
  }

  return { shouldCheck: false };
}

/**
 * Record user's response to a resonance check
 * Called when we detect user's reaction after asking "Does that track?"
 */
export function recordResonanceResponse(
  sessionId: string,
  userId: string,
  capability: SuperhumanCapability,
  reaction: 'positive' | 'neutral' | 'negative',
  engagementIncrease = false
): void {
  // Track in analytics
  trackCapabilityEffectiveness({
    capability,
    userId,
    sessionId,
    userReaction: reaction,
    engagementIncrease,
  });

  log.info({ sessionId, capability, reaction, engagementIncrease }, 'Recorded resonance response');

  diag.state('📊 Resonance feedback recorded', {
    capability,
    reaction,
    engaged: engagementIncrease,
  });
}

/**
 * Classify user's verbal response to resonance check
 * Returns positive, neutral, or negative based on transcript
 */
export function classifyResonanceResponse(transcript: string): 'positive' | 'neutral' | 'negative' {
  const lower = transcript.toLowerCase();

  // Positive signals
  const positivePatterns = [
    /yes|yeah|yep|yup|totally|exactly|definitely/,
    /that.{0,10}(right|true|accurate|spot.?on)/,
    /makes sense|you.{0,5}got it|nailed it/,
    /hundred percent|for sure|absolutely/,
    /wow|whoa|huh|hmm.*(yeah|yes|true)/,
    /i.{0,10}(feel|felt|think|thought) that/,
  ];

  // Negative signals
  const negativePatterns = [
    /no|nah|not really|not quite/,
    /that.{0,10}(wrong|off|not|isn.t)/,
    /i.{0,10}(don.?t|didn.?t) (think|feel|mean)/,
    /miss(ed|ing) the mark/,
    /that.{0,10}not what i/,
  ];

  // Check patterns
  for (const pattern of positivePatterns) {
    if (pattern.test(lower)) return 'positive';
  }

  for (const pattern of negativePatterns) {
    if (pattern.test(lower)) return 'negative';
  }

  return 'neutral';
}

/**
 * Clean up resonance queue for session
 */
export function cleanupResonanceQueue(sessionId: string): void {
  resonanceQueues.delete(sessionId);
  pendingResponseChecks.delete(sessionId);
  log.debug({ sessionId }, 'Cleaned up resonance queue');
}

// ============================================================================
// EXPORTS
// ============================================================================

export const betterThanHumanIntegration = {
  // Lifecycle
  loadProfiles: loadBetterThanHumanProfiles,

  // Silence
  processSilence: processSilenceWithInterpreter,
  recordSilenceOutcome: recordSilenceOutcomeFromResponse,

  // Voice
  detectReceptivity: detectVoiceReceptivity,
  processVoiceProsody,
  recordConversationTiming,
  checkTopicTiming,

  // Transcript
  processTranscript: processTranscriptForBetterThanHuman,

  // Ambient
  processAmbientSignals,

  // Context
  buildContext: buildBetterThanHumanContext,

  // === ORIGINAL 10 (Core Capabilities) ===
  // 1. Commitment Keeper
  processCommitment: processCommitmentDetection,
  getCommitmentFollowUps,

  // 2. Capacity Guardian
  processEnergy: processEnergyDetection,

  // 3. Values Alignment
  processValues: processValuesDetection,

  // 4. Dream Keeper
  processDream: processDreamDetection,

  // 5. Life Narrative
  processNarrative: processNarrativeMoment,

  // 6. Relationship Network
  processRelationship: processRelationshipMention,

  // 7. Seasonal Awareness
  processSeasonal: processSeasonalAwareness,

  // Combined Original 10 processing
  processOriginal10: processOriginal10ForTurn,

  // === V2 Better Than Human (Dec 2025) ===
  // Voice Biomarkers
  processVoiceBiomarkers,

  // Mood Calendar
  recordMood: recordConversationMood,
  getMoodPrediction,

  // Social Battery
  recordSocialInteraction,
  getSocialBatteryStatus,

  // Conflict Resolution
  recordConflict: recordConflictEvent,
  getConflictResolution,

  // Protective Silence
  recordBoundary: recordProtectiveBoundary,
  inferBoundary: inferBoundaryFromUserReaction,

  // Calendar Prep
  getEventPrepCoaching,

  // Recovery Tracking
  startRecoveryTracking: startEventRecoveryTracking,
  getActiveRecoveries,

  // Inside Jokes
  detectSharedMoment,

  // === Resonance Check (Voice-Enabled Feedback) ===
  queueResonanceCheck,
  getNextResonanceCheck,
  recordResonanceResponse,
  classifyResonanceResponse,
  cleanupResonanceQueue,
  getPendingResonanceCheck,
  processUserResponseForResonance,
};
