/**
 * GOOD_NEWS_CALLBACK (off by default): a win the caller told Ferni comes back
 * about a week later, the way a friend asks "how's the new job, a week in?".
 * Bigger-lives move 16 (#6481): GOOD_NEWS_BIGGER answers good news in the
 * moment (active-constructive responding, Gable 2004); its TODO was keeping
 * the win so a later call can mark it. This is that, with no new store: the
 * win becomes one follow-up (services/follow-through) in the caller's own
 * words, due seven days after the call, so the follow-through opener raises
 * it once at the right moment and it closes like any other.
 *
 * Which win: the first caller turn the director's own conservative reading
 * calls good news (callerGoodNews, emotion-lift.ts: no "but", nothing only
 * hoped for, no irony, nothing heavy in the turns before). One per call.
 *
 * Skipped: a call with crisis risk noted, a caller who isn't the account's
 * proven owner (an on-behalf call, an unrecognised phone caller, an eval
 * user), an unknown time zone, and a win about a topic they asked Ferni to
 * forget. The follow-up's source is the call, so a rerun never makes it twice.
 *
 * @module agents/good-news-callback
 */
import { flagOn, type Env } from '../config/env-flag.js';
import { forgottenInProcess, forgottenTopicsOrNull, isForgotten } from '../memory/index.js';
import type { FollowUpStore, NewFollowUp } from '../services/follow-through/index.js';
import { envForCaller, type CohortStore } from '../services/platform/cohort-flags.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { crisisRiskThisCall } from '../services/safety/index.js';
import type { AfterCallContext, AfterCallTurn } from '../services/session/after-call-tasks.js';
import { createFollowUpStore } from '../services/stores/follow-through-store.js';
import { callerGoodNews } from '../speech/tts-gateway/director/emotion-lift.js';
import { getFirestoreDb } from '../utils/firestore-utils.js';
import { createLogger } from '../utils/safe-logger.js';
import { isOwnAccountId } from './follow-through-import.js';

const log = createLogger({ module: 'GoodNewsCallback' });

export const GOOD_NEWS_CALLBACK_TASK = 'good-news-callback';

/** How long after the call the win comes back. */
const CALLBACK_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/** The win is kept in their words, cut at a word boundary to this length. */
const MAX_WIN_CHARS = 200;

function goodNewsCallbackOn(env: Env = process.env): boolean {
  return flagOn('GOOD_NEWS_CALLBACK', env);
}

/** The caller's first good-news turn on the call, in their words, or null. */
function winOf(turns: readonly AfterCallTurn[]): string | null {
  const said = turns.filter((t) => t.role === 'user').map((t) => t.content.trim());
  const i = said.findIndex((t, n) => !!t && callerGoodNews(t, said.slice(0, n)));
  if (i < 0) return null;
  const win = said[i];
  if (win.length <= MAX_WIN_CHARS) return win;
  const cut = win.slice(0, MAX_WIN_CHARS);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).trim();
}

/** The follow-up that brings this call's win back a week later. */
function winFollowUp(
  ctx: Pick<AfterCallContext, 'userId' | 'sessionId' | 'startedAt'>,
  win: string,
  zone: string
): NewFollowUp {
  return {
    userId: ctx.userId,
    kind: 'thread',
    text: win,
    dueAt: new Date(ctx.startedAt.getTime() + CALLBACK_AFTER_MS).toISOString(),
    zone,
    repeat: null,
    source: { store: 'good-news', ref: ctx.sessionId },
  };
}

export interface CallbackDeps {
  env?: Env;
  cohorts?: CohortStore;
  /** Whether this session's caller is the account's proven owner. Without one, nobody is. */
  verifiedOwner?: (sessionId: string) => boolean;
  /** Null where there is no Firestore. */
  store?: () => Pick<FollowUpStore, 'open'> | null;
  forgotten?: (userId: string) => Promise<readonly string[] | null>;
  /** Crisis risk on the call, reads in flight included (crisisRiskThisCall). */
  riskNoted?: (sessionId: string) => boolean;
  now?: () => Date;
}

export type CallbackOutcome =
  | { kept: true }
  | {
      kept: false;
      reason: 'flag-off' | 'not-owner' | 'crisis' | 'no-zone' | 'no-win' | 'forgotten' | 'no-store';
    };

function firestoreStore(): Pick<FollowUpStore, 'open'> | null {
  const db = getFirestoreDb();
  return db ? createFollowUpStore(db) : null;
}

/**
 * Crisis risk on the call, a read still in flight, or a risk read that failed: keep no win in
 * any of them. A failed or timed-out classifier read is noted as risk (crisis-call-risk.ts).
 */
function riskOrUnknown(sessionId: string, riskNoted = crisisRiskThisCall): boolean {
  try {
    return riskNoted(sessionId);
  } catch (error) {
    log.warn({ error: String(error), sessionId }, 'Crisis risk unreadable, no win kept');
    return true;
  }
}

export async function keepWinAfterCall(
  ctx: Pick<AfterCallContext, 'userId' | 'sessionId' | 'turns' | 'startedAt' | 'timezone'>,
  deps: CallbackDeps = {}
): Promise<CallbackOutcome> {
  // As this caller's call had it: process.env may hold the next caller's (cohort-flags.ts).
  const env = await envForCaller(ctx.userId, { env: deps.env, store: deps.cohorts });
  if (!goodNewsCallbackOn(env)) return { kept: false, reason: 'flag-off' };
  const verified = deps.verifiedOwner ?? (() => false);
  if (!isOwnAccountId(ctx.userId) || !verified(ctx.sessionId))
    return { kept: false, reason: 'not-owner' };
  if (riskOrUnknown(ctx.sessionId, deps.riskNoted)) return { kept: false, reason: 'crisis' };
  if (!ctx.timezone) return { kept: false, reason: 'no-zone' };
  const win = winOf(ctx.turns);
  if (!win) return { kept: false, reason: 'no-win' };
  // Unreadable forgotten topics: keep nothing rather than risk a forgotten one.
  const stored = await (deps.forgotten ?? forgottenTopicsOrNull)(ctx.userId);
  if (!stored || isForgotten(win, [...stored, ...forgottenInProcess(ctx.userId)]))
    return { kept: false, reason: 'forgotten' };
  const store = (deps.store ?? firestoreStore)();
  if (!store) return { kept: false, reason: 'no-store' };
  await store.open(winFollowUp(ctx, win, ctx.timezone), (deps.now ?? (() => new Date()))());
  log.info(
    { sessionId: ctx.sessionId, behaviour: 'good_news_callback' },
    'Win kept for a callback'
  );
  return { kept: true };
}
