/**
 * Untrusted-Modality Taint Guard.
 *
 * Enforces strict data/control separation so tainted audio (CADV-flagged
 * concurrent/reverb/piggybacked input) or untrusted external modalities
 * (incoming email/SMS/web/vision keyframes/tool outputs) cannot directly
 * invoke privileged T1-T3 actions without explicit clean-channel owner
 * re-confirmation.
 *
 * @module security/voice-shield/taint-guard
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { SasvTier } from './sasv-verifier.js';

const log = createLogger({ module: 'taint-guard' });

type ModalitySource =
  | 'verified_owner_audio'
  | 'tainted_audio'
  | 'external_email'
  | 'external_sms'
  | 'external_web'
  | 'vision_keyframe'
  | 'external_messaging'
  | 'untrusted_tool_output';

export interface TaintContext {
  readonly sourceModality: ModalitySource;
  readonly cadvTainted?: boolean;
  readonly ownerReconfirmedOnCleanChannel?: boolean;
}

type TaintReasonCode =
  | 'ALLOWED_UNTAINTED_MODALITY'
  | 'ALLOWED_T0_TAINT_READ'
  | 'ALLOWED_OWNER_RECONFIRMED'
  | 'BLOCKED_TAINTED_AUDIO_ACTION'
  | 'BLOCKED_UNTRUSTED_EXTERNAL_MODALITY';

interface TaintDecision {
  readonly allowed: boolean;
  readonly tainted: boolean;
  readonly sourceModality: ModalitySource;
  readonly reasonCode: TaintReasonCode;
}

const UNTRUSTED_EXTERNAL_MODALITIES: ReadonlySet<ModalitySource> = new Set([
  'external_email',
  'external_sms',
  'external_web',
  'vision_keyframe',
  'external_messaging',
  'untrusted_tool_output',
]);

function record(tier: SasvTier, decision: TaintDecision): TaintDecision {
  const meta = {
    tier,
    sourceModality: decision.sourceModality,
    tainted: decision.tainted,
    allowed: decision.allowed,
    reasonCode: decision.reasonCode,
  };
  if (!decision.allowed) log.warn(meta, 'Taint guard blocked privileged action');
  else log.info(meta, 'Taint guard evaluated action modality');
  return decision;
}

/**
 * Evaluates whether an action at `tier` may proceed given the provenance
 * modality that triggered it.
 */
export function evaluateTaintGuard(tier: SasvTier, context: TaintContext): TaintDecision {
  const isAudioTainted = context.sourceModality === 'tainted_audio' || context.cadvTainted === true;
  const isExternalUntrusted = UNTRUSTED_EXTERNAL_MODALITIES.has(context.sourceModality);
  const tainted = isAudioTainted || isExternalUntrusted;

  if (tier === 'T0_READ_ONLY') {
    return record(tier, {
      allowed: true,
      tainted,
      sourceModality: context.sourceModality,
      reasonCode: tainted ? 'ALLOWED_T0_TAINT_READ' : 'ALLOWED_UNTAINTED_MODALITY',
    });
  }

  if (!tainted) {
    return record(tier, {
      allowed: true,
      tainted: false,
      sourceModality: context.sourceModality,
      reasonCode: 'ALLOWED_UNTAINTED_MODALITY',
    });
  }

  if (isAudioTainted) {
    return record(tier, {
      allowed: false,
      tainted: true,
      sourceModality: context.sourceModality,
      reasonCode: 'BLOCKED_TAINTED_AUDIO_ACTION',
    });
  }

  if (context.ownerReconfirmedOnCleanChannel === true) {
    return record(tier, {
      allowed: true,
      tainted: true,
      sourceModality: context.sourceModality,
      reasonCode: 'ALLOWED_OWNER_RECONFIRMED',
    });
  }

  return record(tier, {
    allowed: false,
    tainted: true,
    sourceModality: context.sourceModality,
    reasonCode: 'BLOCKED_UNTRUSTED_EXTERNAL_MODALITY',
  });
}
