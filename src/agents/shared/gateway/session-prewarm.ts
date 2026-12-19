/**
 * Session Prewarm Helpers for Generate Reply Gateway
 *
 * Handles quick-mode and full-mode session prewarming with cancellation
 * guards and timeout cleanup.
 *
 * @module gateway/session-prewarm
 */

import type { voice } from '@livekit/agents';
import { PREWARM_TIMEOUT_MS } from '../../../config/timeouts.js';
import { getLogger } from '../../../utils/safe-logger.js';
import { cancelledSessions, markSessionReady } from './session-state.js';

const log = getLogger();

/**
 * Prewarm the session - marks session as ready on success.
 * SAFETY: Checks for session cancellation to prevent orphaned prewarms.
 */
export async function prewarmSession(
  session: voice.AgentSession,
  sessionId: string
): Promise<boolean> {
  const startTime = Date.now();

  if (cancelledSessions.has(sessionId)) {
    log.warn({ sessionId }, '⚠️ [GATEWAY] Prewarm aborted - session already cancelled');
    return false;
  }

  const envValue = process.env.SKIP_PREWARM_GENERATEREPLY;
  const skipPrewarmGenerateReply = envValue !== 'false';

  process.stderr.write(
    `\n🔥 [PREWARM DEBUG] SKIP_PREWARM_GENERATEREPLY env="${envValue}" → mode=${skipPrewarmGenerateReply ? 'QUICK' : 'FULL'}\n`
  );

  if (skipPrewarmGenerateReply) {
    log.info({ sessionId }, '🔥 [GATEWAY] Starting session prewarm (QUICK MODE)...');
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 50);
    });

    if (cancelledSessions.has(sessionId)) {
      log.warn({ sessionId }, '⚠️ [GATEWAY] Prewarm cancelled during delay');
      return false;
    }

    markSessionReady(sessionId);
    log.info(
      { sessionId, durationMs: Date.now() - startTime },
      '🔥 [GATEWAY] Prewarm complete (QUICK MODE - lazy connection)'
    );
    return true;
  }

  log.info({ sessionId }, '🔥 [GATEWAY] Starting FULL prewarm (establishing Gemini connection)...');
  process.stderr.write(
    `\n⚠️ [PREWARM DEBUG] FULL prewarm starting - Gemini will receive audio during this phase!\n`
  );
  process.stderr.write(`⚠️ [PREWARM DEBUG] Any audio picked up now will trigger Gemini response\n`);

  let prewarmHandle: ReturnType<typeof session.generateReply> | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        if (prewarmHandle) {
          try {
            session.interrupt();
            log.debug({ sessionId }, '🛑 [GATEWAY] Prewarm handle interrupted on timeout');
          } catch (interruptErr) {
            log.debug(
              { error: String(interruptErr) },
              '🔇 [GATEWAY] Prewarm interrupt failed (non-critical)'
            );
          }
        }
        reject(new Error(`Prewarm timeout (${PREWARM_TIMEOUT_MS / 1000}s)`));
      }, PREWARM_TIMEOUT_MS);
    });

    const prewarmPromise = (async () => {
      if (cancelledSessions.has(sessionId)) {
        throw new Error('Session cancelled during prewarm');
      }

      prewarmHandle = session.generateReply({
        instructions: ' ',
        allowInterruptions: true,
      });
      await prewarmHandle.waitForPlayout();
    })();

    prewarmPromise.catch((err: Error) => {
      log.debug({ error: err.message }, '🔇 [GATEWAY] Swallowed prewarm rejection');
    });

    await Promise.race([prewarmPromise, timeoutPromise]);
    if (timeoutId) clearTimeout(timeoutId);

    if (cancelledSessions.has(sessionId)) {
      log.warn(
        { sessionId, durationMs: Date.now() - startTime },
        '⚠️ [GATEWAY] Prewarm completed but session was cancelled - not marking ready'
      );
      return false;
    }

    markSessionReady(sessionId);
    log.info(
      { sessionId, durationMs: Date.now() - startTime },
      '🔥 [GATEWAY] FULL prewarm complete - Gemini connection established'
    );
    return true;
  } catch (error) {
    if (timeoutId) clearTimeout(timeoutId);

    const errorMsg = error instanceof Error ? error.message : String(error);
    if (errorMsg.includes('cancelled')) {
      log.debug({ sessionId }, '🔇 [GATEWAY] Prewarm cancelled (session ended)');
    } else if (errorMsg.includes('timeout')) {
      markSessionReady(sessionId);
      log.info(
        { sessionId, durationMs: Date.now() - startTime, error: errorMsg },
        '⚠️ [GATEWAY] Prewarm timeout - session marked ready for lazy connection'
      );
    } else {
      log.warn({ sessionId, error: errorMsg }, '⚠️ [GATEWAY] Prewarm failed');
    }
    return false;
  }
}

/**
 * Fire-and-forget prewarm (for fast startup).
 * Marks session as ready in background when complete.
 */
export function prewarmSessionAsync(session: voice.AgentSession, sessionId: string): void {
  if (cancelledSessions.has(sessionId)) {
    log.debug({ sessionId }, '🔇 [GATEWAY] Skipping async prewarm - session cancelled');
    return;
  }

  log.info({ sessionId }, '🔥 [GATEWAY] Starting async prewarm...');
  prewarmSession(session, sessionId)
    .then((success) => {
      if (!success && !cancelledSessions.has(sessionId)) {
        log.warn({ sessionId }, '⚠️ [GATEWAY] Async prewarm failed - session may be slow');
      }
    })
    .catch((err) => {
      log.debug({ error: String(err) }, '🔇 [GATEWAY] Async prewarm error');
    });
}
