/**
 * Types for Voice Semantic Router Integration.
 *
 * @module tools/semantic-router/voice-router-types
 */

import type { ConversationTurn, SemanticRouterResult, ToolExecutionResult } from './types.js';
import type {
  VoiceProsodySignals,
  SpeakingPaceAnalysis,
  RoutingExplanation,
} from './advanced/index.js';

/**
 * Session warm-start context for improved first-turn routing.
 */
export interface WarmStartContext {
  userId: string;
  sessionId: string;
  personaId: string;
  /** Recent topics from user history */
  recentTopics?: string[];
  /** User's commonly used tools */
  frequentTools?: string[];
  /** User preferences that affect routing */
  preferences?: Record<string, unknown>;
  /** Last session context */
  lastSessionContext?: {
    lastTool?: string;
    lastTopic?: string;
    timestamp?: number;
  };
}

export interface VoiceRouterContext {
  userId: string;
  sessionId: string;
  personaId: string;
  conversationHistory: ConversationTurn[];
  recentTools: string[];
  /** Override locale (auto-detected if not provided) */
  locale?: string;

  /** Voice prosody signals from audio analysis */
  voiceProsody?: Partial<VoiceProsodySignals>;

  /** Speaking pace (words per minute) */
  wordsPerMinute?: number;

  /** Detected emotion from text/voice */
  detectedEmotion?: {
    emotion: string;
    intensity: number;
    valence: number;
    source: 'voice' | 'text' | 'inferred';
  };
}

export interface VoiceRouterResult {
  /** Whether to bypass LLM entirely and execute tool */
  bypassLLM: boolean;

  /** Tool execution result if bypassed */
  toolResult?: ToolExecutionResult;

  /** Hint to inject into LLM context */
  llmHint?: string;

  /** Original routing result */
  routingResult: SemanticRouterResult;

  /** Processing time in ms */
  processingTimeMs: number;

  /** Detected language (for multilingual support) */
  detectedLocale?: string;

  /** Tool chain detected (multi-step sequence) */
  toolChain?: {
    chainId: string;
    chainName: string;
    predictedSteps: string[];
  };

  /** Deep context enhancements */
  contextEnhancements?: {
    resolvedPronouns: Record<string, string>;
    currentTopic: string | null;
    entityCount: number;
  };

  /** Voice prosody tool boost decision */
  prosodyBoost?: {
    boostedTools: string[];
    suppressedTools: string[];
    reason: string;
    confidence: number;
  };

  /** Speaking pace analysis */
  paceAnalysis?: SpeakingPaceAnalysis;

  /** Routing explanation (transparency) */
  routingExplanation?: RoutingExplanation;

  /** User-friendly spoken explanation */
  spokenExplanation?: string;

  /** Emotional arc summary */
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
}

export interface RouterMetrics {
  totalRoutes: number;
  autoExecuted: number;
  hinted: number;
  conversations: number;
  avgLatencyMs: number;
  toolUsage: Record<string, number>;
}

/**
 * Tool execution outcome for feedback loop.
 * Records what happened after routing to improve future decisions.
 */
export interface ToolExecutionOutcome {
  toolId: string;
  /** Was the tool execution successful? */
  success: boolean;
  /** Did the user correct us? (e.g., "No, I wanted music not weather") */
  wasCorrection: boolean;
  /** If correction, what tool did user actually want? */
  intendedToolId?: string;
  /** Execution time in ms */
  executionTimeMs: number;
  /** Original routing confidence */
  routingConfidence: number;
  /** Did user express satisfaction? */
  userSatisfied?: boolean;
  /** Any error message if failed */
  errorMessage?: string;
}

/**
 * Aggregated feedback statistics for a tool.
 */
export interface ToolFeedbackStats {
  totalExecutions: number;
  successCount: number;
  failureCount: number;
  correctionCount: number;
  avgExecutionTimeMs: number;
  avgRoutingConfidence: number;
  /** Tracks which tools users actually wanted when this tool was wrongly selected */
  confusionMatrix: Record<string, number>;
  lastUpdated: number;
}
