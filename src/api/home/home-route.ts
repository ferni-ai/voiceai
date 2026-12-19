/**
 * GET /api/home?tz=<IANA>: Home Screen greeting for the signed-in person,
 * matching `apps/ios-native/Packages/FerniKit/Sources/FerniKit/HomeLine.swift`.
 *
 * Wire shape:
 *   { "greeting": { "kind": "followUp" | "firstVisit" | "timeOfDay", "text"?: string, "topicId"?: string } }
 *
 * Guardrails:
 * - Off unless `API_HOME=on` (off -> unclaimed -> 404).
 * - Verified Firebase sign-in only (API keys / dev headers get 401).
 * - Never cached (`Cache-Control: no-store`).
 * - Read-only: uses `loadOpenerPick` without marking a follow-up surfaced.
 * - Fails closed on crisis (`hadRecentCrisis`), unreadable forgotten topics,
 *   heavy/sensitive topics (`isLightTopic`), or text > 160 characters.
 *
 * @module api/home/home-route
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn, type Env } from '../../config/env-flag.js';
import { hadRecentCrisis } from '../../intelligence/pondering/index.js';
import { loadOpenerPick, type OpenerPickRead } from '../../services/follow-through/index.js';
import { errorClass } from '../../utils/error-class.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { requireAuth, type AuthContext } from '../auth-middleware.js';
import { API_ERRORS } from '../error-messages.js';
import { sendError, sendJSON } from '../helpers.js';
import { isLightTopic } from './light-topic.js';

const log = createLogger({ module: 'home-route' });

export const HOME_ROUTE_PATH = '/api/home';
/** Matches HomeLineStore.maxText in FerniKit. */
export const HOME_MAX_TEXT_LENGTH = 160;

export type HomeGreeting =
  | { readonly kind: 'followUp'; readonly text: string; readonly topicId: string }
  | { readonly kind: 'firstVisit' }
  | { readonly kind: 'timeOfDay' };

export interface HomePayload {
  readonly greeting: HomeGreeting;
}

export interface HomeRouteDeps {
  recentCrisis: (userId: string, now: Date) => Promise<boolean>;
  pickOpener: (userId: string, now: Date) => Promise<OpenerPickRead>;
  hasPriorHistory: (userId: string) => Promise<boolean>;
}

/** True when this path is `/api/home` and `API_HOME` is enabled. */
export function isHomeRoute(pathname: string, env: Env = process.env): boolean {
  return pathname === HOME_ROUTE_PATH && flagOn('API_HOME', env);
}

/** Pure selector for the semi-public Home Screen greeting. */
export function buildHomePayload(input: {
  readonly recentCrisis: boolean;
  readonly openerPick: OpenerPickRead;
  readonly hasPriorHistory: boolean;
}): HomePayload {
  if (input.recentCrisis) {
    return { greeting: { kind: 'timeOfDay' } };
  }

  if (input.openerPick.status === 'ok' && input.openerPick.picked) {
    const text = input.openerPick.picked.text.trim();
    if (text.length > 0 && text.length <= HOME_MAX_TEXT_LENGTH && isLightTopic(text)) {
      return {
        greeting: {
          kind: 'followUp',
          text,
          topicId: input.openerPick.picked.id,
        },
      };
    }
  }

  if (!input.hasPriorHistory && input.openerPick.live === 0) {
    return { greeting: { kind: 'firstVisit' } };
  }

  return { greeting: { kind: 'timeOfDay' } };
}

async function firestoreHomeDeps(): Promise<HomeRouteDeps> {
  const [{ firestoreFollowUpStore }, { getConversationHistoryService }] = await Promise.all([
    import('../../services/stores/follow-through-store.js'),
    import('../../services/stores/conversation-history.js'),
  ]);
  const followUpStore = firestoreFollowUpStore();
  if (!followUpStore) throw new Error('Follow-through store unavailable');
  const historyService = getConversationHistoryService();

  return {
    recentCrisis: async (userId, now) => {
      const db = getFirestoreDb();
      return db ? hadRecentCrisis(db, userId, now) : false;
    },
    pickOpener: async (userId, now) => loadOpenerPick({ userId, store: followUpStore, now }),
    hasPriorHistory: async (userId) => {
      const history = await historyService.getHistory(userId, 1);
      return history.totalSessions > 0 || history.sessions.length > 0;
    },
  };
}

/**
 * Handles `GET /api/home`. Returns `false` (writes nothing) when the route
 * does not match or `API_HOME` is off.
 */
export async function handleHomeRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  opts: {
    authenticate?: (req: IncomingMessage, res: ServerResponse) => Promise<AuthContext | null>;
    deps?: () => Promise<HomeRouteDeps>;
    env?: Env;
    now?: () => Date;
  } = {}
): Promise<boolean> {
  if (!isHomeRoute(pathname, opts.env) || req.method !== 'GET') return false;

  const auth = await (opts.authenticate ?? requireAuth)(req, res);
  if (!auth) return true; // 401 already sent
  if (auth.authMethod !== 'firebase') {
    sendError(res, API_ERRORS.USER_ID_REQUIRED, 401);
    return true;
  }

  const now = opts.now?.() ?? new Date();
  const { userId } = auth;
  try {
    const deps = await (opts.deps ?? firestoreHomeDeps)();
    const [recentCrisis, openerPick, hasPriorHistory] = await Promise.all([
      deps.recentCrisis(userId, now),
      deps.pickOpener(userId, now),
      deps.hasPriorHistory(userId),
    ]);
    sendJSON(res, buildHomePayload({ recentCrisis, openerPick, hasPriorHistory }));
  } catch (error) {
    log.error({ error: errorClass(error), userId }, 'Could not load home greeting');
    sendJSON(res, { error: "Couldn't load your home greeting right now" }, 503);
  }
  return true;
}
