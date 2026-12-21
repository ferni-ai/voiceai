/**
 * Tool timing store
 *
 * Records recent tool execution timings per session. The context builder that read
 * them has been removed, so nothing reads them now; the recorder and its per-session
 * cleanup stay until their call sites are removed together.
 *
 * @module tool-timing-context
 */

import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'context:tool-timing' });

// ============================================================================
// SESSION-SCOPED TIMING STORAGE
// ============================================================================

interface ToolTiming {
  toolName: string;
  durationMs: number;
  completedAt: number;
  userEmotion?: string;
}

const sessionToolTimings = new Map<string, ToolTiming[]>();

/**
 * Record a tool execution timing. Call this when a tool completes.
 */
export function recordToolTiming(
  sessionId: string,
  toolName: string,
  durationMs: number,
  userEmotion?: string
): void {
  const timings = sessionToolTimings.get(sessionId) || [];

  timings.push({
    toolName,
    durationMs,
    completedAt: Date.now(),
    userEmotion,
  });

  // Keep only last 5 tool timings
  if (timings.length > 5) {
    timings.shift();
  }

  sessionToolTimings.set(sessionId, timings);

  log.debug({ sessionId, toolName, durationMs }, 'Recorded tool timing for context injection');
}

/**
 * Clear tool timings for a session.
 */
export function clearToolTimings(sessionId: string): void {
  sessionToolTimings.delete(sessionId);
}
