/**
 * Voice Agent Turn Handler
 *
 * Orchestrates the processing of each user turn with:
 * - Slash command detection
 * - Turn processing via TurnProcessor
 * - "Better Than Human" personality injection
 * - Context injection for LLM
 * - Event dispatch (emotion, behavior, celebration)
 * - Trust systems recording
 * - Dead air prevention (thinking fillers, error recovery)
 *
 * This module has been refactored from a 1065-line monolith into focused modules:
 * - turn-personality.ts - Personality system integration
 * - turn-events.ts - Event dispatch to frontend
 * - turn-learning.ts - Trust systems and collective learning
 *
 * @module voice-agent/turn-handler
 */

import { log, type llm } from '@livekit/agents';
import { getGracefulErrorResponse } from '../../intelligence/conversation-quality.js';
import type { BundleRuntimeEngine } from '../../personas/bundles/index.js';
import type { PersonaConfig } from '../../personas/types.js';
import { diag } from '../../services/diagnostic-logger.js';
import { errorFields, errorFrames } from '../../utils/error-class.js';
import { disclosureGuidance, SOFT_CRISIS_CHECK } from '../../services/safety/index.js';
import { buildCrisisGuidance } from '../safety/crisis-guard.js';
import type { SessionServices } from '../../services/index.js';
import { getContextAwareThinkingFiller } from '../../speech/persona-phrases.js';
import type { SessionStateManager } from '../session/session-state.js';
import type { UserData } from '../shared/types.js';
import { sendCelebrationEvents } from './celebration-events-handler.js';
import { handleSlashCommand } from './slash-command-handler.js';
// Import extracted modules
import { dispatchAllTurnEvents, type EventDispatchContext } from './turn-events.js';
import { recordAllLearningData, type LearningContext } from './turn-learning.js';
import { processPersonality, type PersonalityContext } from './turn-personality.js';
import {
  buildNaturalnessInput,
  calculateStressFromProsody,
  mapProsodyToConcernSignals,
} from './turn-prosody-helpers.js';
import { executeDirectSemanticToolBypass } from './turn-direct-tool-bypass.js';
import {
  schedulePersonalityV2SignalDispatch,
  scheduleUnifiedPersonalityRecording,
} from './turn-personality-recording.js';
import {
  schedulePostTurnMemoryCapture,
  scheduleRhythmAndRelationalUpdates,
} from './turn-post-memory-capture.js';

// Performance optimization imports
import { speculateTTS } from '../../services/performance/speculative-tts.js';
import {
  completeTurnProfiling,
  markTurnCheckpoint,
  startTurnProfiling,
} from '../../services/performance/turn-profiler.js';

// "Better Than Human" emotion dispatch for frontend EQ system
import {
  detectMetaRelationship,
  detectUserDelightWithContext,
  dispatchAnticipatoryPresence,
  dispatchEmotionalBondDeepen,
  dispatchEmotionEvents,
  dispatchExpressionUpdate,
  dispatchHolisticEvents,
  dispatchInsideJokeCallback,
  dispatchMetaRelationshipMoment,
  dispatchMicroExpression,
  dispatchProtectiveInstinct,
  dispatchSomaticPresence,
  // BTH signal dispatchers (10 superhuman capabilities)
  dispatchSpontaneousDelight,
  dispatchSuperhumanObservation,
  dispatchTemporalInsight,
  dispatchVisibleVulnerability,
  getTimeContext,
} from '../realtime/emotion-event-dispatcher.js';
// Safe fire-and-forget pattern for non-critical async operations
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';
// Centralized emotion thresholds (BTH refactor)
import {
  STRESS_NEEDS_SPACE,
  DISTRESS_NEGATIVE_SENTIMENT,
  DISTRESS_VULNERABILITY_CHECK,
  DISTRESS_VALENCE_NEGATIVE,
  FILLER_EMOTION_MIN_CONFIDENCE,
  DELIGHT_MIN_CONFIDENCE,
  ANTICIPATORY_DISTRESS_BOOST,
  SOMATIC_STEADY_PRESENCE_THRESHOLD,
  MICRO_EXPRESSION_INTENSITIES,
  DEFAULT_EXPRESSION_INTENSITY,
} from '../../config/emotion-thresholds.js';
// "Better Than Human" concern detection with voice prosody
import { getConcernDetectionEngine } from '../../conversation/concern-detection.js';
import type { ProsodyFeatures } from '../../speech/audio-prosody/types.js';
import { getVoiceBiomarkerPipeline } from '../../speech/voice-biomarkers/index.js';
import { mapProsodyToVoiceFeatures } from '../../speech/voice-biomarkers/prosody-mapper.js';
// 5C: Audio-native context for LLM (our pipeline, better than Gemini Live — we keep our TTS)
import { buildAudioNativeContextForLLM } from '../../intelligence/context-builders/audio-native-context.js';
import {
  summarizeAudioEmbedding,
  type AudioEmbeddingResult,
} from '../integrations/audio-embedding-integration.js';
import { getContinuousProsodyStream } from '../../intelligence/context-builders/continuous-prosody.js';
// Adaptive timing for "Better than Human" response latency
import {
  completeTurnProfile,
  getAdaptiveTimeouts,
  recordFillerInjection,
  shouldInjectFiller,
  startTurnProfile,
} from '../shared/performance/adaptive-timing.js';
// Emotion-aware filler timing and phrases
import {
  getEmotionAdjustedTiming,
  getEmotionFillerPhrases,
} from '../shared/performance/emotion-adaptive-timing.js';
// Tool execution state for context-aware fillers
import { getSanitizerIntegration } from '../../speech/coordination/sanitizer-integration.js';
// Unified Naturalness Engine - combines stress, patterns, ambient, rapport
import {
  getNaturalnessEngine,
  processTurn as processNaturalnessTurn,
  type NaturalnessResult,
} from '../../speech/naturalness/index.js';

// "Better Than Human v4" - Superhuman Intelligence Enhancements (10 modules)
import {
  analyzeVoiceAndIntervene,
  checkEmotionalIntervention,
  recordEmotionalMomentum,
} from '../../intelligence/context-builders/superhuman/superhuman-intelligence-context.js';
import { getMicroMomentDetector } from '../../intelligence/deep-understanding/micro-moments/engine.js';
import { getPatternConnector } from '../../intelligence/deep-understanding/pattern-connector/engine.js';
import { turnHold, writeInPlace } from './crisis-turn-memory.js';
import { skipsRecall } from '../processors/turn-processor/crisis-memory-recall.js';

// NEW: Unified Intelligence System (Levels 2-5)
import {
  getUnifiedIntelligence,
  markProactiveInsightSurfaced,
} from '../integrations/unified-intelligence-integration.js';

// Session Health Monitor - Function calling reliability (Jan 2026)
import {
  initializeHealthMonitor,
  recordTurn as recordHealthTurn,
} from '../shared/session-health-monitor.js';

// Conversation Priming - Context refresh callback for health monitor
import {
  applyConversationPriming,
  DEFAULT_PRIMING_CONFIG,
} from '../shared/conversation-priming.js';

// "Better Than Human" memory retrieval - Phase 9 real-time integration
import {
  buildMemoryRetrievalContext,
  getSurfacedMemoryIds,
  type MemoryRetrievalBuilderInput,
} from '../../intelligence/context-builders/memory-retrieval-builder.js';

// Redis cache for real-time state (emotional state, voice biomarkers)
import { getRedisCache } from '../../memory/redis-cache.js';
import { buildProactiveOutreachPayload } from './proactive-outreach-message.js';
import { joinRetrieved } from './retrieval-join.js';
import * as followUpGate from './commitment-follow-up-gate.js';

// Phase 11: Voice-Memory Integration - record prosody signals with memories
import {
  calculateEmotionalWeight as calculateVoiceEmotionalWeight,
  recordVoiceContext,
  type VoiceContext,
} from '../integrations/voice-memory-integration.js';

// Timing-aware injection tracking (Phase 3 BTH Communication Overhaul)
import {
  calculateAndRecordTurnGap,
  recordTurnEndTime,
} from '../../intelligence/context-builders/awareness/system-state-awareness.js';

// Note: Live superhuman injections are handled by the turn-processor pipeline
// via src/agents/processors/live-superhuman-injections.ts
// No need to duplicate here - the processor runs those injections

// Re-export cleanupPersonalityState for backwards compatibility
export { cleanupPersonalityState } from './turn-personality.js';

// ============================================================================
// TYPES
// ============================================================================

export interface TurnHandlerContext {
  /** LLM chat context */
  turnCtx: llm.ChatContext;
  /** User message text */
  userText: string;
  /** Build context only: no tool routing or commands (background run). */
  contextOnly?: boolean;
  /** Current persona config */
  persona: PersonaConfig;
  /** Bundle runtime (optional) */
  bundleRuntime?: BundleRuntimeEngine;
  /** Session services */
  services: SessionServices;
  /** User data (proxy to SessionStateManager) */
  userData: {
    turnCount?: number;
    extensibilitySessionPrompt?: string | null;
    preSessionBriefing?: string;
    // Voice/prosody signals for personality system (optional)
    speechRateWPM?: number;
    pauseBeforeMs?: number;
    totalConversations?: number;
    sharedVulnerabilities?: number;
    relationshipStage?: string;
    lastEmotionAnalysis?: { primary: string; intensity: number; distressLevel?: number };
    /** The caller's recent lines and Ferni's last reply: the crisis read's context (turn-crisis.ts) */
    recentTranscripts?: string[];
    lastAgentResponse?: string;
    /** Current emotion for cache-aware TTS lookup (set during turn processing) */
    currentEmotion?: string;
    // macOS context from menubar app (sent via data channel)
    macOS?: import('../../intelligence/context-builders/external/macos-context.js').MacOSContextPayload;
    // Better Than Human: Calendar awareness (loaded async at session start)
    calendarAwareness?: string;
    // Greeting awareness: Tell LLM what greeting was spoken
    greetingText?: string;
    greetingInjected?: boolean;
  };
  /** Voice emotion result (optional, from voice agent) */
  voiceEmotion?: {
    primary: string;
    confidence: number;
    arousal?: number;
    valence?: number;
  };
  /** Session state manager (single source of truth) */
  sessionStateManager?: SessionStateManager;
  /** Current session for speaking */
  currentSession?: {
    say: (text: string, opts?: { allowInterruptions?: boolean }) => void;
  };
  /** Room for data messages (optional) */
  room?: {
    localParticipant?: {
      publishData: (data: Uint8Array, opts: { reliable: boolean }) => Promise<void>;
    };
  };
  /** Send data message callback */
  sendDataMessage: (type: string, payload: Record<string, unknown>) => Promise<void>;
  /** Previous turn history for personality system */
  previousTurns?: Array<{
    userTranscript: string;
    speechRate?: number;
    pauseBefore?: number;
    voiceEmotion?: string;
    topics?: string[];
  }>;
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

/**
 * Process a completed user turn.
 *
 * This is the main turn processing pipeline that orchestrates:
 * 1. Slash command detection and handling
 * 2. Turn processing through TurnProcessor
 * 3. Crisis detection and safety rails
 * 4. Personality system integration
 * 5. Context injection into LLM
 * 6. Session state updates
 * 7. Extensibility hooks
 * 8. Event dispatch (emotion, behavior, celebration)
 * 9. Trust systems recording
 * 10. Error recovery with graceful fallbacks
 */
export async function handleUserTurn(ctx: TurnHandlerContext): Promise<void> {
  const {
    turnCtx,
    userText,
    contextOnly,
    persona,
    bundleRuntime,
    services,
    userData,
    sessionStateManager,
    currentSession,
    room,
    sendDataMessage,
  } = ctx;
  const logger = log();

  if (!userText || userText.trim().length === 0) {
    return;
  }

  // PERFORMANCE: profile the turn. A context-only run is the background build
  // behind a reply that has already started (turn-intelligence.ts): its timings
  // are not the reply's latency, so they must not warn as if they were.
  const turnNumber = userData.turnCount || 1;
  const timesReply = !contextOnly;
  if (timesReply) startTurnProfiling(services.sessionId, turnNumber);

  // ================================================================
  // 🏥 SESSION HEALTH MONITOR: Initialize on first turn
  // Tracks function calling reliability and triggers refresh on decay
  // ================================================================
  if (turnNumber === 1) {
    // Create refresh callback that reapplies conversation priming
    const refreshCallback = async (): Promise<void> => {
      try {
        const primingConfig = {
          ...DEFAULT_PRIMING_CONFIG,
          personaId: persona.id,
        };
        applyConversationPriming((role, content) => {
          turnCtx.addMessage({ role, content });
        }, primingConfig);
        diag.state('🏥 Session health: Context refresh applied (conversation priming)');
      } catch (err) {
        diag.warn('Session health refresh failed', errorFields(err));
      }
    };

    initializeHealthMonitor(services.sessionId, refreshCallback);
    diag.state('🏥 Session health monitor initialized', { sessionId: services.sessionId });
  }

  // Record this turn for health monitoring
  recordHealthTurn(services.sessionId);

  // ================================================================
  // 🌙 BTH: ANTICIPATORY PRESENCE - Time-of-day awareness
  // Fire this early so frontend avatar shows appropriate presence
  // (e.g., gentle expression at 2am, energized on Monday morning)
  // ================================================================
  const timeContext = getTimeContext();
  if (timeContext) {
    fireAndForget(async () => {
      await dispatchAnticipatoryPresence(sendDataMessage, {
        timeContext,
        intensity: timeContext === 'late_night' ? 0.9 : 0.7,
      });
    }, 'bth-anticipatory-presence');
  }

  // ================================================================
  // EXTENSIBILITY: Slash command detection
  // ================================================================
  const trimmedText = userText.trim();
  if (!contextOnly && trimmedText.startsWith('/')) {
    const slashResult = await handleSlashCommand({
      text: trimmedText,
      turnCtx,
      personaId: persona.id,
      services: { userId: services.userId, sessionId: services.sessionId },
    });
    if (slashResult.handled) {
      return; // Slash command fully handled
    }
  }

  try {
    // Import the turn processor (cached after first load)
    const { processTurn, injectTurnContext, getCelebrationEvents, addCrisisOverride } =
      await import('../processors/index.js');

    // Build turn context - cast userData to UserData for processor compatibility
    const turnContext = {
      turnCtx,
      userText,
      contextOnly,
      persona,
      bundleRuntime,
      services,
      userData: userData as UserData,
      logger,
    };

    // ================================================================
    // ADAPTIVE TIMING: Start profiling for "Better than Human" latency
    // ================================================================
    const turnStartTime = Date.now();
    startTurnProfile(services.sessionId, turnNumber);

    // Phase 3 BTH: Record turn gap for conversation pace detection
    const turnGapMs = calculateAndRecordTurnGap(services.sessionId);
    if (turnGapMs > 0) {
      diag.debug('⏱️ Turn gap recorded', { sessionId: services.sessionId, turnGapMs, turnNumber });
    }

    // Get adaptive timeouts based on session performance
    const adaptiveTimeouts = getAdaptiveTimeouts(services.sessionId);

    // ================================================================
    // 🎤 PHASE 11: VOICE-MEMORY INTEGRATION
    // Record voice context with prosody signals for emotional memory weighting
    // "Better Than Human" - memories tied to how they sounded, not just what they said
    // ================================================================
    if (services.userId && ctx.voiceEmotion) {
      try {
        const voiceContext: VoiceContext = {
          sessionId: services.sessionId,
          userId: services.userId,
          turnNumber,
          prosody: (userData as UserData).voiceEmotion?.prosody, // Populated by audio-processor.ts sttNode tap
          voiceEmotion: {
            primary: ctx.voiceEmotion.primary,
            confidence: ctx.voiceEmotion.confidence,
            arousal: ctx.voiceEmotion.arousal,
            valence: ctx.voiceEmotion.valence,
          },
          textEmotion: userData.lastEmotionAnalysis
            ? {
                primary: userData.lastEmotionAnalysis.primary,
                intensity: userData.lastEmotionAnalysis.intensity,
              }
            : undefined,
          timestamp: new Date(),
        };

        recordVoiceContext(voiceContext);

        // Calculate emotional weight for this turn's memories
        const emotionalWeight = calculateVoiceEmotionalWeight(voiceContext);
        if (emotionalWeight.voiceModifier !== 1.0) {
          diag.state('🎤 Voice-memory: Emotional weighting applied', {
            factors: emotionalWeight.factors,
            modifier: emotionalWeight.voiceModifier.toFixed(2),
          });
        }
      } catch {
        // Voice-memory integration is non-critical
      }
    }

    // ================================================================
    // ⚡ PREDICTIVE TOOL PRELOAD: Start preloading likely tools immediately
    // This runs in background so tools are ready when needed later.
    // Fire-and-forget - doesn't block turn processing.
    // ================================================================
    void (async () => {
      try {
        const { predictAndPreload } =
          await import('../shared/performance/predictive-tool-preload.js');
        predictAndPreload(userText);
      } catch {
        // Non-critical - tools will load normally if preload fails
      }
    })();

    // ================================================================
    // EARLY RECEIPT ACKNOWLEDGMENT: "Better than Human" instant presence
    // Fire an immediate brief acknowledgment (80-100ms) to show we heard.
    // This is BEFORE the thinking filler (500ms) - just shows presence.
    // UPDATED Jan 2026: Smarter conditions for human-like conversation
    // - Only on turns 2+ to avoid awkward double-greeting
    // - Only for longer messages (>20 chars) - short messages feel instant anyway
    // - Skip for direct questions (ending with ?) - those need immediate response
    // ================================================================
    const EARLY_RECEIPT_ENABLED = true;
    const EARLY_RECEIPT_DELAY_MS = 80; // Fire at 80ms after user stops (was 150ms)
    let spokeEarlyReceipt = false;

    // Smart conditions for early receipt
    const isLongEnoughMessage = userText.length > 20;
    const isNotQuestion = !userText.trim().endsWith('?');
    const shouldDoEarlyReceipt =
      EARLY_RECEIPT_ENABLED &&
      turnNumber >= 2 &&
      isLongEnoughMessage &&
      isNotQuestion &&
      currentSession;

    if (shouldDoEarlyReceipt) {
      setTimeout(() => {
        // Only speak if we haven't already started the full response
        if (!spokeEarlyReceipt && currentSession) {
          spokeEarlyReceipt = true;
          // Ultra-brief receipt sound - varied for naturalness
          const receiptSounds = [
            '<break time="30ms"/>Mm.<break time="30ms"/>',
            '<break time="30ms"/>Mhm.<break time="30ms"/>',
            '<break time="30ms"/>Yeah.<break time="30ms"/>',
          ];
          const receiptSound = receiptSounds[Math.floor(Math.random() * receiptSounds.length)];
          currentSession.say(receiptSound, { allowInterruptions: true });
          diag.filler('Spoke early receipt acknowledgment', {
            personaId: persona.id,
            elapsedMs: EARLY_RECEIPT_DELAY_MS,
            receiptSound: receiptSound.replace(/<[^>]+>/g, '').trim(),
          });
        }
      }, EARLY_RECEIPT_DELAY_MS);
    }

    // ================================================================
    // DEAD AIR FIX: Adaptive filler injection with context awareness
    // Uses session-specific timing, emotion awareness, tool/memory context
    // ================================================================
    let spokeFiller = false;
    let fillerCheckInterval: ReturnType<typeof setInterval> | null = null;

    // Track memory retrieval in progress for context-aware fillers
    const memorySearchRef = { pending: true };

    // Build emotion-adjusted timing for filler delay (distressed/sad = longer delay, user needs space)
    // Use userData.voiceEmotion when available (has stressLevel); fallback to ctx.voiceEmotion
    const fullVoiceEmotion = (userData as UserData).voiceEmotion;
    const voiceEmotionForTiming =
      fullVoiceEmotion || ctx.voiceEmotion
        ? ({
            primary: fullVoiceEmotion?.primary ?? ctx.voiceEmotion?.primary ?? 'neutral',
            confidence: fullVoiceEmotion?.confidence ?? ctx.voiceEmotion?.confidence ?? 0.5,
            stressLevel: fullVoiceEmotion?.stressLevel ?? 0,
          } as import('../../speech/audio-prosody/types.js').VoiceEmotionResult)
        : undefined;
    const emotionTiming = getEmotionAdjustedTiming(voiceEmotionForTiming);
    const isUserNeedingSpace =
      (voiceEmotionForTiming?.stressLevel ?? 0) > STRESS_NEEDS_SPACE ||
      ['sad', 'anxious'].includes(voiceEmotionForTiming?.primary ?? '');
    const emotionMinElapsedMs = isUserNeedingSpace ? Math.max(700, emotionTiming.maxSilenceMs) : 0;

    // Check periodically if we should inject a filler (every 200ms)
    fillerCheckInterval = setInterval(() => {
      const elapsed = Date.now() - turnStartTime;

      // Emotion-adjusted delay: when user needs space, wait longer before filler
      const passesEmotionDelay = !isUserNeedingSpace || elapsed >= emotionMinElapsedMs;
      const baseShouldInject = shouldInjectFiller(services.sessionId, elapsed);

      if (!spokeFiller && currentSession && baseShouldInject && passesEmotionDelay) {
        spokeFiller = true;
        recordFillerInjection(services.sessionId);

        // Build context for filler selection
        const sanitizerState = getSanitizerIntegration(services.sessionId);
        const activeToolNames = sanitizerState?.activeTools
          ? Array.from(sanitizerState.activeTools.keys())
          : [];
        const firstActiveTool = activeToolNames[0];

        const isHeavyTopic =
          (voiceEmotionForTiming?.stressLevel ?? 0) > STRESS_NEEDS_SPACE ||
          (userData.lastEmotionAnalysis?.distressLevel ?? 0) > DISTRESS_NEGATIVE_SENTIMENT;

        // Get emotion filler phrases when emotion is strong (avoids speech→agents import)
        const emotionFillerPhrases =
          voiceEmotionForTiming &&
          (voiceEmotionForTiming.confidence ?? 0) > FILLER_EMOTION_MIN_CONFIDENCE &&
          (voiceEmotionForTiming.stressLevel ?? 0) > FILLER_EMOTION_MIN_CONFIDENCE
            ? getEmotionFillerPhrases(voiceEmotionForTiming.primary)
            : undefined;

        const filler = getContextAwareThinkingFiller(persona.id, {
          forDeadAirPrevention: true,
          isToolExecuting: activeToolNames.length > 0,
          toolName: firstActiveTool,
          isMemorySearch: memorySearchRef.pending,
          isHeavyTopic,
          emotionPrimary: voiceEmotionForTiming?.primary,
          emotionIntensity: voiceEmotionForTiming?.confidence,
          emotionFillerPhrases:
            emotionFillerPhrases && emotionFillerPhrases.length > 0
              ? emotionFillerPhrases
              : undefined,
        });

        currentSession.say(filler, { allowInterruptions: true });
        diag.filler('Spoke adaptive thinking filler', {
          personaId: persona.id,
          filler,
          elapsedMs: elapsed,
          adaptiveTimeoutMs: adaptiveTimeouts.fillerTimeoutMs,
          strategy: adaptiveTimeouts.strategy,
          context: {
            isToolExecuting: activeToolNames.length > 0,
            isMemorySearch: memorySearchRef.pending,
            isHeavyTopic,
          },
        });

        // Stop checking after filler
        if (fillerCheckInterval) {
          clearInterval(fillerCheckInterval);
          fillerCheckInterval = null;
        }
      }
    }, 200); // Check every 200ms for responsive filler injection

    // ================================================================
    // 🧠 UNIFIED INTELLIGENCE: Get context, correlations, proactive insights
    // This runs in parallel with turn processing for minimal latency impact
    // ================================================================
    const intelligencePromise = services.userId
      ? getUnifiedIntelligence({
          userId: services.userId,
          sessionId: services.sessionId,
          turnNumber,
          transcript: userText,
          voiceEmotion: ctx.voiceEmotion
            ? { emotion: ctx.voiceEmotion.primary, confidence: ctx.voiceEmotion.confidence }
            : undefined,
          detectedTopics: [], // Will be populated from analysis
        }).catch((err) => {
          diag.debug('Unified intelligence failed (non-fatal)', errorFields(err));
          return null;
        })
      : Promise.resolve(null);

    // ================================================================
    // 🧠 BTH Memory Retrieval (Phase 9), beside turn processing; none on a crisis line (skipsRecall)
    // ================================================================
    const recallsMemory = !!services.userId && !skipsRecall(services.sessionId, userText);
    const memoryRetrievalPromise = recallsMemory
      ? buildMemoryRetrievalContext({
          userText,
          analysis: {
            emotion: { primary: 'neutral', intensity: 0.5 }, // Will be updated after analysis
            intent: { primary: 'unknown' },
            topics: { detected: [] },
            state: {},
          },
          userData: { turnCount: turnNumber },
          services: {
            userId: services.userId,
            sessionId: services.sessionId,
          },
          persona: { identity: { id: persona.id } },
          userProfile: services.userProfile || undefined,
          surfacedMemoryIds: getSurfacedMemoryIds(services.sessionId),
        } as unknown as MemoryRetrievalBuilderInput).catch((err) => {
          diag.debug('Memory retrieval failed (non-fatal)', errorFields(err));
          return null;
        })
      : Promise.resolve(null);

    // Clear memory search flag when retrieval completes (for context-aware fillers)
    memoryRetrievalPromise.finally(() => {
      memorySearchRef.pending = false;
    });

    // Process the turn with adaptive hard timeout
    const result = await Promise.race([
      processTurn(turnContext),
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error('Turn processing hard timeout')),
          adaptiveTimeouts.hardTimeoutMs
        );
      }),
    ]).finally(() => {
      if (fillerCheckInterval) {
        clearInterval(fillerCheckInterval);
      }
      // Record turn latency for future adaptive calculations
      completeTurnProfile(services.sessionId, turnNumber, !timesReply);
    });
    const hold = turnHold(result.crisis, ctx); // crisis-turn-memory.ts

    // Get unified intelligence result (should be ready by now)
    const intelligence = await intelligencePromise;

    // Get memory retrieval result (should be ready by now)
    const memoryRetrievalResult = await memoryRetrievalPromise;

    // Mark memory retrieval complete for profiling
    markTurnCheckpoint(services.sessionId, turnNumber, 'memoryRetrievalComplete');

    // ================================================================
    // 🧠 BETTER THAN HUMAN: Inject retrieved memories into context
    // Memory injections are added with high priority so LLM can use them
    // ================================================================
    if (memoryRetrievalResult && memoryRetrievalResult.injections.length > 0) {
      // RETRIEVAL_FILTERED=on: memories join after processTurn's kept list, leftover budget only
      const turn = { userText, emotionalIntensity: result.emotional?.intensity };
      joinRetrieved(result.context, memoryRetrievalResult.injections, turn, result.crisis);

      diag.state('🧠 Memory retrieval injected', {
        memoriesRetrieved: memoryRetrievalResult.memoryContext?.memories.length || 0,
        hasProactive: memoryRetrievalResult.memoryContext?.hasProactiveSuggestion || false,
        totalMs: memoryRetrievalResult.memoryContext?.metrics.totalTimeMs || 0,
      });

      // ================================================================
      // ⏳ BTH: TEMPORAL INSIGHT - Cross-session memory reference
      // Trigger avatar micro-expression when surfacing temporal memories
      // ================================================================
      const hasTemporalMemory = memoryRetrievalResult.injections.some((inj) =>
        /remember|last (week|month|time)|ago|before|earlier/i.test(inj.content)
      );
      if (hasTemporalMemory) {
        const memoryContent = memoryRetrievalResult.injections[0]?.content || '';
        fireAndForget(async () => {
          await dispatchTemporalInsight(sendDataMessage, {
            memoryReference: memoryContent.slice(0, 100),
            intensity: 0.8,
          });
        }, 'bth-temporal-insight');
      }

      // ================================================================
      // 😄 BTH: INSIDE JOKE CALLBACK - Shared humor history detected
      // Trigger when memory retrieval surfaces humor, jokes, or fun moments
      // Enables avatar to show "insider" micro-expression (knowing smile)
      // ================================================================
      const hasSharedHumor = memoryRetrievalResult.injections.some((inj) =>
        /joke|laugh|funny|hilarious|humor|lol|haha|inside joke|remember when.*laugh/i.test(
          inj.content
        )
      );
      if (hasSharedHumor) {
        const humorContent =
          memoryRetrievalResult.injections.find((inj) =>
            /joke|laugh|funny|hilarious|humor/i.test(inj.content)
          )?.content || '';
        fireAndForget(async () => {
          await dispatchInsideJokeCallback(sendDataMessage, {
            memoryReference: humorContent.slice(0, 100),
            intensity: 0.8,
          });
          await dispatchMicroExpression('insider', sendDataMessage, 0.75);
          diag.state('😄 BTH: Inside joke callback triggered', {
            memoryHintLen: humorContent.length,
          });
        }, 'bth-inside-joke');
      }
    }

    // ================================================================
    // PERFORMANCE: Mark analysis complete, trigger speculative TTS
    // ================================================================
    markTurnCheckpoint(services.sessionId, turnNumber, 'analysisComplete');

    // Fire-and-forget: Speculative TTS pre-generation based on emotion/intent
    // This pre-warms the TTS cache with likely response starters
    if (result.emotional || result.analysis?.analysis?.intent) {
      void speculateTTS(services.sessionId, persona.id, {
        emotion: result.emotional?.primary,
        intent: result.analysis?.analysis?.intent?.primary,
        topic: result.analysis?.currentTopic,
        distressLevel: result.emotional?.distressLevel,
      }).catch((e) => {
        diag.debug('Speculative TTS failed (non-critical)', errorFields(e));
      });
    }

    // ================================================================
    // 🎭 "BETTER THAN HUMAN": Emotion Signal Dispatch
    // Sends emotional state to frontend for anticipation UI, concern detection,
    // micro-expressions, and Avatar Soul effects (pupil dilation, shimmer, etc.)
    // This is the CRITICAL bridge that enables the EQ system to work.
    // ================================================================
    if (result.emotional) {
      void dispatchEmotionEvents(
        {
          emotionalState: result.emotional,
          userId: services.userId || 'anonymous',
          personaId: persona.id,
          sessionId: services.sessionId,
        },
        sendDataMessage
      ).catch((e) => {
        diag.debug('Emotion dispatch failed (non-critical)', errorFields(e));
      });

      // ================================================================
      // 🎭 LUXO EXPRESSIONS: Send specific expression update to frontend
      // Maps detected emotion to one of 100 Luxo-style avatar expressions.
      // This enables richer, more nuanced avatar reactions than basic moods.
      // ================================================================
      void dispatchExpressionUpdate(
        {
          emotion: result.emotional.primary || 'neutral',
          intensity: result.emotional.intensity ?? 0.5,
        },
        sendDataMessage
      ).catch((e) => {
        diag.debug('Expression dispatch failed (non-critical)', errorFields(e));
      });

      // ================================================================
      // 🎉 BTH: SPONTANEOUS DELIGHT - User shares joy/achievement
      // Detect when user shares good news and trigger delight micro-expression
      // Uses context-aware detection to filter out sarcasm and third-person references
      // ================================================================
      const delightResult = detectUserDelightWithContext(userText, {
        sentiment:
          result.emotional.distressLevel > DISTRESS_NEGATIVE_SENTIMENT ? 'negative' : 'positive',
        intensity: result.emotional.intensity,
      });

      if (delightResult.detected && delightResult.confidence > DELIGHT_MIN_CONFIDENCE) {
        fireAndForget(async () => {
          await dispatchSpontaneousDelight(sendDataMessage, {
            trigger: delightResult.trigger || 'user_achievement',
            intensity: Math.min(delightResult.confidence, result.emotional.intensity ?? 0.8),
          });
          diag.state('🎉 BTH: Spontaneous delight triggered', {
            userTextLen: userText.length,
            emotionIntensity: result.emotional.intensity,
            confidence: delightResult.confidence,
          });
        }, 'bth-spontaneous-delight');
      } else if (delightResult.rejectionReason && delightResult.rejectionReason !== 'no_match') {
        // Log filtered false positives for debugging (helps tune patterns)
        diag.debug('🎉 BTH: Delight detection filtered', {
          userTextLen: userText.length,
          rejectionReason: delightResult.rejectionReason,
        });
      }

      // ================================================================
      // 💞 BTH: EMOTIONAL BOND DEEPEN - Gratitude or vulnerability shared
      // Relationship deepening through vulnerability/gratitude; never on a crisis turn
      // ================================================================
      const isGratitude = /thank(s| you)|grateful|appreciate/i.test(userText);
      const isVulnerable =
        result.emotional.distressLevel > 0.4 ||
        /i('m| am) (scared|afraid|worried|nervous|anxious)/i.test(userText);
      if (!hold.read && (isGratitude || isVulnerable)) {
        fireAndForget(async () => {
          if (await hold()) return;
          await dispatchEmotionalBondDeepen(sendDataMessage, {
            trigger: isGratitude ? 'gratitude_expressed' : 'vulnerability_shared',
            intensity: isVulnerable ? 0.85 : 0.7,
            relationshipContext: isGratitude ? 'gratitude' : 'vulnerability',
          });
          await dispatchMicroExpression('warmth_pulse', sendDataMessage, 0.75);
        }, 'bth-emotional-bond');
      }

      // ================================================================
      // 🤝 BTH: META-RELATIONSHIP MOMENT - User reflects on our relationship
      // Detect when user comments on their relationship with Ferni
      // e.g., "I appreciate how you listen", "Our conversations really help"
      // ================================================================
      if (detectMetaRelationship(userText)) {
        fireAndForget(async () => {
          await dispatchMetaRelationshipMoment(sendDataMessage, {
            relationshipContext: 'user_reflection',
            intensity: 0.85,
          });
          await dispatchMicroExpression('warmth_pulse', sendDataMessage, 0.8);
          diag.state('🤝 BTH: Meta-relationship moment triggered', {
            userTextLen: userText.length,
          });
        }, 'bth-meta-relationship');
      }

      // ================================================================
      // 🤔 BTH: VISIBLE VULNERABILITY - Ferni shows appropriate uncertainty
      // Triggered when user asks philosophical/existential questions or
      // complex life decisions where showing uncertainty is authentic.
      // This humanizes Ferni by not being artificially confident.
      // ================================================================
      const isPhilosophical =
        /meaning of life|purpose|why (do we|are we)|what (is|does) it mean|should i|how do i decide|hard choice|difficult decision/i.test(
          userText
        );
      const askingAdvice =
        /what (should|would) (i|you)|advice|recommend|suggest|think i should/i.test(userText);
      if (
        isPhilosophical ||
        (askingAdvice && result.emotional?.distressLevel > DISTRESS_VULNERABILITY_CHECK)
      ) {
        fireAndForget(async () => {
          await dispatchVisibleVulnerability(sendDataMessage, {
            vulnerabilityType: isPhilosophical ? 'uncertainty' : 'admission',
            intensity: isPhilosophical ? 0.75 : 0.6,
          });
          diag.state('🤔 BTH: Visible vulnerability triggered', {
            type: isPhilosophical ? 'philosophical_question' : 'advice_seeking',
            userTextLen: userText.length,
          });
        }, 'bth-visible-vulnerability');
      }

      // ================================================================
      // 🧠 BTH v4: EMOTIONAL MOMENTUM TRACKING
      // Track emotional trajectory across turns for intervention detection.
      // This enables "spiral-down" detection and proactive support.
      // ================================================================
      fireAndForget(async () => {
        const topics = result.analysis?.analysis?.topics?.detected || [];
        const distressLevel = result.emotional?.distressLevel ?? 0;
        const valence = distressLevel > DISTRESS_VALENCE_NEGATIVE ? -0.5 : 0.2;

        recordEmotionalMomentum(
          services.sessionId,
          result.emotional?.primary || 'neutral',
          valence,
          topics
        );

        // Check if intervention is needed (e.g., spiral-down detected)
        const intervention = checkEmotionalIntervention(services.sessionId);

        if (intervention?.shouldIntervene) {
          diag.state('🧠 BTH v4: Emotional intervention triggered', {
            trajectory: intervention.trajectory,
            guidance:
              typeof intervention.guidance === 'string' ? intervention.guidance.length : undefined,
          });
          // Dispatch to frontend for avatar adjustment
          await sendDataMessage('emotional_intervention', {
            trajectory: intervention.trajectory,
            shouldIntervene: true,
          });
        }
      }, 'bth-v4-emotional-momentum');

      // ================================================================
      // 🧠 BTH v4: PATTERN CONNECTOR - Record emotional observation
      // Track topic-emotion correlations for cross-session insights.
      // ================================================================
      fireAndForget(async () => {
        const topics = result.analysis?.analysis?.topics?.detected || [];
        const distressLevel = result.emotional?.distressLevel ?? 0;
        const valence = distressLevel > DISTRESS_VALENCE_NEGATIVE ? -0.5 : 0.2;

        if (topics.length > 0) {
          const patternConnector = getPatternConnector();
          patternConnector.recordObservation(services.userId || 'anonymous', {
            topics,
            emotion: result.emotional?.primary || 'neutral',
            valence,
            sessionId: services.sessionId,
          });
        }
      }, 'bth-v4-pattern-connector');
    }

    // ================================================================
    // 🧠 "BETTER THAN HUMAN": Holistic NLU Signal Dispatch
    // Sends holistic context (relationship, emotion, crisis) to frontend
    // for anticipatory avatar expressions BEFORE the LLM responds.
    // This enables the avatar to show warmth when family is mentioned,
    // concern when stress is detected, and crisis mode instantly.
    // ================================================================
    if (result.semanticRouting?.holisticContext) {
      void dispatchHolisticEvents(
        {
          holisticContext: result.semanticRouting.holisticContext,
          userId: services.userId || 'anonymous',
          personaId: persona.id,
          sessionId: services.sessionId,
        },
        sendDataMessage
      ).catch((e) => {
        diag.debug('Holistic dispatch failed (non-critical)', errorFields(e));
      });
    }

    // ================================================================
    // 🎭 "BETTER THAN HUMAN": Voice Prosody → Concern Detection
    // This bridges voice prosody analysis with the concern detection engine,
    // enabling detection of distress signals that text alone would miss:
    // - Voice strain, tremor, pitch instability
    // - Speech rate changes, pause irregularity
    // - Energy level drops
    // ================================================================
    const { voiceEmotion } = userData as UserData;
    // ================================================================
    // "BETTER THAN HUMAN" - Anticipatory Distress Detection
    // This flag is set by audio-processor.ts when real-time prosody
    // analysis detects falling pitch + high energy variance DURING speech.
    // This enables us to respond with care BEFORE the user even finishes.
    // ================================================================
    const { anticipatedDistress } = userData as UserData & { anticipatedDistress?: boolean };

    if (voiceEmotion?.prosody || anticipatedDistress) {
      fireAndForget(async () => {
        const concernEngine = getConcernDetectionEngine(services.sessionId);
        const prosodySignals = voiceEmotion?.prosody
          ? mapProsodyToConcernSignals(voiceEmotion.prosody)
          : undefined;

        // Boost concern analysis if anticipatedDistress was triggered
        // This is the "reading the future" capability - we detected distress
        // from prosody BEFORE the full utterance completed
        const anticipatoryBoost = anticipatedDistress ? 0.2 : 0;

        // Analyze with prosody data (if available)
        const concernState = concernEngine.analyze(userText, {
          turnCount: turnNumber,
          userEmotion: result.emotional?.primary,
          prosody: prosodySignals,
          currentTopic: result.analysis?.currentTopic,
          // Add anticipatory boost as context (prosody signals will be weighted higher)
        });

        // Apply anticipatory boost to concern score
        const boostedScore = Math.min(1, concernState.score + anticipatoryBoost);
        // Elevate from 'none' or 'mild' to 'moderate' if anticipation detected distress
        const effectiveLevel =
          anticipatedDistress &&
          (concernState.level === 'none' || concernState.level === 'mild') &&
          boostedScore > ANTICIPATORY_DISTRESS_BOOST
            ? 'moderate'
            : concernState.level;

        // If elevated concern detected (using effectiveLevel which factors in anticipation)
        if (effectiveLevel === 'elevated' || effectiveLevel === 'moderate') {
          // Build voice signals description
          const prosodySignalsList = concernState.activeSignals
            .filter((s) => s.source === 'prosody')
            .map((s) => s.indicator);
          const anticipatorySignal = anticipatedDistress ? 'anticipatory voice distress' : null;
          const allSignals = anticipatorySignal
            ? [anticipatorySignal, ...prosodySignalsList]
            : prosodySignalsList;

          result.context.injections.push({
            category: 'concern_detected',
            content: `[VOICE CONCERN SIGNALS DETECTED]
Concern level: ${effectiveLevel} (${(boostedScore * 100).toFixed(0)}%)${anticipatedDistress ? ' [ANTICIPATED DURING SPEECH]' : ''}
Primary concern type: ${concernState.primaryConcern || 'general distress'}
Recommended approach: ${concernState.recommendedApproach}

${concernState.responseGuidance}

Voice signals detected: ${allSignals.join(', ') || 'subtle vocal cues'}`,
            priority: anticipatedDistress ? 90 : 88, // Higher priority if anticipated
          });

          diag.state('🔊 Voice concern signals detected', {
            level: effectiveLevel,
            score: boostedScore.toFixed(2),
            primaryConcern: concernState.primaryConcern,
            approach: concernState.recommendedApproach,
            voiceSignals: prosodySignalsList.length,
            anticipatedDistress,
          });

          // ================================================================
          // 🛡️ BTH: PROTECTIVE INSTINCT - Voice-text mismatch detected
          // Trigger avatar micro-expression when sensing hidden distress
          // ================================================================
          void dispatchProtectiveInstinct(sendDataMessage, {
            mismatchType: concernState.primaryConcern || 'voice_distress',
            voiceEmotion: prosodySignalsList[0],
            intensity: boostedScore,
          });
          void dispatchMicroExpression(
            'protective',
            sendDataMessage,
            MICRO_EXPRESSION_INTENSITIES.protective
          );

          // ================================================================
          // 🧘 BTH: SOMATIC PRESENCE - Physical grounding when needed
          // Combine late night time context with detected distress to
          // offer embodied presence ("let's take a breath together")
          // ================================================================
          const somaticTimeContext = getTimeContext();
          if (
            somaticTimeContext === 'late_night' ||
            boostedScore > SOMATIC_STEADY_PRESENCE_THRESHOLD
          ) {
            void dispatchSomaticPresence(sendDataMessage, {
              somaticType: somaticTimeContext === 'late_night' ? 'breathing' : 'grounding',
              intensity: boostedScore,
            });
            void dispatchMicroExpression('steady_presence', sendDataMessage, 0.85);
            diag.state('🧘 BTH: Somatic presence triggered', {
              timeContext: somaticTimeContext,
              distressScore: boostedScore.toFixed(2),
            });
          }
        }
      }, 'concern-detection-with-prosody');

      // Reset anticipatedDistress after use (it's per-turn)
      if (anticipatedDistress) {
        (userData as UserData & { anticipatedDistress?: boolean }).anticipatedDistress = false;
      }
    }

    // ================================================================
    // 💾 REDIS CACHE: Emotional State & Voice Biomarkers
    // Cache real-time emotional state for outreach timing intelligence
    // and cross-system awareness (e.g., don't send check-in during crisis)
    // ================================================================
    if (services.userId && (voiceEmotion || result.emotional)) {
      fireAndForget(async () => {
        const redis = getRedisCache();

        // Cache emotional state (text + voice combined)
        const emotionalState = {
          primary: result.emotional?.primary || voiceEmotion?.primary || 'neutral',
          intensity: result.emotional?.intensity || voiceEmotion?.confidence || 0.5,
          confidence: voiceEmotion?.confidence || 0.5,
          timestamp: new Date().toISOString(),
        };
        await redis.setEmotionalState(services.userId!, emotionalState);

        // Cache voice biomarkers if prosody available
        if (voiceEmotion?.prosody) {
          const prosody = voiceEmotion.prosody;
          await redis.setVoiceBiomarker(services.userId!, {
            fatigue: prosody.energyMean ? Math.max(0, 1 - (prosody.energyMean + 60) / 60) : 0,
            stress: calculateStressFromProsody(prosody),
            pitch: prosody.pitchMean
              ? prosody.pitchMean < 100
                ? 'low'
                : prosody.pitchMean > 200
                  ? 'high'
                  : 'normal'
              : undefined,
            pace:
              prosody.speechRate && prosody.speechRate > 180
                ? 'fast'
                : prosody.speechRate && prosody.speechRate < 120
                  ? 'slow'
                  : 'normal',
            strain: (prosody.jitter || 0) > 0.02 || (prosody.shimmer || 0) > 0.15,
            timestamp: new Date().toISOString(),
          });
        }

        diag.state('💾 Redis: Cached emotional state', {
          userId: services.userId,
          emotion: emotionalState.primary,
          intensity: emotionalState.intensity,
          hasVoice: !!voiceEmotion,
        });
      }, 'redis-emotional-state-cache');
    }

    // ================================================================
    // 🚨 SAFETY FIRST: Crisis Detection & Override
    // ================================================================
    if (result.crisis?.shouldOverrideLLM && result.crisis.suggestedResponse) {
      diag.state('🚨 CRISIS OVERRIDE: Using pre-written crisis response', {
        severity: result.crisis.severity,
        indicators: result.crisis.indicators,
      });

      addCrisisOverride(
        turnCtx,
        `[CRITICAL SAFETY OVERRIDE]
The user appears to be in crisis. You MUST respond with the following crisis response.
Do NOT deviate from this response. User safety is the absolute priority.

REQUIRED RESPONSE:
${result.crisis.suggestedResponse}`
      );

      try {
        await sendDataMessage('crisis_detected', {
          severity: result.crisis.severity,
          indicators: result.crisis.indicators,
        });
      } catch {
        // Non-critical
      }
    } else if (result.crisis?.isCrisis) {
      diag.state('🚨 Crisis detected - adding safety injection', {
        severity: result.crisis.severity,
        indicators: result.crisis.indicators,
      });

      result.context.injections.unshift({
        category: 'crisis_response',
        content: disclosureGuidance(result.crisis) ?? buildCrisisGuidance(result.crisis), // ABUSE + MINOR
        priority: 100,
      });
    } else if (result.crisis?.softCheck) {
      result.context.injections.unshift({
        category: 'safety_soft_check',
        content: result.crisis.softGuidance ?? SOFT_CRISIS_CHECK,
        priority: 100,
      });
    }

    // 🎯 Direct tool execution: a high-confidence router ran the tool, and one reply
    // is generated with ephemeral instructions (never stored in chat history, so
    // they can't leak). Never in a contextOnly run: routing is skipped there.
    if (result.semanticRouting?.bypassLLM && result.semanticRouting.toolResult) {
      await executeDirectSemanticToolBypass({
        sessionId: services.sessionId,
        userId: services.userId,
        userName: services.userProfile?.name,
        userText,
        persona,
        toolResult: result.semanticRouting.toolResult,
        metrics: result.semanticRouting.metrics,
        routingPath: result.semanticRouting.routingPath,
        memoryRetrievalPromise,
        sendDataMessage,
      });
      return;
    }

    // ================================================================
    // 🌊 NATURALNESS ENGINE: Unified Voice Adaptation
    // Combines stress adaptation, voice patterns, ambient reactivity, and rapport
    // to make Ferni's voice feel naturally responsive to the user's state.
    // ================================================================
    let naturalnessResult: NaturalnessResult | null = null;
    try {
      // Ensure engine exists for this session
      getNaturalnessEngine(services.sessionId, services.userId || 'anonymous');

      // Build naturalness input from turn data
      const naturalnessInput = buildNaturalnessInput({
        sessionId: services.sessionId,
        userId: services.userId || 'anonymous',
        turnNumber,
        userText,
        voiceEmotion: voiceEmotion as {
          primary?: string;
          confidence?: number;
          prosody?: ProsodyFeatures;
        },
        emotionalResult: result.emotional,
        userData: {
          speechRateWPM: userData.speechRateWPM,
          pauseBeforeMs: userData.pauseBeforeMs,
        },
        userAskedQuestion:
          result.analysis?.analysis?.intent?.primary === 'asking_question' ||
          result.analysis?.analysis?.intent?.primary === 'seeking_clarification',
      });

      // Process through unified naturalness engine
      naturalnessResult = processNaturalnessTurn(services.sessionId, naturalnessInput);

      // Add context injections from naturalness systems
      if (naturalnessResult.contextInjections.length > 0) {
        for (const injection of naturalnessResult.contextInjections) {
          if (injection.shouldInject) {
            result.context.injections.push({
              category: 'naturalness',
              content: `[VOICE NATURALNESS - ${injection.source.toUpperCase()}]\n${injection.context}`,
              priority: 70 + injection.priority, // Base priority 70, boosted by injection priority
            });
          }
        }
      }

      if (naturalnessResult.activeSystems.length > 0) {
        diag.state('🌊 Naturalness adjustments applied', {
          activeSystems: naturalnessResult.activeSystems,
          speedMultiplier: naturalnessResult.ttsAdjustments.speedMultiplier.toFixed(2),
          rapportLevel: naturalnessResult.rapportLevel,
          reasons: naturalnessResult.ttsAdjustments.reasons,
        });
      }

      // Handle verbal acknowledgment (e.g., "I notice it's a bit noisy there...")
      if (naturalnessResult.acknowledgment && currentSession) {
        // Speak acknowledgment before main response
        const { coordinatedSay } = await import('../../speech/coordination/index.js');
        coordinatedSay(services.sessionId, naturalnessResult.acknowledgment.phrase, {
          allowInterruptions: true,
        });

        diag.info('🌊 Naturalness acknowledgment spoken', {
          phrase: naturalnessResult.acknowledgment.phrase,
          source: naturalnessResult.acknowledgment.source,
        });
      }
    } catch (naturalnessError) {
      // Non-critical - continue without naturalness adjustments
      diag.debug('Naturalness engine error (non-critical)', errorFields(naturalnessError));
    }

    // ================================================================
    // 🎤 BTH v4: VOICE BIOMARKER PIPELINE
    // Analyze voice features to detect stress, fatigue, anxiety, etc.
    // Enables proactive interventions like breathing exercises.
    // Uses userData.voiceBiomarkers (from audio-processor) when available,
    // else runs pipeline via mapProsodyToVoiceFeatures for Cartesia path.
    // ================================================================
    const voiceEmotionData = voiceEmotion as { prosody?: ProsodyFeatures } | undefined;
    const userVoiceBiomarkers = (userData as UserData).voiceBiomarkers;
    if (userVoiceBiomarkers || voiceEmotionData?.prosody) {
      fireAndForget(async () => {
        try {
          let biomarkerResult: Awaited<ReturnType<typeof analyzeVoiceAndIntervene>>;
          if (userVoiceBiomarkers) {
            // Use pre-computed biomarkers from audio-processor (Cartesia path)
            const pipeline = getVoiceBiomarkerPipeline();
            const intervention = pipeline.getIntervention(userVoiceBiomarkers);
            biomarkerResult = {
              state: {
                primaryState: userVoiceBiomarkers.primary,
                stressLevel: userVoiceBiomarkers.stressLevel,
                energyLevel: userVoiceBiomarkers.energyLevel,
                biomarkers: userVoiceBiomarkers.biomarkers,
              },
              intervention,
              contextInjection: pipeline.buildContextInjection(userVoiceBiomarkers),
            };
          } else {
            // Fallback: run pipeline (e.g. Higgs path, or race where audio-processor hasn't finished)
            const voiceFeatures = mapProsodyToVoiceFeatures(voiceEmotionData!.prosody!);
            biomarkerResult = voiceFeatures ? await analyzeVoiceAndIntervene(voiceFeatures) : null;
          }

          if (biomarkerResult) {
            const { state } = biomarkerResult;
            const stressLevel = state.stressLevel;
            const fatigueLevel =
              state.biomarkers?.find((b) => b.type === 'fatigue')?.confidence ?? 0;
            const anxietyLevel =
              state.biomarkers?.find((b) => b.type === 'anxiety')?.confidence ?? 0;

            diag.info(
              `🧬 Voice biomarkers extracted: stress=${stressLevel.toFixed(2)}, fatigue=${fatigueLevel.toFixed(2)}, anxiety=${anxietyLevel.toFixed(2)}`
            );

            diag.state('🎤 BTH v4: Voice biomarkers analyzed', {
              primaryState: state.primaryState,
              stressLevel: state.stressLevel,
              energyLevel: state.energyLevel,
              interventionType: biomarkerResult.intervention.type,
            });

            // Send to frontend for avatar/UI adjustments
            await sendDataMessage('voice_biomarkers', {
              state: state.primaryState,
              stressLevel: state.stressLevel,
              energyLevel: state.energyLevel,
              biomarkers: state.biomarkers,
            });

            // If intervention is recommended, inject context
            if (biomarkerResult.intervention.type !== 'none' && biomarkerResult.contextInjection) {
              result.context.injections.push({
                category: 'voice_biomarker',
                content: biomarkerResult.contextInjection,
                priority: 75, // High priority for voice-based interventions
              });

              diag.info('🎤 BTH v4: Voice intervention recommended', {
                type: biomarkerResult.intervention.type,
                urgency: biomarkerResult.intervention.urgency,
              });
            }
          }
        } catch (biomarkerError) {
          diag.debug('Voice biomarker analysis failed (non-critical)', errorFields(biomarkerError));
        }
      }, 'bth-v4-voice-biomarkers');
    }

    // ================================================================
    // 5C: AUDIO-NATIVE CONTEXT FOR LLM (our pipeline, better than Gemini Live)
    // Inject structured [AUDIO ANALYSIS] so the LLM "hears" the user via our STT + prosody
    // + biomarkers. We do NOT send raw audio to Gemini; we keep our own TTS.
    // ================================================================
    const ud = userData as UserData;
    const audioNativeBlock = buildAudioNativeContextForLLM({
      higgsBiomarkers: null,
      voiceEmotion: ud.voiceEmotion ?? ctx.voiceEmotion ?? null,
      voiceBiomarkers: ud.voiceBiomarkers ?? null,
      audioEmbeddingSummary: ud.audioEmbedding
        ? summarizeAudioEmbedding(ud.audioEmbedding as AudioEmbeddingResult)
        : null,
    });
    if (audioNativeBlock) {
      result.context.injections.push({
        category: 'audio_native',
        content: audioNativeBlock,
        priority: 78, // High: just below critical safety, so LLM gets voice context
      });
    }

    // ================================================================
    // PERFORMANCE: Mark context building start
    // Context building includes: feedback, trust, personality, extensibility
    // ================================================================
    markTurnCheckpoint(services.sessionId, turnNumber, 'contextBuildStart');

    // ================================================================
    // 📊 CONTEXTUAL FEEDBACK INJECTION
    // Inject recent feedback context so agent can naturally adjust its style
    // ================================================================
    try {
      const { buildFeedbackContext } =
        await import('../../intelligence/context-builders/feedback-context.js');

      const feedbackContext = await buildFeedbackContext(services.userId || '', services.sessionId);

      if (feedbackContext.context && feedbackContext.summary.needsAdjustment) {
        result.context.injections.push({
          category: 'feedback',
          content: feedbackContext.context,
          priority: 55, // After core context (40-50), before personality (60+)
        });

        diag.state('📊 Feedback context injected', {
          lastReaction: feedbackContext.summary.lastReaction,
          adjustmentType: feedbackContext.summary.adjustmentType,
          recentCount: feedbackContext.summary.recentCount,
        });
      }
    } catch (feedbackError) {
      // Non-critical - continue without feedback context
      diag.debug('Feedback context error (non-critical)', errorFields(feedbackError));
    }

    // ================================================================
    // 🤝 TRUST CONTEXT MONITORING
    // Track trust signals for monitoring, learning, and frontend events
    // NOTE: Post-response validation is architecturally difficult with streaming.
    // Instead, we emit events and log for monitoring/improvement.
    // ================================================================
    if (result.trustContext) {
      const { hasEmotionalMismatch, topicsToAvoid, hasGrowthReflection, hasCelebration } =
        result.trustContext;

      // Log for monitoring and ML training data
      if (hasEmotionalMismatch || hasGrowthReflection || hasCelebration) {
        diag.info('🤝 Trust signals detected', {
          hasEmotionalMismatch,
          hasGrowthReflection,
          hasCelebration,
          topicsToAvoidCount: topicsToAvoid.length,
        });
      }

      // Emit trust signals to frontend for avatar/UI adaptation
      // Frontend can use these to adjust avatar expressions, show subtle cues, etc.
      if (hasEmotionalMismatch) {
        void sendDataMessage('trust_signal', {
          type: 'emotional_mismatch_detected',
          // Frontend should show extra attentive/concerned expression
          avatarHint: 'attentive',
        }).catch((e) => {
          diag.debug('Trust signal send failed (non-critical)', {
            ...errorFields(e),
            type: 'emotional_mismatch',
          });
        });
      }

      if (hasGrowthReflection) {
        void sendDataMessage('trust_signal', {
          type: 'growth_reflection_available',
          // Frontend might show a subtle "remembering" indicator
          avatarHint: 'thoughtful',
        }).catch((e) => {
          diag.debug('Trust signal send failed (non-critical)', {
            ...errorFields(e),
            type: 'growth_reflection',
          });
        });
      }

      if (hasCelebration) {
        void sendDataMessage('trust_signal', {
          type: 'celebration_opportunity',
          // Frontend can prepare celebration animation
          avatarHint: 'joyful',
        }).catch((e) => {
          diag.debug('Trust signal send failed (non-critical)', {
            ...errorFields(e),
            type: 'celebration',
          });
        });
      }

      // 💭 PROACTIVE OUTREACH - "Thinking of You" notifications
      // Send to frontend to show proactive outreach UI notification
      const { hasProactiveOutreach, proactiveOutreach } = result.trustContext;
      if (hasProactiveOutreach && proactiveOutreach) {
        void sendDataMessage(
          'proactive_outreach',
          buildProactiveOutreachPayload(proactiveOutreach, persona)
        ).catch((e) => {
          diag.debug('Proactive outreach send failed (non-critical)', errorFields(e));
        });

        diag.info('💭 Proactive outreach sent to frontend', {
          type: proactiveOutreach.type,
          personaId: persona.id,
        });
      }

      // Store in userData for potential use in response quality tracking
      (userData as Record<string, unknown>).lastTrustContext = result.trustContext;
    }

    // ================================================================
    // 🎭 PERSONALITY SYSTEM INTEGRATION (START EARLY - NON-BLOCKING)
    // Start personality processing immediately, await later before inject.
    // This saves ~20-50ms by running in parallel with session state updates.
    // ================================================================
    const personalityCtx: PersonalityContext = {
      sessionId: services.sessionId,
      userId: services.userId ?? null,
      personaId: persona.id,
      turnCount: userData.turnCount || 1,
      userText,
      userData,
      voiceEmotion: ctx.voiceEmotion,
      emotionalResult: result.emotional,
      humanizingResult: result.context.humanizingResult as PersonalityContext['humanizingResult'],
      analysisResult: result.analysis?.analysis,
      injections: result.context.injections,
      sessionStateManager,
    };

    // START personality processing (don't await yet)
    const personalityPromise = processPersonality(personalityCtx);

    // ================================================================
    // UPDATE SESSION STATE MANAGER (runs in parallel with personality)
    // These are fast sync operations that don't depend on personality result
    // ================================================================
    if (sessionStateManager) {
      sessionStateManager.incrementTurn();
      sessionStateManager.setLastUserMessage(userText);

      if (result.emotional) {
        sessionStateManager.setEmotionAnalysis({
          primary: result.emotional.primary,
          intensity: result.emotional.intensity,
          distressLevel: result.emotional.distressLevel,
        });

        // Propagate emotion to userData for cache-aware TTS lookup
        // This enables emotion-keyed TTS caching in tts-wrapper.ts
        (userData as Record<string, unknown>).currentEmotion = result.emotional.primary;
      }

      if (result.analysis?.currentTopic) {
        sessionStateManager.setTopic(result.analysis.currentTopic);
      }

      const hrRelationship = result.context.humanizingResult?.relationship as
        { stage?: string } | undefined;
      if (hrRelationship?.stage) {
        sessionStateManager.setRelationshipStage(
          hrRelationship.stage as 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor'
        );
      }

      const hrMood = result.context.humanizingResult?.mood as { state?: string } | undefined;
      if (hrMood?.state) {
        type MoodState =
          | 'energized'
          | 'reflective'
          | 'playful'
          | 'grounded'
          | 'tired_but_present'
          | 'philosophical'
          | 'nostalgic';
        sessionStateManager.setMood(hrMood.state as MoodState);
      }

      const themeMentions = result.context.injections
        ?.filter((i) => i.category === 'memory' || i.category === 'continuity')
        .map((i) => i.content)
        .join(' ');
      if (themeMentions) {
        sessionStateManager.recordThemesMentioned(themeMentions);
      }
    }

    // ================================================================
    // AWAIT PERSONALITY RESULT (needed before context injection)
    // ================================================================
    const personalityResult = await personalityPromise;

    if (personalityResult.shouldInject && personalityResult.injectionContent) {
      result.context.injections.push({
        category: 'personality',
        content: personalityResult.injectionContent,
        priority: 75,
      });
    }

    // Handle behavior event from personality system
    if (personalityResult.behaviorEvent) {
      const behaviorEventContent = JSON.stringify({
        event: personalityResult.behaviorEvent.event,
        data: personalityResult.behaviorEvent.data,
        suggestedResponse: personalityResult.behaviorEvent.suggestedResponse,
        source: 'personality_noticing',
      });

      turnCtx.addMessage({
        role: 'system',
        content:
          `[INTERNAL GUIDANCE - DO NOT SPEAK THIS]\nBehavior event detected:\n${behaviorEventContent}\n\n` +
          `You may call behavior functions in response to this event.`,
      });
    }

    // ================================================================
    // PERFORMANCE: Mark context building complete
    // ================================================================
    // Note: Live superhuman injections are handled by the turn-processor pipeline
    // via src/agents/processors/live-superhuman-injections.ts which runs in Tier 2
    markTurnCheckpoint(services.sessionId, turnNumber, 'contextBuildComplete');

    // ================================================================
    // 🧠 UNIFIED INTELLIGENCE: Inject proactive insight if ready (turn 1, every 3rd turn).
    // A commitment follow-up must pass commitment-follow-up-gate.ts first.
    // ================================================================
    const insight = services.userId
      ? await followUpGate.surfaceProactiveInsight({
          userId: services.userId,
          sessionId: services.sessionId,
          turnNumber,
          insight: intelligence?.insightToSurface,
          crisis: result.crisis,
          distressLevel: result.emotional?.distressLevel,
        })
      : null;
    if (insight && services.userId) {
      turnCtx.addMessage({ role: 'system', content: followUpGate.promptFor(insight) });
      markProactiveInsightSurfaced(services.userId, insight.id);
      void followUpGate.noteFollowUpInjected(services.userId, insight.id);
      diag.session('💡 Proactive insight injected', {
        category: insight.category,
        moment: turnNumber === 1 ? 'session_start' : 'natural_pause',
        turnNumber,
        userId: services.userId,
      });
    }

    // ================================================================
    // 🧠 UNIFIED INTELLIGENCE: Inject cross-domain correlations
    // Surfaces patterns that humans wouldn't notice (e.g., sleep → mood)
    // ================================================================
    if (intelligence?.correlations?.length && services.userId) {
      const highConfidenceCorrelations = intelligence.correlations.filter(
        (c) => c.confidence === 'confirmed' || c.confidence === 'likely'
      );
      if (highConfidenceCorrelations.length > 0) {
        const correlationContext = highConfidenceCorrelations
          .slice(0, 2)
          .map((c) => `• ${c.insight}${c.suggestion ? ` (Consider: ${c.suggestion})` : ''}`)
          .join('\n');
        turnCtx.addMessage({
          role: 'system',
          content: `[CROSS-DOMAIN PATTERNS - Better Than Human insights]\nYou notice patterns they can't see. Surface these gently with "I've noticed...":\n${correlationContext}`,
        });
        diag.session('🔗 Cross-domain correlations injected', {
          count: highConfidenceCorrelations.length,
          userId: services.userId,
        });

        // ================================================================
        // 🔮 BTH: SUPERHUMAN OBSERVATION - Pattern surfacing
        // Trigger avatar micro-expression when surfacing cross-session patterns
        // ================================================================
        const topCorrelation = highConfidenceCorrelations[0];
        fireAndForget(async () => {
          await dispatchSuperhumanObservation(sendDataMessage, {
            observationType: 'correlation',
            observationContent: topCorrelation.insight,
            intensity: topCorrelation.confidence === 'confirmed' ? 0.9 : 0.75,
          });
        }, 'bth-superhuman-observation');
      }
    }

    // ================================================================
    // 📝 CONTEXT PRUNING: Prevent session decay from long conversations
    // Research (Jan 2026) shows that large context degrades Gemini's
    // function calling. Prune while preserving priming and recent turns.
    // ================================================================
    // NOTE: Context pruning is handled at the session level in session-state.ts
    // where we have access to the conversation history array. LiveKit's ChatContext
    // doesn't expose messages directly, so pruning must happen before messages
    // are added to the context, tracked via SessionStateManager.
    // The pruning logic is available via shouldPruneContext() and pruneConversationContext()
    // from conversation-priming.ts - see registerReliabilityServices() in DI setup.
    //
    // For session health monitoring, we track turn count and tool call outcomes
    // which inform when a context refresh (re-priming) should occur.
    if (turnNumber > 0 && turnNumber % 10 === 0) {
      // Log session health periodically for observability
      const { getSessionHealth } = await import('../shared/session-health-monitor.js');
      const health = getSessionHealth(services.sessionId);
      if (health) {
        diag.state('🏥 Periodic session health check', {
          turnCount: health.turnCount,
          lastToolCallTurn: health.lastToolCallTurn,
          consecutiveLeakages: health.consecutiveLeakages,
          shouldRefresh: health.shouldRefresh,
          refreshReason: health.refreshReason,
        });
      }
    }

    // Inject context into LLM (with role: 'user')
    // Note: FTIS V2 tool results are now handled in the semantic routing section above
    // using generateReplyBySessionId with ephemeral instructions (cleaner architecture)
    injectTurnContext(turnCtx, result, { sessionId: services.sessionId, turnNumber });

    // Mark LLM start (LLM inference happens after this point)
    markTurnCheckpoint(services.sessionId, turnNumber, 'llmStart');

    // ================================================================
    // EXTENSIBILITY HOOKS
    // ================================================================
    try {
      const { onBeforeResponse } =
        await import('../../personas/bundles/extensibility-integration.js');
      const beforeResponsePrompt = await onBeforeResponse({
        personaId: persona.id,
        userId: services.userId,
        sessionId: services.sessionId,
      });

      if (beforeResponsePrompt) {
        turnCtx.addMessage({
          role: 'system',
          content: `[INTERNAL GUIDANCE - DO NOT SPEAK THIS]\n${beforeResponsePrompt}`,
        });
      }

      if (userData.extensibilitySessionPrompt && (userData.turnCount ?? 0) <= 1) {
        turnCtx.addMessage({
          role: 'system',
          content: `[INTERNAL CONTEXT - DO NOT SPEAK THIS]\n${userData.extensibilitySessionPrompt}`,
        });
      }

      // ================================================================
      // PRE-SESSION BRIEFING (Turn 0 only)
      // Contains temporal awareness, cultural context, returning user context
      // ================================================================
      if (userData.preSessionBriefing && (userData.turnCount ?? 0) === 0) {
        logger.info(
          { briefingLength: userData.preSessionBriefing.length },
          '📋 Pre-session briefing injected into turn 0 context'
        );
        turnCtx.addMessage({
          role: 'system',
          content: `[INTERNAL BRIEFING - DO NOT SPEAK THIS]\n${userData.preSessionBriefing}`,
        });
      }

      // ================================================================
      // GREETING AWARENESS (Turn 0 only)
      // CRITICAL: The LLM needs to know what greeting was already spoken
      // Without this, Ferni will re-introduce himself or repeat the greeting
      // ================================================================
      if (userData.greetingText && !userData.greetingInjected && (userData.turnCount ?? 0) === 0) {
        // Strip SSML tags for cleaner context (LLM doesn't need to see <break> tags)
        const cleanGreeting = userData.greetingText
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim();

        logger.info(
          { greetingLen: cleanGreeting.length },
          '🎤 Greeting context injected - LLM now knows what it said'
        );

        // FIX: Add greeting as actual assistant message in chat history
        // This ensures the LLM sees it as its own prior turn, not just a hint
        // The message is prefixed with [ALREADY_SPOKEN] which the TTS sanitizer will filter
        turnCtx.addMessage({
          role: 'assistant',
          content: `[ALREADY_SPOKEN] ${cleanGreeting}`,
        });

        // Also add explicit guidance to NOT repeat the greeting
        turnCtx.addMessage({
          role: 'system',
          content: `[CRITICAL] You already spoke the greeting above. Do NOT:
- Say hello again
- Re-introduce yourself
- Repeat any part of your opening
Just respond naturally to what the user said.`,
        });

        // Mark as injected so we don't repeat on subsequent turns
        userData.greetingInjected = true;
      }

      // ================================================================
      // BETTER THAN HUMAN: Calendar Awareness (injected if available)
      // This is fetched async at session start - may arrive after first turn
      // ================================================================
      if (userData.calendarAwareness && (userData.turnCount ?? 0) <= 1) {
        logger.info(
          { turnCount: userData.turnCount ?? 0, calendarAwareness: userData.calendarAwareness },
          '📅 BETTER THAN HUMAN - Calendar awareness injected into turn context'
        );
        turnCtx.addMessage({
          role: 'system',
          content: `[CALENDAR AWARENESS - DO NOT ANNOUNCE THIS]\n${userData.calendarAwareness}\n\nUse this naturally - mention upcoming meetings or just-ended meetings if relevant to the conversation.`,
        });
      } else if ((userData.turnCount ?? 0) === 0) {
        logger.debug(
          '📅 No calendar awareness available for turn 0 (calendar not connected or still loading)'
        );
      }

      // ================================================================
      // BETTER THAN HUMAN: Real-time Ambient Calendar Check
      // On every turn, check if there's an urgent calendar event
      // (meeting in next 10 minutes, just ended, etc.)
      // ================================================================
      try {
        if (services.userId) {
          const {
            getAmbientCalendarContext,
            shouldInterruptForCalendar,
            generateAmbientContextInjection,
          } = await import('../../services/calendar/ambient-calendar-awareness.js');

          const ambientContext = await getAmbientCalendarContext(services.userId);

          if (shouldInterruptForCalendar(ambientContext)) {
            const urgentContextText = generateAmbientContextInjection(ambientContext);
            if (urgentContextText) {
              logger.info(
                { userId: services.userId, turnCount: userData.turnCount ?? 0 },
                '📅 URGENT: Calendar interrupt injected (meeting very soon)'
              );
              turnCtx.addMessage({
                role: 'system',
                content: `[URGENT CALENDAR CONTEXT - MENTION THIS NATURALLY]\n${urgentContextText}\n\nNaturally acknowledge this in your response. For example: "By the way, looks like you have [meeting] coming up in a few minutes - should we wrap up?"`,
              });
            }
          }
        }
      } catch (calendarErr) {
        logger.debug(errorFields(calendarErr), '📅 Calendar ambient check failed (non-fatal)');
      }
    } catch (extHookErr) {
      logger.warn(errorFields(extHookErr), 'Extensibility hook failed (non-fatal)');
    }

    // ================================================================
    // PHONE COLLECTION (Human-First 2FA)
    // ================================================================
    try {
      const { getResponseModification } =
        await import('../../services/trust-and-identity/voice-agent-integration.js');
      const phoneAskMod = getResponseModification(services.sessionId);

      if (phoneAskMod.injectPhoneAsk && phoneAskMod.script) {
        turnCtx.addMessage({
          role: 'system',
          content: `[INTERNAL GUIDANCE - DO NOT SPEAK THIS]
This is a perfect emotional moment to naturally ask for their phone number.
Moment type: ${phoneAskMod.momentType}
Emotional tone: ${phoneAskMod.tone}

SUGGESTED ASK (incorporate naturally): "${phoneAskMod.script}"

IMPORTANT:
- Frame this as wanting to follow up/check in, NOT data collection
- Make it feel like YOU want to stay connected, not that you NEED their info
- If they decline, accept gracefully and move on
- Don't repeat if already asked this session`,
        });
      }
    } catch {
      // Non-critical
    }

    // ================================================================
    // EVENT DISPATCH (Celebration, Mood, Emotion, Behavior)
    // ================================================================
    const celebrations = getCelebrationEvents(result);
    if (celebrations.length > 0) {
      await sendCelebrationEvents({
        injections: celebrations,
        room,
        sessionId: services.sessionId,
      });
    }

    const eventCtx: EventDispatchContext = {
      userId: services.userId ?? null,
      personaId: persona.id,
      sessionId: services.sessionId,
      turnCount: userData.turnCount ?? 0,
      emotionalResult: result.emotional,
      humanizingResult: result.context.humanizingResult as EventDispatchContext['humanizingResult'],
      injections: result.context.injections,
      sessionStateManager,
      sendDataMessage,
      turnCtx,
    };

    await dispatchAllTurnEvents(eventCtx);

    // ================================================================
    // LEARNING & TRUST RECORDING
    // ================================================================
    const learningCtx: LearningContext = {
      userId: services.userId ?? null,
      sessionId: services.sessionId,
      personaId: persona.id,
      turnCount: userData.turnCount ?? 0,
      userText,
      emotionalResult: result.emotional,
      humanizingResult: result.context.humanizingResult as LearningContext['humanizingResult'],
      injections: result.context.injections,
      crisisTurn: hold.read,
      turnResult: {
        emotional: result.emotional,
        context: {
          humanizingResult: result.context.humanizingResult,
        },
      },
    };

    await writeInPlace(hold, learningCtx, recordAllLearningData, 'learning-trust-recording');

    // ================================================================
    // 🧠 BTH v4: MICRO-MOMENT OUTCOME RECORDING
    // Records micro-moment detection for learning and confidence adjustment.
    // ================================================================
    fireAndForget(async () => {
      try {
        const detector = getMicroMomentDetector();
        const analysis = detector.detect({
          message: userText,
          previousMessages: [],
        });

        if (analysis.hasSignificantMoment && analysis.primaryMoment) {
          // Record for learning - assumes positive until next turn provides feedback
          detector.recordOutcome(analysis.primaryMoment, 'positive');

          diag.debug('🧠 BTH v4: Micro-moment recorded for learning', {
            type: analysis.primaryMoment.type,
            confidence: analysis.primaryMoment.confidence,
          });
        }
      } catch {
        // Non-critical
      }
    }, 'bth-v4-micro-moment-recording');

    // Post-turn personality recording, Personality V2 signal dispatch, rhythm/relational updates, and memory capture
    scheduleUnifiedPersonalityRecording({
      userId: services.userId || '',
      personaId: persona.id,
      userText,
      emotionalIntensity: result.analysis.analysis.emotion?.intensity ?? 0,
      primaryEmotion: result.analysis.analysis.emotion?.primary || 'neutral',
      userData: userData as UserData,
      hold,
      sendDataMessage,
    });
    schedulePersonalityV2SignalDispatch(userData as UserData, sendDataMessage);
    scheduleRhythmAndRelationalUpdates({
      userId: services.userId,
      sessionId: services.sessionId,
      turnNumber,
      userText,
      distressLevel: result.emotional?.distressLevel ?? 0,
      hold,
    });
    schedulePostTurnMemoryCapture({
      userId: services.userId,
      sessionId: services.sessionId,
      personaId: persona.id,
      turnNumber,
      userText,
      topic: result.analysis.currentTopic,
      topics: result.analysis.analysis.topics?.detected,
      textEmotion: result.emotional.primary,
      textEmotionIntensity: result.emotional.intensity,
      analysisEmotionPrimary: result.analysis.analysis.emotion?.primary,
      ctxVoiceEmotion: ctx.voiceEmotion,
      userData: userData as UserData,
      totalConversations: services.userProfile?.totalConversations,
      relationshipStage: services.userProfile?.relationshipStage,
      hold,
    });

    const turnMetrics = timesReply ? completeTurnProfiling(services.sessionId, turnNumber) : null;
    if (turnMetrics && (turnMetrics.tier === 'slow' || turnMetrics.tier === 'critical')) {
      diag.warn('Turn latency above threshold', {
        totalMs: turnMetrics.latencies.totalTurnMs,
        bottleneck: turnMetrics.bottleneck.component,
        tier: turnMetrics.tier,
      });
    }

    // Phase 3 BTH: Record turn end time for gap calculation on next turn
    recordTurnEndTime(services.sessionId);

    logger.info(
      {
        elapsedMs: result.context.elapsedMs,
        contextCount: result.context.injections.length,
        emotion: result.emotional.primary,
        turnMetrics: turnMetrics
          ? {
              totalMs: turnMetrics.latencies.totalTurnMs,
              ttfa: turnMetrics.latencies.timeToFirstAudioMs,
              tier: turnMetrics.tier,
            }
          : undefined,
      },
      'Turn processed successfully'
    );
  } catch (error) {
    // Frames only: a stack's first line is the message, which can quote the caller.
    logger.error({ ...errorFields(error), stack: errorFrames(error) }, 'Turn processing failed');

    // ================================================================
    // DEAD AIR FIX: Graceful error recovery
    // ================================================================
    const errorType = String(error).includes('timeout') ? 'api_timeout' : 'general';
    const gracefulError = getGracefulErrorResponse(errorType, String(error));

    if (currentSession) {
      try {
        currentSession.say(gracefulError.userMessage, { allowInterruptions: true });
        diag.state('Spoke graceful error recovery', {
          errorType,
          recoverable: gracefulError.recoverable,
        });
      } catch (sayError) {
        logger.error(errorFields(sayError), 'Failed to speak error recovery');
      }
    }
  }
}

export default handleUserTurn;
