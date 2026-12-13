/**
 * Reconnection logic for generate-reply gateway.
 * Handles LLM death detection, reconnection attempts, and graceful exit.
 *
 * @module gateway/reconnection
 */

import { voice } from '@livekit/agents';
import { errorClass } from '../../../utils/error-class.js';
import { getLogger } from '../../../utils/safe-logger.js';
import {
  coordinatedSayId,
  dropQueuedSpeech,
  routeSpeech,
  SpeechPriority,
} from '../../../speech/coordination/index.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  RECONNECT_DELAY_MS,
  RECONNECT_TIMEOUT_MS,
  GRACEFUL_EXIT_TTS_WAIT_MS,
  DISCONNECT_DELAY_MS,
} from '../../../config/timeouts.js';
import { getSessionState } from './session-state.js';

const log = getLogger();

// ============================================================================
// TYPES
// ============================================================================

import type { GatewayOptions, GatewayResult } from './types.js';
import { sayInOwnWords } from '../../../speech/direction/index.js';
import { holdStepAwayForCrisis, STILL_HERE_LINE } from './step-away-crisis-hold.js';

// ============================================================================
// SESSION REGISTRY & RECONNECTION TRACKING
// ============================================================================

/** Track active sessions for reconnection attempts */
export const sessionObjects = new Map<string, voice.AgentSession>();

/** Track reconnection attempts to prevent loops */
const reconnectionAttempts = new Map<string, { count: number; lastAttempt: number }>();
const MAX_RECONNECTION_ATTEMPTS = 2;
const RECONNECTION_COOLDOWN_MS = 30_000; // 30s between reconnection attempts
/** Calls whose STILL_HERE_LINE was accepted: once per call, and a refused say is tried again. */
const stillHereSaid = new Set<string>();

/** Callbacks for session registration - set by main gateway to avoid circular imports */
type ReconnectionCallbacks = {
  onSessionRegistered?: (sessionId: string) => void;
  onSessionUnregistered?: (sessionId: string) => void;
};
let reconnectionCallbacks: ReconnectionCallbacks = {};

export function setReconnectionCallbacks(callbacks: ReconnectionCallbacks): void {
  reconnectionCallbacks = callbacks;
}

/**
 * Register a session object for potential reconnection.
 * When TTS is Higgs pipeline, the onSessionRegistered callback registers the raw-audio handler.
 */
export function registerSessionForReconnection(
  sessionId: string,
  session: voice.AgentSession
): void {
  sessionObjects.set(sessionId, session);
  reconnectionCallbacks.onSessionRegistered?.(sessionId);
}

/**
 * Unregister a session (on cleanup).
 */
export function unregisterSessionForReconnection(sessionId: string): void {
  sessionObjects.delete(sessionId);
  reconnectionAttempts.delete(sessionId);
  stillHereSaid.delete(sessionId);
  reconnectionCallbacks.onSessionUnregistered?.(sessionId);
}

/**
 * Generate a reply using only sessionId (looks up session from registry).
 * Uses lazy import to avoid circular dependency with generateReply.
 */
export async function generateReplyBySessionId(
  sessionId: string,
  options: GatewayOptions
): Promise<GatewayResult> {
  const session = sessionObjects.get(sessionId);

  if (!session) {
    log.warn(
      { sessionId, context: options.context },
      '⚠️ [GATEWAY] generateReplyBySessionId: Session not found in registry'
    );

    if (options.fallbackMessage) {
      try {
        sayInOwnWords(sessionId, options.fallbackMessage, 'fallback:no-session', {
          allowInterruptions: true,
        });
        return {
          success: false,
          usedFallback: true,
          error: 'Session not in registry',
        };
      } catch {
        // Ignore coordinatedSay errors
      }
    }

    return {
      success: false,
      usedFallback: false,
      error: 'Session not found in registry',
    };
  }

  const { generateReply } = await import('../generate-reply-gateway.js');
  return generateReply(session, sessionId, options);
}

/**
 * Handle Gemini death by attempting reconnection.
 * Called when isLLMDead is detected.
 */
export async function handleGeminiDeath(sessionId: string): Promise<boolean> {
  const attempts = reconnectionAttempts.get(sessionId) || { count: 0, lastAttempt: 0 };
  const now = Date.now();

  if (attempts.count >= MAX_RECONNECTION_ATTEMPTS) {
    log.warn(
      { sessionId, attempts: attempts.count },
      '💀 [GATEWAY] Max reconnection attempts reached - giving up'
    );
    return false;
  }

  if (now - attempts.lastAttempt < RECONNECTION_COOLDOWN_MS && attempts.count > 0) {
    log.debug(
      { sessionId, cooldownRemainingMs: RECONNECTION_COOLDOWN_MS - (now - attempts.lastAttempt) },
      '💀 [GATEWAY] Reconnection on cooldown'
    );
    return false;
  }

  reconnectionAttempts.set(sessionId, { count: attempts.count + 1, lastAttempt: now });

  log.warn(
    { sessionId, attempt: attempts.count + 1 },
    '💀 [GATEWAY] Gemini dead - attempting reconnection...'
  );

  const session = sessionObjects.get(sessionId);
  if (!session) {
    log.error({ sessionId }, '💀 [GATEWAY] No session object for reconnection');
    return false;
  }

  try {
    sayInOwnWords(sessionId, 'One moment...', 'reconnecting', { allowInterruptions: false });

    await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Reconnection timeout')), RECONNECT_TIMEOUT_MS);
    });

    const reconnectPromise = (async () => {
      const handle = session.generateReply({
        instructions: ' ',
        allowInterruptions: true,
      });
      await handle.waitForPlayout();
    })();

    await Promise.race([reconnectPromise, timeoutPromise]);

    const state = getSessionState(sessionId);
    state.consecutiveFailures = 0;
    state.circuitBreakerOpenedAt = undefined;
    state.isReady = true;

    log.info({ sessionId }, '✅ [GATEWAY] Gemini reconnection successful!');

    sayInOwnWords(sessionId, "I'm back! What were you saying?", 'reconnected', {
      allowInterruptions: true,
    });

    return true;
  } catch (err) {
    log.error(
      { sessionId, error: String(err), attempt: attempts.count + 1 },
      '💀 [GATEWAY] Gemini reconnection failed'
    );
    return false;
  }
}

/**
 * Trigger a graceful exit when LLM is completely unresponsive.
 * Attempts reconnection FIRST before giving up.
 *
 * Never for a caller at risk (step-away-crisis-hold.ts): checked before the step-away line and
 * again just before `conversation_end`, since a crisis read can start while the line plays.
 * Held, Ferni says STILL_HERE_LINE once per call and the caller ends the call.
 */
export async function triggerGracefulExit(sessionId: string): Promise<void> {
  const reconnected = await handleGeminiDeath(sessionId);
  if (reconnected) {
    log.info({ sessionId }, '🔄 [GATEWAY] Reconnected during graceful exit - continuing session');
    return;
  }
  if (await holdStepAwayForCrisis(sessionId, 'before_line')) return stayOnTheLine(sessionId);

  const goodbyeMessages = [
    'Oh, looks like I need to step away for a moment. Talk to you soon!',
    'Hey, I think I need to take a quick break. Catch you in a bit!',
    "Hmm, something's up on my end. Let me reconnect - talk soon!",
    'I should probably step away for a sec. Be right back!',
  ];

  const goodbye = goodbyeMessages[Math.floor(Math.random() * goodbyeMessages.length)];

  log.warn({ sessionId, goodbyeLen: goodbye.length }, '👋 [GATEWAY] Speaking graceful exit');

  try {
    const goodbyeId = await coordinatedSayId(sessionId, goodbye, { allowInterruptions: false });

    await new Promise((resolve) => setTimeout(resolve, GRACEFUL_EXIT_TTS_WAIT_MS));

    if (await holdStepAwayForCrisis(sessionId, 'before_signal')) {
      // Still queued, the goodbye is false by now (a line playing is left to finish)
      if (goodbyeId && flagOn('CRISIS_LINE_NEVER_DROP')) dropQueuedSpeech(goodbyeId);
      return stayOnTheLine(sessionId);
    }
    const { sendFrontendSignal } = await import('../../../services/frontend-signal.js');
    await sendFrontendSignal(
      'conversation_end',
      {
        reason: 'graceful_exit_failures',
        disconnectDelay: DISCONNECT_DELAY_MS,
        timestamp: Date.now(),
      },
      sessionId
    );

    log.info({ sessionId }, '👋 [GATEWAY] Graceful exit complete - frontend notified');
  } catch (err) {
    log.error(
      { error: String(err), sessionId },
      '👋 [GATEWAY] Graceful exit failed - user may be stuck'
    );
  }
}

/**
 * Queued ahead of every other line and never expired, so a stuck line cannot make it vanish
 * (a RESPONSE line expires after 10 s). Priority never interrupts a line being spoken: the
 * coordinator starts the next line only when it is idle, so the caller is not cut off mid-word.
 */
const neverDrop = () => ({ priority: SpeechPriority.CRISIS, maxAge: Number.POSITIVE_INFINITY });

/** The step-away exit was held: Ferni stays, saying STILL_HERE_LINE once per call. */
async function stayOnTheLine(sessionId: string): Promise<void> {
  if (stillHereSaid.has(sessionId)) return;
  // Marked while the say is pending, so a second hold cannot queue it twice
  stillHereSaid.add(sessionId);
  let accepted = false;
  try {
    ({ accepted } = await routeSpeech(sessionId, STILL_HERE_LINE, {
      source: 'direct',
      allowInterruptions: true,
      ...(flagOn('CRISIS_LINE_NEVER_DROP') && neverDrop()),
    }));
  } catch (err) {
    log.error({ error: errorClass(err), sessionId }, '👋 [GATEWAY] Still-here line failed');
  }
  if (!accepted) {
    stillHereSaid.delete(sessionId); // the next hold of this call tries again (#4542)
    log.warn({ sessionId }, '👋 [GATEWAY] Still-here line not accepted; the next hold retries it');
  }
}
