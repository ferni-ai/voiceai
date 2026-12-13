/**
 * Speech Coordinator
 *
 * Intelligent, centralized control for ALL speech output to prevent overlap.
 * Uses adaptive timing based on actual speech patterns, not hardcoded values.
 *
 * DESIGN PRINCIPLES:
 * 1. Single source of truth for "who can speak right now"
 * 2. Priority-based queue (crisis > tool result > response > backchannel)
 * 3. Adaptive timing based on actual playout durations
 * 4. Learned patterns for echo prevention and pacing
 *
 * @module speech/coordination/speech-coordinator
 */

import type { voice } from '@livekit/agents';
import { errorClass } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { arrivalCooldownMs } from './arrival-cooldown.js';
import { AdaptiveTimingCalculator, type AdaptiveTiming } from './adaptive-timing-calculator.js';
import { linesQueuedFor, withoutLine } from './queued-line-owner.js';
import {
  isTTSGatewayEnabled,
  speakToSession as gatewaySpeak,
  extractSSMLToConfig,
} from '../tts-gateway/index.js';

const log = createLogger({ module: 'speech-coordinator' });

// ============================================================================
// SSML STRIPPING (CRITICAL FIX)
// ============================================================================
// Cartesia's LiveKit plugin uses a SentenceTokenizer that fragments SSML tags
// across WebSocket packets, causing them to be spoken literally (e.g., "break 280ms").
// Strip ALL SSML tags before sending to session.say() to prevent this.

/**
 * Strip SSML tags from text before sending to TTS.
 * Converts break tags to natural punctuation for pause effect.
 */
function stripSSMLForTTS(text: string): string {
  let result = text;

  // Convert <break time="Xms"/> to natural pauses
  // Long breaks (>300ms) → period for pause
  // Short breaks (<300ms) → comma
  result = result.replace(/<break\s+time=["']?(\d+)(?:ms)?["']?\s*\/?>/gi, (_, ms) => {
    const duration = parseInt(ms, 10);
    if (duration >= 300) return '. ';
    if (duration >= 100) return ', ';
    return ' ';
  });

  // Strip emotion, speed, volume, prosody tags entirely
  result = result.replace(/<\/?(?:speed|volume|emotion|prosody)[^>]*>/gi, '');

  // Strip any other XML-like tags (including [breath], [laughter], etc. if present)
  result = result.replace(/<[^>]+>/g, '');

  // Clean up whitespace and multiple punctuation
  result = result.replace(/\s+/g, ' ');
  result = result.replace(/\.\s*\./g, '.');
  result = result.replace(/,\s*,/g, ',');
  result = result.replace(/^\s*[.,]\s*/, ''); // Remove leading punctuation

  return result.trim();
}

// ============================================================================
// TYPES
// ============================================================================

/** Speech priority levels (higher = more urgent) */
export enum SpeechPriority {
  BACKCHANNEL = 10, // "mm-hmm", "yeah" - lowest, can be skipped
  ACKNOWLEDGMENT = 20, // "Let me check on that" - filler while loading
  RESPONSE = 30, // Normal LLM response
  TOOL_RESULT = 40, // Tool execution result
  CLARIFICATION = 50, // Asking for user input
  INTERRUPT_RECOVERY = 60, // After user interrupted us
  CRISIS = 100, // Crisis resources - NEVER skip
}

/** Speech request to be coordinated */
export interface SpeechRequest {
  /** Unique ID for tracking */
  id: string;
  /** Text to speak */
  text: string;
  /** Priority level */
  priority: SpeechPriority;
  /** Source of the request */
  source: 'tool' | 'llm' | 'backchannel' | 'acknowledgment' | 'direct';
  /** Allow user to interrupt this speech */
  allowInterruptions?: boolean;
  /** Callback when speech starts */
  onStart?: () => void;
  /** Callback when speech ends */
  onEnd?: (interrupted: boolean) => void;
  /** Maximum age in queue before expiring (ms) */
  maxAge?: number;
  /** Timestamp when queued */
  queuedAt: number;
  sessionId?: string; // the call this line was queued for
}

/** Coordinator state */
export enum CoordinatorState {
  IDLE = 'idle',
  SPEAKING = 'speaking',
  SPEAKING_AND_LISTENING = 'speaking_and_listening',
  AWAITING_PLAYOUT = 'awaiting_playout',
  COOLDOWN = 'cooldown', // Brief pause after speaking
}

/** Statistics for monitoring */
export interface CoordinatorStats {
  totalRequests: number;
  requestsSpoken: number;
  requestsDropped: number;
  requestsExpired: number;
  overlapsPrevented: number;
  avgQueueWaitMs: number;
  avgSpeechDurationMs: number;
}

// ============================================================================
// SPEECH COORDINATOR
// ============================================================================

/**
 * Centralized speech coordinator.
 * All speech output MUST go through this to prevent overlaps.
 */
export class SpeechCoordinator {
  private state: CoordinatorState = CoordinatorState.IDLE;
  private queue: SpeechRequest[] = [];
  private currentRequest: SpeechRequest | null = null;
  private session: voice.AgentSession | null = null;
  private timing: AdaptiveTimingCalculator;
  private stats: CoordinatorStats;
  private stateChangeTime = 0;
  private queueWaitTimes: number[] = [];
  private requestIdCounter = 0;

  // Context for TTS Gateway
  private sessionId: string | undefined = undefined;
  private personaId: string | undefined = undefined;

  constructor() {
    this.timing = new AdaptiveTimingCalculator();
    this.stats = {
      totalRequests: 0,
      requestsSpoken: 0,
      requestsDropped: 0,
      requestsExpired: 0,
      overlapsPrevented: 0,
      avgQueueWaitMs: 0,
      avgSpeechDurationMs: 0,
    };
  }

  /**
   * Attach a session to the coordinator.
   *
   * HANDOFF FIX: If coordinator is stuck in SPEAKING state from a previous session,
   * reset to IDLE and process queue. This happens during handoffs when the old
   * session is replaced before its onSpeechEnded callback fires.
   *
   * @param session - LiveKit agent session
   * @param context - Optional context for TTS gateway (sessionId, personaId)
   */
  attachSession(
    session: voice.AgentSession,
    context?: { sessionId?: string; personaId?: string }
  ): void {
    const wasInSpeakingState = this.state === CoordinatorState.SPEAKING;
    const hadPendingRequests = this.queue.length > 0;

    this.session = session;

    // Store context for TTS Gateway
    if (context) {
      this.sessionId = context.sessionId;
      this.personaId = context.personaId;
    }

    // HANDOFF FIX: the old session's onSpeechEnded won't fire, so free the coordinator.
    if (wasInSpeakingState) {
      log.warn(
        { previousState: this.state, queueLength: this.queue.length },
        '⚠️ Attaching session while in SPEAKING state - resetting to IDLE (old session speech orphaned)'
      );
      this.currentRequest = null;
      this.transitionTo(CoordinatorState.IDLE);
    }

    log.info(
      { queueLength: this.queue.length, wasInSpeakingState },
      'Session attached to speech coordinator'
    );

    // Process the queue after a brief delay (lets the new session initialize)
    if (hadPendingRequests || wasInSpeakingState) {
      setTimeout(() => {
        if (this.state === CoordinatorState.IDLE && this.queue.length > 0) {
          log.info(
            { queueLength: this.queue.length },
            '🔄 Processing pending speech queue after session attach'
          );
          this.processQueue();
        }
      }, 100);
    }
  }

  /**
   * Detach session (on cleanup)
   */
  detachSession(): void {
    this.session = null;
    this.queue = [];
    this.currentRequest = null;
    this.state = CoordinatorState.IDLE;
    this.sessionId = undefined;
    this.personaId = undefined;
    log.info('Session detached from speech coordinator');
  }

  /** Drop a line that is still queued (not the one being spoken) */
  dropQueued(id: string): void {
    this.queue = withoutLine(this.queue, id);
  }

  /**
   * Update session context (for handoffs, persona changes)
   */
  setContext(context: { sessionId?: string; personaId?: string }): void {
    if (context.sessionId !== undefined) {
      this.sessionId = context.sessionId;
    }
    if (context.personaId !== undefined) {
      this.personaId = context.personaId;
    }
    log.debug({ sessionId: this.sessionId, personaId: this.personaId }, 'Context updated');
  }

  /**
   * Get current session context
   */
  getContext(): { sessionId?: string; personaId?: string } {
    return { sessionId: this.sessionId, personaId: this.personaId };
  }

  /**
   * Request to speak. Returns immediately - speech is async.
   */
  async requestSpeak(request: Omit<SpeechRequest, 'id' | 'queuedAt'>): Promise<{
    accepted: boolean;
    id: string;
    reason?: string;
  }> {
    const id = `speech-${++this.requestIdCounter}-${Date.now()}`;
    const fullRequest: SpeechRequest = {
      ...request,
      id,
      sessionId: request.sessionId ?? this.sessionId, // the caller's call, else the attached one
      queuedAt: Date.now(),
      maxAge: request.maxAge ?? this.getDefaultMaxAge(request.priority),
    };

    this.stats.totalRequests++;

    // Validate
    if (!this.session) {
      log.warn({ id }, 'No session attached - dropping speech request');
      this.stats.requestsDropped++;
      return { accepted: false, id, reason: 'No session attached' };
    }

    if (!fullRequest.text.trim()) {
      log.debug({ id }, 'Empty text - dropping speech request');
      this.stats.requestsDropped++;
      return { accepted: false, id, reason: 'Empty text' };
    }

    // Check if we should skip lower-priority items
    if (this.shouldDrop(fullRequest)) {
      log.debug(
        { id, priority: fullRequest.priority, state: this.state },
        'Dropping low-priority request'
      );
      this.stats.requestsDropped++;
      return { accepted: false, id, reason: 'Dropped due to priority/state' };
    }

    // Add to priority queue
    this.enqueue(fullRequest);

    // Process queue
    this.processQueue();

    return { accepted: true, id };
  }

  /**
   * Convenience: Speak a tool result
   */
  async speakToolResult(text: string, toolId: string): Promise<{ accepted: boolean; id: string }> {
    return this.requestSpeak({
      text,
      priority: SpeechPriority.TOOL_RESULT,
      source: 'tool',
      allowInterruptions: true,
    });
  }

  /**
   * Convenience: Speak an acknowledgment (for slow operations)
   */
  async speakAcknowledgment(text: string): Promise<{ accepted: boolean; id: string }> {
    return this.requestSpeak({
      text,
      priority: SpeechPriority.ACKNOWLEDGMENT,
      source: 'acknowledgment',
      allowInterruptions: true,
      maxAge: 3000, // Acknowledgments expire fast
    });
  }

  /**
   * Convenience: Speak a backchannel
   */
  async speakBackchannel(text: string): Promise<{ accepted: boolean; id: string }> {
    return this.requestSpeak({
      text,
      priority: SpeechPriority.BACKCHANNEL,
      source: 'backchannel',
      allowInterruptions: true,
      maxAge: 1500, // Backchannels expire very fast
    });
  }

  /** Check if we're currently speaking or in cooldown */
  isBusy(): boolean {
    return this.state !== CoordinatorState.IDLE;
  }

  /** Get current state */
  getState(): CoordinatorState {
    return this.state;
  }

  /** Get adaptive timing parameters */
  getAdaptiveTiming(): AdaptiveTiming {
    return this.timing.getTiming();
  }

  /**
   * Get echo prevention window for current context.
   *
   * CRITICAL FIX: Now content-aware! Pass userTranscript to enable
   * intelligent detection of legitimate requests vs echoes.
   *
   * @param lastUtteranceDurationMs - Duration of last agent utterance
   * @param userTranscript - The user's transcript (for content-aware detection)
   */
  getEchoWindow(lastUtteranceDurationMs?: number, userTranscript?: string): number {
    return this.timing.getEchoWindowForUtterance(
      lastUtteranceDurationMs ?? this.timing.getTiming().avgSpeechDurationMs,
      userTranscript
    );
  }

  /**
   * Record that we detected echo (for learning)
   */
  recordEchoDetection(delayAfterSpeechMs: number): void {
    this.timing.recordEchoDetection(delayAfterSpeechMs);
    log.debug({ delayMs: delayAfterSpeechMs }, 'Echo detected - adjusting timing');
  }

  /**
   * Get statistics
   */
  getStats(): CoordinatorStats {
    return { ...this.stats };
  }

  /**
   * Notify that speech ended (call from session state handler)
   *
   * @param wasInterrupted - Whether the speech was interrupted
   * @param durationMs - Duration of the speech in milliseconds
   * @param spokenText - Optional: the text that was spoken (for echo comparison)
   */
  onSpeechEnded(wasInterrupted: boolean, durationMs: number, spokenText?: string): void {
    this.timing.recordSpeech(durationMs, spokenText);

    if (this.currentRequest?.onEnd) {
      this.currentRequest.onEnd(wasInterrupted);
    }

    this.currentRequest = null;
    this.transitionTo(CoordinatorState.COOLDOWN);

    // Cooldown then process next; a handoff's arrival waits less (arrival-cooldown.ts)
    const cooldown = arrivalCooldownMs() ?? this.timing.getTiming().postSpeechCooldownMs;
    setTimeout(() => {
      if (this.state === CoordinatorState.COOLDOWN) {
        this.transitionTo(CoordinatorState.IDLE);
        this.processQueue();
      }
    }, cooldown);
  }

  // ============================================================================
  // PRIVATE METHODS
  // ============================================================================

  private shouldDrop(request: SpeechRequest): boolean {
    // Never drop crisis
    if (request.priority >= SpeechPriority.CRISIS) {
      return false;
    }

    // Drop backchannels if we're speaking or in cooldown
    if (request.priority === SpeechPriority.BACKCHANNEL) {
      if (this.state !== CoordinatorState.IDLE) {
        this.stats.overlapsPrevented++;
        return true;
      }
    }

    // Drop acknowledgments if queue already has higher-priority items
    if (request.priority === SpeechPriority.ACKNOWLEDGMENT) {
      const hasHigherPriority = this.queue.some((q) => q.priority > request.priority);
      if (hasHigherPriority) {
        return true;
      }
    }

    return false;
  }

  private enqueue(request: SpeechRequest): void {
    // Insert in priority order (higher priority first)
    const insertIndex = this.queue.findIndex((q) => q.priority < request.priority);
    if (insertIndex === -1) {
      this.queue.push(request);
    } else {
      this.queue.splice(insertIndex, 0, request);
    }

    log.debug(
      { id: request.id, priority: request.priority, queueLength: this.queue.length },
      'Request enqueued'
    );
  }

  private processQueue(): void {
    // Can't process if busy or no session
    if (this.state !== CoordinatorState.IDLE || !this.session) {
      return;
    }

    // Drop expired lines, and lines queued for another call (setContext can change the id too)
    this.expireOldRequests();
    this.queue = linesQueuedFor(this.queue, this.sessionId);
    const next = this.queue.shift();
    if (!next) {
      return;
    }

    // Track wait time
    const waitTime = Date.now() - next.queuedAt;
    this.queueWaitTimes.push(waitTime);
    if (this.queueWaitTimes.length > 50) {
      this.queueWaitTimes.shift();
    }
    this.stats.avgQueueWaitMs =
      this.queueWaitTimes.reduce((a, b) => a + b, 0) / this.queueWaitTimes.length;

    // Speak!
    this.speak(next);
  }

  private speak(request: SpeechRequest): void {
    if (!this.session) {
      log.warn({ id: request.id }, 'No session - cannot speak');
      return;
    }

    this.currentRequest = request;
    this.transitionTo(CoordinatorState.SPEAKING);
    this.stats.requestsSpoken++;

    log.info(
      { id: request.id, source: request.source, priority: request.priority },
      'Speaking via coordinator'
    );

    request.onStart?.();

    try {
      // 🚀 TTS GATEWAY: Use centralized gateway when enabled
      if (isTTSGatewayEnabled()) {
        // Extract SSML for logging (gateway handles actual stripping)
        const ssmlResult = extractSSMLToConfig(request.text);
        const debugTTS =
          process.env.DEBUG_TTS_PIPELINE === 'true' || process.env.DEBUG_GEMINI_ALL === 'true';
        log.debug(
          {
            textChars: request.text.length,
            cleanChars: ssmlResult.text.length,
            hadSSML: ssmlResult.hadSSML,
            config: ssmlResult.config,
          },
          '🎤 Speaking via TTS Gateway'
        );

        // 🔊 E2E TRACING: Full pipeline timing
        if (debugTTS) {
          const queueWaitTime = Date.now() - request.queuedAt;
          process.stderr.write(`\n🔊 [SPEECH COORDINATOR] ${new Date().toISOString()}\n`);
          process.stderr.write(`  🆔 Request ID: ${request.id}\n`);
          process.stderr.write(`  📊 Priority: ${request.priority}\n`);
          process.stderr.write(`  ⏱️ Queue wait: ${queueWaitTime}ms\n`);
          process.stderr.write(`  📝 Text: ${request.text.length} chars\n`);
          process.stderr.write(`  🎙️ Persona: ${this.personaId || 'ferni'}\n`);
        }
        // Use gateway - fire and forget (onSpeechEnded handles completion)
        try {
          const handedOver = gatewaySpeak(this.session, request.text, {
            voiceId: this.personaId || 'ferni',
            sessionId: this.sessionId,
            personaId: this.personaId,
            allowInterruptions: request.allowInterruptions ?? true,
          });

          if (!handedOver) this.abandonLine(); // empty after the SSML strip: nothing will end
        } catch (error: unknown) {
          log.error({ error: errorClass(error), id: request.id }, 'TTS Gateway speech failed');
          this.abandonLine();
        }
      } else {
        // LEGACY PATH: Direct SSML stripping (will be removed once gateway validated)
        // Cartesia's tokenizer fragments SSML tags, causing them to be spoken literally
        const textToSpeak = stripSSMLForTTS(request.text);

        log.debug(
          {
            originalLen: request.text.length,
            strippedLen: textToSpeak.length,
            hadSSML: Boolean(request.text !== textToSpeak),
          },
          'Speaking text (SSML stripped) - legacy path'
        );
        if (!textToSpeak.trim()) return this.abandonLine(); // nothing left: no speech-ended follows
        this.session.say(textToSpeak, {
          allowInterruptions: request.allowInterruptions ?? true,
        });
      }
    } catch (error) {
      const closed = String(error).includes('AgentSession is not running'); // expected: debug
      // A TTS error can echo the line it was speaking: log its class, never its message.
      if (closed)
        log.debug({ error: errorClass(error), id: request.id }, 'Speech skipped - session closed');
      else log.error({ error: errorClass(error), id: request.id }, 'Speech failed');
      this.abandonLine();
    }
  }

  /** A line that never reached the speaker gets no speech-ended event: free the slot, play the queue. */
  private abandonLine(): void {
    this.currentRequest = null;
    this.transitionTo(CoordinatorState.IDLE);
    try {
      this.processQueue();
    } catch (error) {
      // The line that threw (processQueue set it), not the one that failed before it.
      const id = (this.currentRequest as SpeechRequest | null)?.id;
      log.error({ error: errorClass(error), id }, 'Queued line dropped: it threw before speaking');
      this.abandonLine();
    }
  }

  private expireOldRequests(): void {
    const now = Date.now();
    const expired = this.queue.filter((r) => r.maxAge && now - r.queuedAt > r.maxAge);

    for (const r of expired) {
      log.debug({ id: r.id, age: now - r.queuedAt, maxAge: r.maxAge }, 'Request expired');
      this.stats.requestsExpired++;
    }

    this.queue = this.queue.filter((r) => !r.maxAge || now - r.queuedAt <= r.maxAge);
  }

  private transitionTo(newState: CoordinatorState): void {
    const oldState = this.state;
    this.state = newState;
    this.stateChangeTime = Date.now();
    log.debug({ oldState, newState }, 'Coordinator state transition');
  }

  private getDefaultMaxAge(priority: SpeechPriority): number {
    // Intelligent defaults based on priority
    switch (priority) {
      case SpeechPriority.BACKCHANNEL:
        return 1500; // Backchannels are time-sensitive
      case SpeechPriority.ACKNOWLEDGMENT:
        return 4000; // Acknowledgments have medium shelf life
      case SpeechPriority.RESPONSE:
        return 10000; // Responses can wait longer
      case SpeechPriority.TOOL_RESULT:
        return 15000; // Tool results should be delivered
      case SpeechPriority.CRISIS:
        return 60000; // Crisis MUST be delivered
      default:
        return 8000;
    }
  }
}

// ============================================================================
// SINGLETON
// ============================================================================

let coordinatorInstance: SpeechCoordinator | null = null;

export function getSpeechCoordinator(): SpeechCoordinator {
  if (!coordinatorInstance) {
    coordinatorInstance = new SpeechCoordinator();
  }
  return coordinatorInstance;
}

/**
 * Reset coordinator (for testing)
 */
export function resetSpeechCoordinator(): void {
  if (coordinatorInstance) {
    coordinatorInstance.detachSession();
  }
  coordinatorInstance = null;
}
