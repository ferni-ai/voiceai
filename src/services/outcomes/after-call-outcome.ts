/**
 * After-call task that scores a caller's spoken 1-5 ratings for the 2-question life-outcome
 * micro check-in and records the delta into `bogle_users/{uid}/life_outcomes` + BigQuery
 * `ferni_events.followthrough_outcomes`.
 *
 * Fail-closed on LIFE_OUTCOME_LEDGER off, non-member identity, minor-care hold, active crisis,
 * missing consent, or calls where the micro check-in was not prompted or not answered.
 *
 * @module services/outcomes/after-call-outcome
 */
import type { Firestore } from '@google-cloud/firestore';

import { flagOn, type Env } from '../../config/env-flag.js';
import { writeHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isMemberIdentity } from '../identity/member-identity.js';
import { envForCaller, type CohortStore } from '../platform/cohort-flags.js';
import { crisisRiskThisCall, offersCrisisLine, scoreCrisisLanguage } from '../safety/index.js';
import type { AfterCallContext, AfterCallTurn } from '../session/after-call-tasks.js';
import { createFollowthroughBqSink } from './bq-followthrough-sink.js';
import {
  persistCheckinState,
  readCheckinState,
  takeCheckinSessionState,
  type CheckinState,
} from './checkin-state-store.js';
import { recordLifeOutcome, type LifeOutcomeBqRow } from './life-outcome-ledger.js';
import { scoreMicroCheckinResponse } from './outcome-micro-checkin.js';

const log = createLogger({ module: 'after-call-outcome' });

export const LIFE_OUTCOME_TASK = 'life-outcome-ledger';

export interface AfterCallOutcomeDeps {
  readonly db?: Firestore;
  readonly env?: Env;
  readonly cohorts?: CohortStore;
  readonly crisisRisk?: (sessionId: string) => boolean;
  readonly readState?: (userId: string) => Promise<CheckinState>;
  readonly persistState?: (
    userId: string,
    update: {
      readonly lastCheckinAtMs: number | null;
      readonly lastCallHadCheckin: boolean;
      readonly priorCompositeBaseline?: number;
    }
  ) => Promise<boolean>;
  readonly bqSink?: (row: LifeOutcomeBqRow) => Promise<void> | void;
  readonly now?: () => Date;
}

const WORD_TO_SCORE: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
};

const RATING_TOKEN_RE = /\b(?:([1-5])(?:\s*(?:out of|\/)\s*5)?|(one|two|three|four|five))\b/gi;
const CHECKIN_ASSISTANT_RE =
  /one[- ]to[- ]five|steady and grounded|connected have you felt|quick check-?in/i;

function extractRatingsFromText(text: string): number[] {
  const ratings: number[] = [];
  for (const match of text.matchAll(RATING_TOKEN_RE)) {
    const rawDigit = match[1];
    const rawWord = match[2]?.toLowerCase();
    const score = rawDigit ? Number(rawDigit) : rawWord ? WORD_TO_SCORE[rawWord] : undefined;
    if (score !== undefined && score >= 1 && score <= 5) ratings.push(score);
  }
  return ratings;
}

/**
 * Deterministically parses the caller's two 1-5 micro check-in ratings (wellbeing, social vitality)
 * from turns following Ferni's check-in prompt. Returns `null` if two valid ratings are not found.
 */
function parseMicroCheckinRatings(
  turns: readonly AfterCallTurn[]
): { readonly wellbeingScore: number; readonly socialVitalityScore: number } | null {
  const startIdx = turns.findIndex(
    (t) => t.role !== 'user' && CHECKIN_ASSISTANT_RE.test(t.content ?? '')
  );
  const windowTurns = startIdx >= 0 ? turns.slice(startIdx + 1) : turns.slice(-6);
  const scores: number[] = [];
  for (const turn of windowTurns) {
    if (turn.role !== 'user' || !turn.content?.trim()) continue;
    for (const n of extractRatingsFromText(turn.content)) {
      scores.push(n);
      if (scores.length === 2) {
        const [wellbeingScore, socialVitalityScore] = scores;
        if (wellbeingScore !== undefined && socialVitalityScore !== undefined) {
          return { wellbeingScore, socialVitalityScore };
        }
      }
    }
  }
  return null;
}

function sanitizeSessionEntryId(sessionId: string): string {
  const clean = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `mc_${clean || 'call'}`;
}

function hasTranscriptCrisis(turns: readonly AfterCallTurn[]): boolean {
  const said: string[] = [];
  for (const t of turns) {
    const text = (t.content ?? '').trim();
    if (!text) continue;
    if (t.role !== 'user') {
      if (offersCrisisLine(text)) return true;
      continue;
    }
    if (scoreCrisisLanguage(text, undefined, { recentMessages: said.slice(-5) }).isCrisis) {
      return true;
    }
    said.push(text);
  }
  return false;
}

/** After-call task: validates gates, parses spoken 1-5 ratings, writes ledger + BQ row + state. */
export async function recordLifeOutcomeAfterCall(
  ctx: AfterCallContext,
  deps: AfterCallOutcomeDeps = {}
): Promise<void> {
  const promptRecord = takeCheckinSessionState(ctx.sessionId);
  if (!isMemberIdentity(ctx.userId)) return;
  if (writeHeld(ctx.userId, ctx.sessionId)) return;
  const env = await envForCaller(ctx.userId, { env: deps.env, store: deps.cohorts });
  if (!flagOn('LIFE_OUTCOME_LEDGER', env)) return;

  const crisis =
    (deps.crisisRisk ?? crisisRiskThisCall)(ctx.sessionId) || hasTranscriptCrisis(ctx.turns);
  if (crisis) {
    log.info({ sessionId: ctx.sessionId }, 'LIFE_OUTCOME_SKIPPED_CRISIS');
    return;
  }

  const state = await (deps.readState ?? ((uid) => readCheckinState(uid, deps.db)))(ctx.userId);
  if (!state.consented) return;

  const saveState =
    deps.persistState ?? (async (uid, upd) => persistCheckinState(uid, upd, deps.db));
  if (!promptRecord) {
    if (state.lastCallHadCheckin) {
      await saveState(ctx.userId, {
        lastCheckinAtMs: state.lastCheckinAtMs,
        lastCallHadCheckin: false,
        priorCompositeBaseline: state.priorCompositeBaseline,
      });
    }
    return;
  }

  await scoreAndPersistPromptedCheckin(ctx, env, state, promptRecord, saveState, deps);
}

async function scoreAndPersistPromptedCheckin(
  ctx: AfterCallContext,
  env: Env,
  state: CheckinState,
  promptRecord: { readonly priorCompositeBaseline?: number },
  saveState: NonNullable<AfterCallOutcomeDeps['persistState']>,
  deps: AfterCallOutcomeDeps
): Promise<void> {
  const ratings = parseMicroCheckinRatings(ctx.turns);
  const now = (deps.now ?? (() => new Date()))();
  if (!ratings) {
    await saveState(ctx.userId, {
      lastCheckinAtMs: state.lastCheckinAtMs,
      lastCallHadCheckin: true,
      priorCompositeBaseline: state.priorCompositeBaseline,
    });
    log.info({ sessionId: ctx.sessionId }, 'LIFE_OUTCOME_UNANSWERED');
    return;
  }

  const scored = scoreMicroCheckinResponse({
    wellbeingScore: ratings.wellbeingScore,
    socialVitalityScore: ratings.socialVitalityScore,
    priorCompositeBaseline: promptRecord.priorCompositeBaseline ?? state.priorCompositeBaseline,
    recordedAt: now.toISOString(),
  });
  if (!scored.ok) return;

  const entryId = sanitizeSessionEntryId(ctx.sessionId);
  const bqSink = deps.bqSink ?? createFollowthroughBqSink(ctx.userId, entryId, env);
  const res = await recordLifeOutcome(
    {
      userId: ctx.userId,
      entryId,
      domain: 'wellbeing_checkin',
      horizonDays: scored.scored.horizonDays,
      source: 'micro_checkin',
      baselineValue: scored.scored.baselineValue,
      currentValue: scored.scored.currentValue,
      delta: scored.scored.delta,
      sampleDays: 14,
      recordedAt: scored.scored.recordedAt,
      wellbeingScore: scored.scored.wellbeingScore,
      socialVitalityScore: scored.scored.socialVitalityScore,
      consented: true,
      minorHeld: false,
    },
    { db: deps.db, env, bqSink }
  );

  if (res.status === 'recorded') {
    await saveState(ctx.userId, {
      lastCheckinAtMs: now.getTime(),
      lastCallHadCheckin: true,
      priorCompositeBaseline: scored.scored.currentValue,
    });
  }
}
