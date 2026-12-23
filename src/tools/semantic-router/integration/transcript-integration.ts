/**
 * Transcript-Level Semantic Router Integration
 *
 * @deprecated ROUTING DEPRECATED (January 2026)
 * -------------------------------------------------
 * The `routeTranscript()` function is now DEPRECATED.
 * Routing is handled by the Unified Tool Orchestrator (UTO):
 *   - src/tools/orchestrator/tool-orchestrator.ts
 *   - Use: toolOrchestrator.routeAndExecute()
 *
 * This module is kept for backwards compatibility with:
 *   - isSemanticRoutingEnabled() - still used as a feature flag
 *   - TranscriptRoutingResult type - used in some interfaces
 *
 * DO NOT ADD NEW USAGES of routeTranscript().
 * -------------------------------------------------
 *
 * ORIGINAL ARCHITECTURE (now handled by UTO):
 * 1. Final transcript arrives
 * 2. Semantic router runs BEFORE Gemini processes
 * 3. High confidence → Execute tool, then guide Gemini with generateReply()
 * 4. Medium/Low → Let Gemini handle normally
 *
 * @module tools/semantic-router/integration/transcript-integration
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { errorFields } from '../../../utils/error-class.js';
// NOTE: routeUserInput deprecated in favor of UTO - see module header
import type { ToolMatch } from '../types.js';
import { recordHintAdded, recordConversation, recordRoutingError } from './metrics.js';
import { isSemanticRoutingEnabled as isRoutingEnabledFromConfig } from '../config.js';
// Better Than Human integration
import { routeVoiceInput, type VoiceRouterContext } from '../voice-integration.js';
import type { voice } from '@livekit/agents';

const log = createLogger({ module: 'semantic-router-transcript' });

// ============================================================================
// FEATURE FLAG
// ============================================================================

/**
 * Check if semantic routing is enabled
 * Uses centralized config which defaults to true
 */
export function isSemanticRoutingEnabled(): boolean {
  return isRoutingEnabledFromConfig();
}

// ============================================================================
// TYPES
// ============================================================================

/** Context for routing a transcript */
/**
 * Minimal session interface for synthetic tests and mock contexts.
 * Production code should pass a full AgentSession for gateway integration.
 */
export interface MinimalSession {
  generateReply: (options: { instructions: string; allowInterruptions?: boolean }) => void;
}

export interface TranscriptRoutingContext {
  userId: string;
  sessionId: string;
  personaId: string;
  /**
   * Voice session instance.
   * - Production: Pass a full AgentSession for gateway integration (readiness tracking, debouncing, etc.)
   * - Testing: Can pass MinimalSession for unit/synthetic tests (falls back to direct call)
   */
  session: voice.AgentSession | MinimalSession;
  conversationHistory?: Array<{ role: string; content: string }>;
  recentTools?: string[];

  // ============================================================================
  // BETTER THAN HUMAN: Voice Prosody Signals
  // ============================================================================

  /** Voice prosody signals from audio analysis */
  voiceProsody?: {
    stressLevel?: number;
    arousal?: number;
    valence?: number;
    anxietyMarkers?: string[];
    voiceTremor?: boolean;
    breathingPattern?: 'normal' | 'rapid' | 'shallow';
  };

  /** Speaking pace (words per minute) */
  wordsPerMinute?: number;

  /** Detected emotion from voice/text */
  detectedEmotion?: {
    emotion: string;
    intensity: number;
    valence: number;
    source: 'voice' | 'text' | 'inferred';
  };
}

/** Result from transcript routing */
export interface TranscriptRoutingResult {
  /** Whether routing was attempted */
  attempted: boolean;

  /** Whether the router handled the request (high confidence) */
  handled: boolean;

  /** Natural response if handled */
  response?: string;

  /** Tool that was executed */
  toolId?: string;

  /** Confidence of the match */
  confidence?: number;

  /** Error message if any */
  error?: string;

  // ============================================================================
  // BETTER THAN HUMAN: Intelligence Results
  // ============================================================================

  /** Voice prosody tool boost decision */
  prosodyBoost?: {
    boostedTools: string[];
    suppressedTools: string[];
    reason: string;
  };

  /** Emotional arc status */
  emotionalArc?: {
    dominantEmotion: string;
    trend: 'improving' | 'declining' | 'stable';
    needsAttention: boolean;
  };

  /** Proactive intervention suggestion */
  suggestedIntervention?: {
    type: string;
    message: string;
    tool: string;
    urgency: string;
  };

  /** User-friendly routing explanation */
  spokenExplanation?: string;
}

// ============================================================================
// ROUTER INITIALIZATION
// ============================================================================

let routerInitialized = false;

/**
 * Ensure the semantic router is initialized
 */
async function ensureRouterInitialized(): Promise<void> {
  if (!routerInitialized) {
    try {
      const { initializeSemanticRouter } = await import('./init.js');
      await initializeSemanticRouter();
      routerInitialized = true;
      log.info('🎯 Semantic router initialized for transcript handling');
    } catch (error) {
      log.warn({ error: String(error) }, 'Failed to initialize semantic router');
      throw error;
    }
  }
}

// ============================================================================
// MAIN INTEGRATION
// ============================================================================

/**
 * Route a final transcript through the semantic router
 *
 * Call this at the START of processFinalTranscript() to intercept
 * high-confidence tool requests before Gemini processes the transcript.
 *
 * @param transcript - The final user transcript
 * @param context - Routing context with session and user info
 * @returns Routing result indicating if the request was handled
 */
export async function routeTranscript(
  transcript: string,
  context: TranscriptRoutingContext
): Promise<TranscriptRoutingResult> {
  const { userId, sessionId, personaId, session } = context;

  // Check feature flag
  if (!isSemanticRoutingEnabled()) {
    return { attempted: false, handled: false };
  }

  const startTime = performance.now();
  log.info({ transcriptLength: transcript.length }, '🎯 Routing transcript');

  try {
    // Ensure router is ready
    await ensureRouterInitialized();

    // Build voice router context with prosody signals
    const voiceContext: VoiceRouterContext = {
      userId,
      sessionId,
      personaId,
      conversationHistory: (context.conversationHistory || []).map((h) => ({
        role: h.role as 'user' | 'assistant',
        text: h.content,
        timestamp: new Date(),
      })),
      recentTools: context.recentTools || [],
      // Pass Better Than Human signals
      voiceProsody: context.voiceProsody,
      wordsPerMinute: context.wordsPerMinute,
      detectedEmotion: context.detectedEmotion,
    };

    // Route through the enhanced voice router (with Better Than Human features)
    const voiceResult = await routeVoiceInput(transcript, voiceContext);
    const latencyMs = Math.round(performance.now() - startTime);

    const topMatch = voiceResult.routingResult.matches[0];
    log.info(
      {
        action: voiceResult.routingResult.action?.type,
        confidence: topMatch?.confidence,
        toolId: topMatch?.toolId,
        bypassLLM: voiceResult.bypassLLM,
        hasEmotionalArc: !!voiceResult.emotionalArc,
        hasProsodyBoost: !!voiceResult.prosodyBoost,
        latencyMs,
      },
      '🎯 Route result (Better Than Human)'
    );

    // Extract Better Than Human results for response
    const betterThanHumanResults = {
      prosodyBoost: voiceResult.prosodyBoost,
      emotionalArc: voiceResult.emotionalArc,
      suggestedIntervention: voiceResult.suggestedIntervention,
      spokenExplanation: voiceResult.spokenExplanation,
    };

    // No action or conversation - let Gemini handle
    if (
      !voiceResult.routingResult.action ||
      voiceResult.routingResult.action.type === 'conversation'
    ) {
      recordConversation(userId, sessionId, transcript, latencyMs);
      return {
        attempted: true,
        handled: false,
        ...betterThanHumanResults,
      };
    }

    // Medium confidence - add hint but let Gemini handle
    if (voiceResult.routingResult.matches.length > 0) {
      const topMatch = voiceResult.routingResult.matches[0];
      recordHintAdded(
        userId,
        sessionId,
        transcript,
        topMatch.toolId,
        topMatch.confidence,
        determineMatchPath(topMatch),
        latencyMs
      );

      // Could inject a hint into the session context here
      // For now, just let Gemini handle naturally
    }

    return {
      attempted: true,
      handled: false,
      ...betterThanHumanResults,
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - startTime);
    log.error(errorFields(error), '🚨 Semantic routing failed');
    recordRoutingError(userId, sessionId, transcript, String(error), latencyMs);

    return {
      attempted: false,
      handled: false,
      error: String(error),
    };
  }
}

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Determine which matching path was primary
 */
function determineMatchPath(match: ToolMatch): 'pattern' | 'keyword' | 'embedding' | 'combined' {
  const scores = match.layerScores;
  const pattern = scores.pattern || 0;
  const keyword = scores.keyword || 0;
  const embedding = scores.embedding || 0;

  if (pattern > 0.8) return 'pattern';
  if (keyword > embedding * 1.5) return 'keyword';
  if (embedding > keyword * 1.5) return 'embedding';
  return 'combined';
}
