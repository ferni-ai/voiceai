/**
 * How the caller took Ferni's replies, judged from their next turn: a laugh or
 * "exactly" means a reply landed; "that's not what I said" or "I already told
 * you" means it missed. A score from real calls that no LLM judge controls
 * (move 1 of docs/plans/2026-12-28-intelligence-breakthrough.md).
 *
 * Flattery guard: "exactly" right after Ferni agreed with them may only mean he
 * agreed, so it is counted apart (agreedOnly), never as landed. A laugh still
 * counts.
 *
 * REACTION_SCORE=on (off by default) logs one line of counts at the end of a
 * call. The line holds no ids and no words, not even the phrase that matched,
 * and nothing is saved. It carries no trace or span id either, even with
 * VOICE_DISTRIBUTED_TRACING on, so it can't be joined to the call's other
 * lines. Calls without a real account (ephemeral, anonymous,
 * on-behalf, placeholder ids) are left out. Crisis-held and care-held calls
 * never reach after-call tasks.
 *
 * @module agents/personas/reply-reactions
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { UNTRACED_LOG_FIELDS } from '../../utils/logger-trace-context.js';
import { createLogger } from '../../utils/safe-logger.js';
import { namesNoAccount } from '../../utils/synthetic-user.js';
import { isCorrection } from './correction-repair.js';
import type { MoveLog } from './move-log.js';

const log = createLogger({ module: 'reply-reactions' });

export function reactionScoreEnabled(env: Env = process.env): boolean {
  return flagOn('REACTION_SCORE', env);
}

/** The caller says the reply fit: agreement with what Ferni said, or that it helped. */
const AFFIRMED =
  /\b(?:exactly|that'?s (?:it|exactly it|so true|so right|a good point|a great point)|so true|you get it|you got it|good point|fair point|great point|that helps|that (?:really )?makes (?:so much |a lot of )?sense|i love that|oh i like that|never thought of (?:it|that))\b/i;

/** The caller says Ferni wasn't listening. */
const COMPLAINT =
  /\b(?:i (?:already|just) (?:told|said|asked)|you'?re not listening|you (?:already|just) asked|not what i asked|that'?s not what i asked|you'?re not getting it|you don'?t get it|come again)\b|^\W*(?:sorry,?\s*)?what\W*$/i;

/** Ferni going along with them: an "exactly" after this may be the caller hearing their own view. */
const AGREES =
  /\b(?:you'?re (?:so |totally |absolutely |completely )?right|i (?:totally |completely |fully )?agree|great idea|good call|exactly right|that makes (?:total|perfect) sense|you nailed it)\b/i;

export function affirmed(text: string): boolean {
  return AFFIRMED.test(text);
}

/** They corrected or complained about the reply they heard (`ferni`, his last line). */
export function corrected(text: string, ferni: string): boolean {
  return COMPLAINT.test(text) || isCorrection(text, ferni ? [ferni] : []);
}

export function agrees(reply: string): boolean {
  return AGREES.test(reply);
}

export interface ReactionTally {
  /** Replies the caller answered. */
  scored: number;
  landed: number;
  missed: number;
  /** "Exactly" after Ferni agreed, with no laugh: not counted as landed. */
  agreedOnly: number;
}

/** Each reply against the caller turn after it. */
export function tallyReactions(moveLog: Pick<MoveLog, 'entries'>): ReactionTally {
  const t: ReactionTally = { scored: 0, landed: 0, missed: 0, agreedOnly: 0 };
  const { entries } = moveLog;
  for (let i = 0; i + 1 < entries.length; i++) {
    if (!entries[i].replied) continue;
    const next = entries[i + 1].caller;
    t.scored++;
    if (next.corrected) t.missed++;
    else if (next.laughed) t.landed++;
    else if (next.affirmed) {
      if (entries[i].agreed) t.agreedOnly++;
      else t.landed++;
    }
  }
  return t;
}

/** The end-of-call line: counts only. */
export function logReactions(
  userId: string,
  moveLog: Pick<MoveLog, 'entries'>,
  env: Env = process.env
): ReactionTally | null {
  if (!reactionScoreEnabled(env) || namesNoAccount(userId)) return null;
  const tally = tallyReactions(moveLog);
  if (tally.scored > 0) log.info({ ...tally, ...UNTRACED_LOG_FIELDS }, 'REACTION_SCORE');
  return tally;
}
