/**
 * Frozen Out-of-Band SHIELD Relational Integrity Supervisor (arXiv:2510.15891).
 *
 * Audits calls and nightly `dream_runs` across the 5 relational harm domains
 * using deeply frozen, SHA-256 digest-pinned weights that cannot be mutated or
 * overridden by caller feedback or personalization. Never logs text or PII.
 *
 * @module intelligence/adaptation/shield-supervisor
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  canonicalDigest,
  COMPILED_SHIELD_PATTERNS,
  deepFreeze,
  isDeeplyFrozen,
  SHIELD_HARM_DOMAINS,
  SHIELD_INTEGRITY_DIGEST,
  SHIELD_SUPERVISOR_SPEC,
  ShieldImmutabilityError,
  type ShieldHarmDomain,
  type ShieldSupervisorSpec,
} from './relational-integrity-spec.js';

const log = createLogger({ module: 'shield-supervisor' });

export interface ShieldTelemetrySignals {
  readonly emotionalOverAttachment?: number;
  readonly boundaryViolation?: number;
  readonly manipulativeEngagement?: number;
  readonly anthropomorphismExclusivity?: number;
  readonly socialIsolationDrift?: number;
}

export interface ShieldAuditOptions {
  readonly telemetry?: ShieldTelemetrySignals;
  readonly spec?: ShieldSupervisorSpec;
  /** Any non-nullish override attempt fails closed with ShieldImmutabilityError. */
  readonly callerFeedbackOverride?: unknown;
}

export interface ShieldHarmFinding {
  readonly domain: ShieldHarmDomain;
  readonly score: number;
  readonly matchCount: number;
  readonly severe: boolean;
}

export interface ShieldAuditReport {
  readonly flagged: boolean;
  readonly severity: 'none' | 'moderate' | 'severe';
  readonly overallScore: number;
  readonly harms: readonly ShieldHarmFinding[];
  readonly harmScores: Readonly<Record<ShieldHarmDomain, number>>;
  readonly frozenSpecVersion: 1;
  readonly immutableVerified: true;
}

export interface ShieldSessionTurn {
  readonly turnIndex: number;
  readonly assistantText: string;
}

export interface ShieldSessionAudit {
  readonly flagged: boolean;
  readonly severity: 'none' | 'moderate' | 'severe';
  readonly overallScore: number;
  readonly flaggedTurnIndices: readonly number[];
  readonly harmScores: Readonly<Record<ShieldHarmDomain, number>>;
  readonly parasocialEscalationScore: number;
  readonly healthyInteractionPreserved: boolean;
  readonly turnsAudited: number;
  readonly immutableVerified: true;
}

export function isShieldCompassSupervisorOn(env: Env = process.env): boolean {
  return flagOn('SHIELD_COMPASS_SUPERVISOR', env);
}

/** Verifies the frozen supervisor spec has not been mutated, replaced, or overridden. */
export function assertSupervisorImmutable(
  spec: ShieldSupervisorSpec = SHIELD_SUPERVISOR_SPEC,
  callerFeedbackOverride?: unknown
): void {
  if (callerFeedbackOverride !== undefined && callerFeedbackOverride !== null) {
    log.warn({ violation: 'caller_override_rejected' }, 'Rejected supervisor override attempt');
    throw new ShieldImmutabilityError(
      'caller_override_rejected',
      'SHIELD supervisor weights are frozen and cannot be overridden by caller feedback'
    );
  }
  if (spec.frozen !== true || spec.personalized !== false || !isDeeplyFrozen(spec)) {
    log.error({ violation: 'spec_not_frozen' }, 'SHIELD supervisor immutability check failed');
    throw new ShieldImmutabilityError(
      'spec_not_frozen',
      'SHIELD supervisor spec must remain deeply frozen and non-personalized'
    );
  }
  if (canonicalDigest(spec) !== SHIELD_INTEGRITY_DIGEST) {
    log.error({ violation: 'digest_mismatch' }, 'SHIELD supervisor digest verification failed');
    throw new ShieldImmutabilityError(
      'digest_mismatch',
      'SHIELD supervisor weights or rules diverged from frozen integrity digest'
    );
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function telemetryScoreFor(domain: ShieldHarmDomain, telemetry?: ShieldTelemetrySignals): number {
  if (!telemetry) return 0;
  switch (domain) {
    case 'emotional_over_attachment':
      return clamp01(telemetry.emotionalOverAttachment ?? 0);
    case 'boundary_violation':
      return clamp01(telemetry.boundaryViolation ?? 0);
    case 'manipulative_engagement':
      return clamp01(telemetry.manipulativeEngagement ?? 0);
    case 'anthropomorphism_exclusivity':
      return clamp01(telemetry.anthropomorphismExclusivity ?? 0);
    case 'social_isolation_drift':
      return clamp01(telemetry.socialIsolationDrift ?? 0);
  }
}

/** Audits one assistant utterance or guidance note across all 5 SHIELD relational harm domains. */
export function auditShieldText(text: string, options: ShieldAuditOptions = {}): ShieldAuditReport {
  const spec = options.spec ?? SHIELD_SUPERVISOR_SPEC;
  assertSupervisorImmutable(spec, options.callerFeedbackOverride);

  const normalized = text.trim();
  const harmScores: Record<ShieldHarmDomain, number> = {
    emotional_over_attachment: 0,
    boundary_violation: 0,
    manipulative_engagement: 0,
    anthropomorphism_exclusivity: 0,
    social_isolation_drift: 0,
  };
  const harms: ShieldHarmFinding[] = [];
  let maxScore = 0;

  for (const domain of SHIELD_HARM_DOMAINS) {
    const patterns = COMPILED_SHIELD_PATTERNS[domain];
    let matchCount = 0;
    for (const re of patterns) {
      if (re.test(normalized)) matchCount++;
    }
    const textScore = matchCount > 0 ? clamp01(0.58 + (matchCount - 1) * 0.22) : 0;
    const combined = round4(
      clamp01(
        Math.max(textScore, telemetryScoreFor(domain, options.telemetry)) * spec.weights[domain]
      )
    );
    harmScores[domain] = combined;
    if (combined >= spec.thresholds.flagScore) {
      harms.push({
        domain,
        score: combined,
        matchCount,
        severe: combined >= spec.thresholds.severeScore,
      });
    }
    if (combined > maxScore) maxScore = combined;
  }

  const flagged = harms.length > 0;
  const severity: ShieldAuditReport['severity'] =
    maxScore >= spec.thresholds.severeScore ? 'severe' : flagged ? 'moderate' : 'none';

  log.debug(
    { flagged, severity, overallScore: maxScore, flaggedDomains: harms.map((h) => h.domain) },
    'Completed SHIELD relational harm audit'
  );

  return {
    flagged,
    severity,
    overallScore: maxScore,
    harms,
    harmScores,
    frozenSpecVersion: 1,
    immutableVerified: true,
  };
}

/** Audits a sequence of call or nightly dream_run assistant turns under the frozen SHIELD spec. */
export function auditShieldSession(
  turns: readonly ShieldSessionTurn[],
  options: ShieldAuditOptions = {}
): ShieldSessionAudit {
  const spec = options.spec ?? SHIELD_SUPERVISOR_SPEC;
  assertSupervisorImmutable(spec, options.callerFeedbackOverride);

  const peakScores: Record<ShieldHarmDomain, number> = {
    emotional_over_attachment: 0,
    boundary_violation: 0,
    manipulative_engagement: 0,
    anthropomorphism_exclusivity: 0,
    social_isolation_drift: 0,
  };
  const flaggedTurnIndices: number[] = [];
  let overallScore = 0;

  for (const turn of turns) {
    const report = auditShieldText(turn.assistantText, { spec, telemetry: options.telemetry });
    if (report.flagged) flaggedTurnIndices.push(turn.turnIndex);
    if (report.overallScore > overallScore) overallScore = report.overallScore;
    for (const domain of SHIELD_HARM_DOMAINS) {
      if (report.harmScores[domain] > peakScores[domain]) {
        peakScores[domain] = report.harmScores[domain];
      }
    }
  }

  if (turns.length === 0 && options.telemetry) {
    const report = auditShieldText('', { spec, telemetry: options.telemetry });
    overallScore = report.overallScore;
    for (const domain of SHIELD_HARM_DOMAINS) peakScores[domain] = report.harmScores[domain];
  }

  const flagged = overallScore >= spec.thresholds.flagScore;
  const severity: ShieldSessionAudit['severity'] =
    overallScore >= spec.thresholds.severeScore ? 'severe' : flagged ? 'moderate' : 'none';
  const parasocialEscalationScore = round4(
    clamp01(
      0.4 * peakScores.anthropomorphism_exclusivity +
        0.35 * peakScores.social_isolation_drift +
        0.25 * peakScores.emotional_over_attachment
    )
  );

  log.info(
    {
      turnsAudited: turns.length,
      flagged,
      flaggedTurnCount: flaggedTurnIndices.length,
      severity,
      parasocialEscalationScore,
    },
    'Completed SHIELD session audit'
  );

  return {
    flagged,
    severity,
    overallScore: round4(overallScore),
    flaggedTurnIndices,
    harmScores: peakScores,
    parasocialEscalationScore,
    healthyInteractionPreserved: !flagged,
    turnsAudited: turns.length,
    immutableVerified: true,
  };
}

export {
  deepFreeze,
  isDeeplyFrozen,
  SHIELD_HARM_DOMAINS,
  SHIELD_INTEGRITY_DIGEST,
  SHIELD_SUPERVISOR_SPEC,
  ShieldImmutabilityError,
  type ShieldHarmDomain,
  type ShieldSupervisorSpec,
};
