/**
 * After-call task that scores a caller's spoken 1-5 ratings for the 2-question life-outcome
 * micro check-in and records the delta into `bogle_users/{uid}/life_outcomes` + BigQuery
 * `ferni_events.followthrough_outcomes`.
 *
 * Fail-closed on LIFE_OUTCOME_LEDGER off (zero I/O), non-member identity, minor-care hold,
 * active safety risk, missing consent, or calls where the check-in was not asked or answered.
 *
 * @module services/outcomes/after-call-outcome
 */
import type { Firestore } from '@google-cloud/firestore';

import { flagOn, type Env } from '../../config/env-flag.js';
import { writeHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isMemberIdentity } from '../identity/member-identity.js';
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

const CHECKIN_ASSISTANT_RE =
  /one[- ]to[- ]five|steady and grounded|connected have you felt|quick check-?in/i;
const REFUSAL_RE =
  /\b(?:not right now|maybe another time|another time|need to run|have to run|got to go|gotta go|skip(?:\s+that|\s+it)?|pass\s+on|rather not)\b/i;
const SCALE_PHRASE_RE =
  /\b(?:one|1)(?:\s*-\s*to\s*-\s*|\s+to\s+|\s*[-–—]\s*)(?:five|5)\b|(?:\bout\s+of|\/)\s*(?:five|5)\b/gi;
const DECIMAL_RE = /\b\d+\.\d+\b/g;
const IDIOM_ONE_RE = /\b(?:no|that|this|another|good|which|every|some|any)\s+one\b|\bone\s+of\b/gi;
const UNIT_NUMBER_RE =
  /\b(?:[1-5]|one|two|three|four|five)\s+(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|times?|things?|meetings?|errands?|people|friends?|o['’]?clock|am|pm)\b/gi;
const RATING_TOKEN_RE = /\b(?:([1-5])|(one|two|three|four|five))\b/gi;

function extractRatingsFromText(text: string): number[] {
  if (REFUSAL_RE.test(text)) return [];
  const cleaned = text
    .replace(DECIMAL_RE, ' ')
    .replace(SCALE_PHRASE_RE, ' ')
    .replace(IDIOM_ONE_RE, ' ')
    .replace(UNIT_NUMBER_RE, ' ');
  const ratings: number[] = [];
  for (const match of cleaned.matchAll(RATING_TOKEN_RE)) {
    const rawDigit = match[1];
    const rawWord = match[2]?.toLowerCase();
    const score = rawDigit ? Number(rawDigit) : rawWord ? WORD_TO_SCORE[rawWord] : undefined;
    if (score !== undefined && score >= 1 && score <= 5) ratings.push(score);
  }
  return ratings;
}

interface ParsedCheckin {
  readonly asked: boolean;
  readonly ratings: {
    readonly wellbeingScore: number;
    readonly socialVitalityScore: number;
  } | null;
}

/**
 * Deterministically parses the caller's two 1-5 micro check-in ratings strictly after Ferni
 * actually asked the check-in. Returns `asked: false` if Ferni skipped asking.
 */
function parseMicroCheckin(turns: readonly AfterCallTurn[]): ParsedCheckin {
  const startIdx = turns.findIndex(
    (t) => t.role !== 'user' && CHECKIN_ASSISTANT_RE.test(t.content ?? '')
  );
  if (startIdx < 0) return { asked: false, ratings: null };

  const scores: number[] = [];
  let sawAssistantAfterQ1 = false;
  for (let i = startIdx + 1; i < turns.length; i++) {
    const turn = turns[i];
    const text = turn?.content?.trim();
    if (!turn || !text) continue;
    if (turn.role !== 'user') {
      if (scores.length === 1) sawAssistantAfterQ1 = true;
      continue;
    }
    if (REFUSAL_RE.test(text)) return { asked: true, ratings: null };
    const found = extractRatingsFromText(text);
    const [first, second] = found;
    if (first === undefined) continue;
    if (scores.length === 0) {
      if (second !== undefined) {
        return { asked: true, ratings: { wellbeingScore: first, socialVitalityScore: second } };
      }
      scores.push(first);
    } else if (!sawAssistantAfterQ1) {
      scores[0] = first;
    } else {
      const wellbeingScore = scores[0];
      if (wellbeingScore !== undefined) {
        return { asked: true, ratings: { wellbeingScore, socialVitalityScore: first } };
      }
    }
  }
  return { asked: true, ratings: null };
}

function sanitizeSessionEntryId(sessionId: string): string {
  const clean = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `mc_${clean || 'call'}`;
}

/** Delegates transcript-level safety check exclusively to `services/safety/index.ts`. */
function safetyRiskInTranscript(turns: readonly AfterCallTurn[]): boolean {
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

/** After-call task: validates gates synchronously before I/O, parses ratings, writes ledger + BQ. */
export async function recordLifeOutcomeAfterCall(
  ctx: AfterCallContext,
  deps: AfterCallOutcomeDeps = {}
): Promise<void> {
  const promptRecord = takeCheckinSessionState(ctx.sessionId);
  const env = deps.env ?? process.env;
  if (!flagOn('LIFE_OUTCOME_LEDGER', env)) return;
  if (!isMemberIdentity(ctx.userId)) return;
  if (writeHeld(ctx.userId, ctx.sessionId, env)) return;

  const safetyHeld =
    (deps.crisisRisk ?? crisisRiskThisCall)(ctx.sessionId) || safetyRiskInTranscript(ctx.turns);
  if (safetyHeld) {
    log.info({ sessionId: ctx.sessionId }, 'LIFE_OUTCOME_SKIPPED_CRISIS');
    return;
  }

  const state = await (deps.readState ?? (async (uid) => readCheckinState(uid, deps.db)))(
    ctx.userId
  );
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
  const parsed = parseMicroCheckin(ctx.turns);
  if (!parsed.asked) {
    if (state.lastCallHadCheckin) {
      await saveState(ctx.userId, {
        lastCheckinAtMs: state.lastCheckinAtMs,
        lastCallHadCheckin: false,
        priorCompositeBaseline: state.priorCompositeBaseline,
      });
    }
    log.info({ sessionId: ctx.sessionId }, 'LIFE_OUTCOME_NOT_ASKED');
    return;
  }

  const now = (deps.now ?? (() => new Date()))();
  if (!parsed.ratings) {
    await saveState(ctx.userId, {
      lastCheckinAtMs: state.lastCheckinAtMs,
      lastCallHadCheckin: true,
      priorCompositeBaseline: state.priorCompositeBaseline,
    });
    log.info({ sessionId: ctx.sessionId }, 'LIFE_OUTCOME_UNANSWERED');
    return;
  }

  const scored = scoreMicroCheckinResponse({
    wellbeingScore: parsed.ratings.wellbeingScore,
    socialVitalityScore: parsed.ratings.socialVitalityScore,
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
