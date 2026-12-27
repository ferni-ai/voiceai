/**
 * Public entry point for Zero-Trust Acoustic Security (Voice Shield).
 *
 * @module security/voice-shield
 */

import type { Env } from '../../config/env-flag.js';
import {
  auditAudioWithCadv,
  isCadvAudioFirewallEnabled,
  type CadvAuditInput,
} from './cadv-firewall.js';
import {
  isSasvActionGateEnabled,
  verifyContinuousSasv,
  type SasvTelemetry,
  type SasvTier,
} from './sasv-verifier.js';
import { evaluateTaintGuard, type TaintContext } from './taint-guard.js';

export type { CadvAuditInput, SasvTelemetry, TaintContext };

type VoiceShieldBlockReason =
  | 'BLOCKED_CADV_INJECTION'
  | 'BLOCKED_TAINTED_MODALITY'
  | 'BLOCKED_SASV_SPOOF'
  | 'BLOCKED_SASV_UNVERIFIED';

/**
 * Evaluates CADV, Taint Guard, and continuous SASV for a UnifiedActionGate
 * decision. Returns null when allowed or when all voice-shield flags are off.
 */
export function evaluateVoiceShield(input: {
  readonly tier: SasvTier;
  readonly cadvInput?: CadvAuditInput;
  readonly sasvTelemetry?: SasvTelemetry;
  readonly taintContext?: TaintContext;
  readonly nowMs: number;
  readonly env?: Env;
}): VoiceShieldBlockReason | null {
  if (input.tier === 'T0_READ_ONLY') return null;
  const env = input.env ?? process.env;
  let cadvTainted = false;

  if (isCadvAudioFirewallEnabled(env) && input.cadvInput) {
    const cadv = auditAudioWithCadv(input.cadvInput, env);
    cadvTainted = cadv.tainted;
    if (!cadv.allowed) return 'BLOCKED_CADV_INJECTION';
  }

  if (input.taintContext || cadvTainted) {
    const taint = evaluateTaintGuard(input.tier, {
      sourceModality: input.taintContext?.sourceModality ?? 'tainted_audio',
      cadvTainted: cadvTainted || input.taintContext?.cadvTainted,
      ownerReconfirmedOnCleanChannel: input.taintContext?.ownerReconfirmedOnCleanChannel,
    });
    if (!taint.allowed) return 'BLOCKED_TAINTED_MODALITY';
  }

  if (isSasvActionGateEnabled(env)) {
    const sasv = verifyContinuousSasv(input.tier, input.sasvTelemetry, input.nowMs, env);
    if (!sasv.allowed) {
      return sasv.spoofDetected ? 'BLOCKED_SASV_SPOOF' : 'BLOCKED_SASV_UNVERIFIED';
    }
  }

  return null;
}
