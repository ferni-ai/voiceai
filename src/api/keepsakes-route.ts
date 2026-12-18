/**
 * GET /api/keepsakes: signed-in person's "What shifted today" cards and
 * monthly "Who you are becoming" narrative letters.
 *
 * Off unless KEEPSAKE_ARTIFACTS=on (404 when off). Firebase sign-in only;
 * filters every returned card and letter against forgotten topics before sending.
 *
 * @module api/keepsakes-route
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn, type Env } from '../config/env-flag.js';
import type { MonthlyBecomingLetter, WhatShiftedCard } from '../services/coaching/index.js';
import { errorClass } from '../utils/error-class.js';
import { createLogger } from '../utils/safe-logger.js';
import { requireAuth } from './auth-middleware.js';
import { API_ERRORS } from './error-messages.js';
import { firestoreHoldingDeps } from './follow-through-upcoming-deps.js';
import { sendError, sendJSON } from './helpers.js';

const log = createLogger({ module: 'keepsakes-route' });

export interface KeepsakesDeps {
  listCards: (userId: string) => Promise<readonly WhatShiftedCard[]>;
  listLetters: (userId: string) => Promise<readonly MonthlyBecomingLetter[]>;
  forgottenMatcher: (userId: string) => Promise<(text: string) => boolean>;
}

interface KeepsakesPayload {
  readonly cards: readonly WhatShiftedCard[];
  readonly letters: readonly MonthlyBecomingLetter[];
  readonly asOf: string;
}

export function isKeepsakesRoute(pathname: string, env: Env = process.env): boolean {
  return pathname === '/api/keepsakes' && flagOn('KEEPSAKE_ARTIFACTS', env);
}

/** Pure filter removing any card or letter mentioning a forgotten topic. */
function buildKeepsakesPayload(input: {
  cards: readonly WhatShiftedCard[];
  letters: readonly MonthlyBecomingLetter[];
  forgotten: (text: string) => boolean;
  now: Date;
}): KeepsakesPayload {
  const cards = input.cards.filter(
    (c) =>
      !input.forgotten(c.whatWeNamed) &&
      !input.forgotten(c.whatShifted) &&
      (!c.oneTinyStep || !input.forgotten(c.oneTinyStep))
  );
  const letters = input.letters.filter((l) => !l.paragraphs.some((p) => input.forgotten(p)));
  return { cards, letters, asOf: input.now.toISOString() };
}

async function firestoreKeepsakesDeps(): Promise<KeepsakesDeps> {
  const [holding, { firestoreKeepsakesStore }] = await Promise.all([
    firestoreHoldingDeps(),
    import('../services/stores/keepsakes-store.js'),
  ]);
  const store = firestoreKeepsakesStore();
  if (!store) throw new Error('Keepsakes store unavailable');
  return {
    listCards: async (userId) => store.listCards(userId),
    listLetters: async (userId) => store.listLetters(userId),
    forgottenMatcher: holding.forgottenMatcher,
  };
}

export async function handleKeepsakes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  opts: { deps?: () => Promise<KeepsakesDeps>; env?: Env; now?: () => Date } = {}
): Promise<boolean> {
  if (!isKeepsakesRoute(pathname, opts.env) || req.method !== 'GET') return false;
  const auth = await requireAuth(req, res);
  if (!auth) return true;
  if (auth.authMethod !== 'firebase') {
    sendError(res, API_ERRORS.USER_ID_REQUIRED, 401);
    return true;
  }
  const now = opts.now?.() ?? new Date();
  try {
    const deps = await (opts.deps ?? firestoreKeepsakesDeps)();
    const [cards, letters, forgotten] = await Promise.all([
      deps.listCards(auth.userId),
      deps.listLetters(auth.userId),
      deps.forgottenMatcher(auth.userId),
    ]);
    sendJSON(res, buildKeepsakesPayload({ cards, letters, forgotten, now }));
  } catch (error) {
    log.error({ error: errorClass(error), userId: auth.userId }, 'Could not load keepsakes');
    sendJSON(res, { error: "Couldn't load keepsakes right now" }, 503);
  }
  return true;
}
