/**
 * The call's reaction score so far, as a band the web app keeps and posts with
 * the after-call taps (POST /api/responsiveness), so taps can be read by band.
 * Sent as the `reaction_band` data message `{ band }` whenever it changes.
 *
 * `none` until MIN_SCORED replies have a caller turn after them. Then `low` if
 * at least MISSED_LOW of them missed, `high` if at least LANDED_HIGH landed,
 * else `mid`. First guesses, not calibrated: comparing taps by band is how
 * they get checked. A flattered "exactly" (agreedOnly) never counts as landed.
 *
 * Only with REACTION_SCORE=on (off by default) and only on calls with a real
 * account; the message holds the band and nothing else.
 *
 * @module agents/personas/reaction-band
 */
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { MoveLog } from './move-log.js';
import { tallyReactions, type ReactionTally } from './reply-reactions.js';

const log = createLogger({ module: 'reaction-band' });

type ReactionBand = 'low' | 'mid' | 'high' | 'none';

const MIN_SCORED = 4;
const MISSED_LOW = 0.15;
const LANDED_HIGH = 0.25;

function reactionBand(t: ReactionTally): ReactionBand {
  if (t.scored < MIN_SCORED) return 'none';
  if (t.missed / t.scored >= MISSED_LOW) return 'low';
  if (t.landed / t.scored >= LANDED_HIGH) return 'high';
  return 'mid';
}

type Send = (type: string, data: Record<string, unknown>, sessionId: string) => Promise<unknown>;

/** The call's data channel, by session (frontend-signal.ts), loaded on first use. */
const sendToCall: Send = async (type, data, sessionId) => {
  const { sendFrontendSignal } = await import('../../services/communication/frontend-signal.js');
  return sendFrontendSignal(type, data, sessionId);
};

const sentBand = new WeakMap<MoveLog, ReactionBand>();

/** Sends the call's band when it differs from the last one sent (the first is always sent). */
export function noteReactionBand(moveLog: MoveLog, send: Send = sendToCall): void {
  const band = reactionBand(tallyReactions(moveLog));
  if (sentBand.get(moveLog) === band) return;
  sentBand.set(moveLog, band);
  send('reaction_band', { band }, moveLog.sessionId).catch((error: unknown) => {
    log.debug(errorFields(error), 'reaction_band send failed (non-critical)');
  });
}
