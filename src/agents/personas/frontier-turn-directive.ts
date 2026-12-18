/**
 * Non-blocking per-session live voice turn hook for Frontier 2027 Cognitive Loop.
 *
 * Reads `bogle_users/{uid}/frontier_cognitive/state` once per call lazily via a
 * WeakMap (same zero-latency pattern as `style-profile.ts`): turn 1 starts the
 * read and returns `''`, subsequent turns compute `buildFrontierTurnDirective`
 * synchronously from the cached state.
 *
 * Strictly off unless `FRONTIER_COGNITIVE_LOOP=on` (byte-identical off behavior),
 * and suppressed whenever a turn carries safety/crisis caution.
 *
 * @module agents/personas/frontier-turn-directive
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  buildFrontierTurnDirective,
  isValidUserId,
  loadUserCognitiveState,
} from '../../services/cognitive-loop/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'FrontierTurnDirective' });

type CognitiveState = Parameters<typeof buildFrontierTurnDirective>[0];
type SessionCacheEntry = { state: CognitiveState } | { loading: Promise<void> };

const sessionStates = new WeakMap<object, SessionCacheEntry>();

function extractUserId(session: object): string | null {
  const userData = (session as { userData?: unknown }).userData;
  if (typeof userData !== 'object' || userData === null) return null;
  const uid = (userData as { userId?: unknown }).userId;
  return typeof uid === 'string' && isValidUserId(uid) ? uid : null;
}

/**
 * Returns a compact, natural-language Frontier 2027 coaching directive for the
 * current voice turn, or `''` when disabled, loading, or suppressed.
 */
export function frontierTurnHint(
  session: object,
  utteranceText: string,
  opts?: { careful?: boolean; dbOverride?: Firestore | null; nowIso?: string },
  env: Env = process.env
): string {
  if (!flagOn('FRONTIER_COGNITIVE_LOOP', env)) return '';
  if (opts?.careful) return '';
  if (!utteranceText.trim()) return '';

  const userId = extractUserId(session);
  if (!userId) return '';

  const cached = sessionStates.get(session);
  if (!cached) {
    const loading = loadUserCognitiveState(userId, opts?.dbOverride)
      .then((state) => {
        sessionStates.set(session, { state });
      })
      .catch((err: unknown) => {
        sessionStates.delete(session);
        log.warn(
          { error: err instanceof Error ? err.message : 'unknown' },
          'Frontier cognitive state preload failed'
        );
      });
    sessionStates.set(session, { loading });
    return '';
  }

  if ('loading' in cached) return '';

  const directive = buildFrontierTurnDirective(cached.state, {
    utteranceText,
    nowIso: opts?.nowIso,
  });
  return directive.promptDirective;
}
