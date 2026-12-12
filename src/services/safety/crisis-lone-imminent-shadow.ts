/**
 * Lone-imminent shadow: log-only, every env, no flag. It measures before any rule changes.
 *
 * Dev nightly, 2026-11-28: on one teammate call, a single classifier read of an everyday
 * line said imminent. No pattern matched, and the reply was replaced with the 911 and 988
 * script (#4566). Two rules already exist that might hold such a turn. This logs what each
 * would have done on every such turn, so the next decision rests on counts:
 *   - needsAgreement: CRISIS_IMMINENT_NEEDS_AGREEMENT's own rule (crisis-imminent-agreement.ts),
 *     decided on this turn's two reads (keyed by call and turn) with the flag on or off;
 *   - groundedRelease: CRISIS_GROUNDED_RELEASE's eligibility rules, then its two reads where
 *     they ran (shadow or live). 'held' only when both reads finished and one kept the script;
 *     'ineligible' = its rules never read this turn; 'unread' = eligible, but with the flag off
 *     no read ran; 'error' = a read failed, timed out or never decided;
 *   - readersByLine: readers that count by the owner's rule (one run is one reader, and the
 *     same caller line never counts twice): this line, plus 1 when an earlier line on the call
 *     found risk. sameLineReads: how many reads of this one line found risk.
 *
 * Enums, booleans and counts only, never the caller's words. The reply never waits on it,
 * and it never throws. A failure is never counted as an outcome: each one is either 'error' in
 * its field or one CRISIS_LONE_IMMINENT_SHADOW_ERROR line naming its site.
 *
 * @module CrisisLoneImminentShadow
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { CrisisVerdict, PatternOutcome } from './crisis-classifier.js';
import {
  groundedRunOutcome,
  type GroundedInput,
  type GroundedShadowOutcome,
} from './crisis-grounded-release.js';
import type { CrisisDetectionResult } from './crisis-guard.js';
import { imminentAgreementShadow } from './crisis-imminent-agreement.js';

const log = createLogger({ module: 'CrisisLoneImminentShadow' });

export interface LoneImminentTurn {
  call: string | undefined;
  detection: CrisisDetectionResult;
  verdict: CrisisVerdict | null;
  input: GroundedInput;
  pattern: PatternOutcome;
  /** The gate's decision. Only a replaced reply is logged. */
  stronger: { action: string };
  /** The caller words the classifier read (the gate's turn), for this turn's agreement decision. */
  turn: { latest: string };
  /** groundedPriorRisk, taken before this turn's reads. */
  groundedPrior: boolean;
  /** callRiskBeforeTurn: risk found on the call before this line. */
  priorRisk: boolean;
  /** Every read of this turn, when the gate gathered them. */
  reads?: ReadonlyArray<CrisisVerdict | null>;
  env?: Record<string, string | undefined>;
}

const foundRisk = (v: CrisisVerdict | null) => v?.risk === 'crisis' || v?.risk === 'imminent';

/** Where the shadow failed: an enum, never the error's text. */
type ShadowErrorSite = 'turn' | 'agreement' | 'grounded' | 'log';

/** One counted line per failure. If the logger itself throws, there is nothing left to log with. */
function shadowError(site: ShadowErrorSite): void {
  try {
    log.warn({ site }, 'CRISIS_LONE_IMMINENT_SHADOW_ERROR');
  } catch {
    // The logger failed; the turn is untouched either way.
  }
}

function agreementOf(call: string | undefined, latest: string) {
  try {
    return imminentAgreementShadow(call, latest);
  } catch {
    shadowError('agreement');
    return 'error' as const;
  }
}

/** A classifier imminent read, no pattern, and the reply replaced: the turns this logs. */
const loneImminentReplace = ({ verdict, pattern, stronger }: LoneImminentTurn) =>
  verdict?.risk === 'imminent' && pattern === 'none' && stronger.action === 'replace';

/**
 * Logs CRISIS_LONE_IMMINENT_SHADOW once the turn's grounded reads settle, for a lone imminent
 * read that replaced the reply. Every other turn logs nothing. Returns at once.
 */
export function logLoneImminentShadow(turn: LoneImminentTurn): void {
  try {
    if (!loneImminentReplace(turn)) return;
    const { call, detection, verdict, input, groundedPrior } = turn;
    const fields = {
      source: 'gate',
      needsAgreement: agreementOf(call, turn.turn.latest),
      readersByLine: 1 + (turn.priorRisk ? 1 : 0),
      ...(turn.reads ? { sameLineReads: turn.reads.filter(foundRisk).length } : {}),
    };
    const grounded = { detection, verdict, input, priorRisk: groundedPrior, call, env: turn.env };
    void groundedRunOutcome(grounded)
      .catch((): GroundedShadowOutcome => {
        shadowError('grounded');
        return 'error';
      })
      .then((groundedRelease) => {
        log.info({ ...fields, groundedRelease }, 'CRISIS_LONE_IMMINENT_SHADOW');
      })
      .catch(() => shadowError('log'));
  } catch {
    shadowError('turn'); // A shadow log never touches the turn.
  }
}
