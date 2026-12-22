/**
 * Non-blocking per-session live voice turn hook for Frontier 2027 Cognitive Loop.
 *
 * Reads `bogle_users/{uid}/frontier_cognitive/state` once per call lazily via a
 * WeakMap (same zero-latency pattern as `style-profile.ts`): turn 1 starts the
 * read and returns `''`, subsequent turns compute `buildFrontierTurnDirective`
 * synchronously from the cached state. A user with no stored state gets no directive.
 *
 * Strictly off unless `FRONTIER_COGNITIVE_LOOP=on` (byte-identical off behavior),
 * fails closed for minor-held / safety-held sessions (`writeHeld`), and is
 * suppressed whenever a turn carries crisis, support, heavy-moment, or careful
 * holds. Failed preloads are cached for the call so subsequent turns do not
 * retry Firestore or spam warnings.
 *
 * @module agents/personas/frontier-turn-directive
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  buildFrontierTurnDirective,
  isValidUserId,
  loadStoredCognitiveState,
} from '../../services/cognitive-loop/index.js';
import { writeHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'FrontierTurnDirective' });

type CognitiveState = Parameters<typeof buildFrontierTurnDirective>[0];
type SessionCacheEntry =
  { state: CognitiveState } | { loading: Promise<void> } | { failed: true } | { absent: true };

const sessionStates = new WeakMap<object, SessionCacheEntry>();

function extractUserId(session: object): string | null {
  const userData = (session as { userData?: unknown }).userData;
  if (typeof userData !== 'object' || userData === null) return null;
  const uid = (userData as { userId?: unknown }).userId;
  return typeof uid === 'string' && isValidUserId(uid) ? uid : null;
}

function extractSessionId(session: object): string | undefined {
  const services = (session as { userData?: { services?: { sessionId?: unknown } } }).userData
    ?.services;
  return typeof services?.sessionId === 'string' && services.sessionId
    ? services.sessionId
    : undefined;
}

function isSessionMinorFlagged(session: object): boolean {
  const userData = (session as { userData?: { minorHeld?: unknown } }).userData;
  return userData?.minorHeld === true;
}

/**
 * Returns a compact, natural-language Frontier 2027 coaching directive for the
 * current voice turn, or `''` when disabled, loading, minor-held, or suppressed.
 */
export function frontierTurnHint(
  session: object,
  utteranceText: string,
  opts?: { careful?: boolean; minorHeld?: boolean; dbOverride?: Firestore | null; nowIso?: string },
  env: Env = process.env
): string {
  if (!flagOn('FRONTIER_COGNITIVE_LOOP', env)) return '';
  if (opts?.careful) return '';
  if (!utteranceText.trim()) return '';

  const userId = extractUserId(session);
  if (!userId) return '';

  const sessionId = extractSessionId(session);
  if (opts?.minorHeld || isSessionMinorFlagged(session) || writeHeld(userId, sessionId, env)) {
    return '';
  }

  const cached = sessionStates.get(session);
  if (!cached) {
    // Only a stored state steers a turn: a caller who never used the loop gets no directive
    // (the default state would ask every ordinary turn for a two-minute next step).
    const loading = loadStoredCognitiveState(userId, opts?.dbOverride)
      .then((state) => {
        sessionStates.set(session, state ? { state } : { absent: true });
      })
      .catch((err: unknown) => {
        sessionStates.set(session, { failed: true });
        log.warn(
          { error: err instanceof Error ? err.message : 'unknown' },
          'Frontier cognitive state preload failed'
        );
      });
    sessionStates.set(session, { loading });
    return '';
  }

  if (!('state' in cached)) return '';

  const directive = buildFrontierTurnDirective(cached.state, {
    utteranceText,
    nowIso: opts?.nowIso,
  });
  return directive.promptDirective;
}
