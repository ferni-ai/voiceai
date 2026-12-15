/**
 * Callback opportunity session counts
 *
 * The context builder that surfaced callback opportunities has been removed, so nothing
 * writes these counts now; the clear function and its map stay until their call site
 * is removed.
 *
 * @module intelligence/context-builders/relationship/callback-opportunities
 */

// Callbacks surfaced per session, keyed by `${userId}_${sessionId}`
const sessionCallbackCounts = new Map<string, number>();

/**
 * Clear session callback counts (call at session end)
 */
export function clearSessionCallbackCount(userId: string, sessionId: string): void {
  const sessionKey = `${userId}_${sessionId}`;
  sessionCallbackCounts.delete(sessionKey);
}
