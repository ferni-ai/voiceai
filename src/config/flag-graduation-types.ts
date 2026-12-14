/**
 * Shared types and constants for feature-flag graduation governance.
 */
import type { FLAG_KINDS } from './flag-spec.js';

export type GraduationFlagKind = (typeof FLAG_KINDS)[number];

export const GRADUATION_TIERS = ['off', 'owner', 'canary', 'dev', 'prod'] as const;
export type GraduationTier = (typeof GRADUATION_TIERS)[number];

/** Minimum soak duration (hours) required in each tier before advancing to the next. */
export const REQUIRED_SOAK_HOURS: Readonly<Record<GraduationTier, number>> = {
  off: 0,
  owner: 24,
  canary: 48,
  dev: 72,
  prod: 168,
};

/** Wave 7 blocking superhuman eval gate contract: 27 mandatory checks. */
export const WAVE7_SUPERHUMAN_GATE_CHECKS = 27;

/** Maximum age (hours) of an eval gate snapshot eligible for graduation. */
export const MAX_EVAL_SNAPSHOT_AGE_HOURS = 72;

/** Default days an unexempted experiment may sit off/shadow before failing stale-flag audit. */
export const DEFAULT_STALE_WINDOW_DAYS = 30;

export type FlagTriageDisposition =
  'promote_wave0' | 'defer_wave8_12' | 'permanent_guard' | 'retire';

export interface EvalGateSnapshot {
  readonly suiteVersion: string;
  readonly totalChecks: number;
  readonly passedChecks: number;
  readonly failedCheckIds: readonly string[];
  readonly crisisRegressions: number;
  readonly privacyRegressions: number;
  readonly evaluatedAtIso: string;
}

export interface FlagGraduationRequest {
  readonly flag: string;
  readonly kind: GraduationFlagKind;
  readonly currentTier: GraduationTier;
  readonly targetTier: GraduationTier;
  readonly soakHoursInCurrentTier: number;
  readonly evalSnapshot: EvalGateSnapshot | null;
  readonly isCrisisLane: boolean;
  readonly crisisOwnerApproved: boolean;
  readonly expiresOn?: string;
  readonly requiredPrerequisites?: readonly string[];
  readonly activeFlags?: ReadonlySet<string>;
  readonly nowIso: string;
}

type GraduationBlockReasonCode =
  | 'NON_SEQUENTIAL_TIER'
  | 'EVAL_SNAPSHOT_MISSING'
  | 'EVAL_SNAPSHOT_STALE'
  | 'EVAL_CHECKS_INCOMPLETE'
  | 'EVAL_CHECKS_FAILED'
  | 'CRISIS_REGRESSION'
  | 'PRIVACY_REGRESSION'
  | 'INSUFFICIENT_SOAK'
  | 'CRISIS_APPROVAL_REQUIRED'
  | 'PREREQUISITE_INACTIVE'
  | 'MISSING_EXPIRY'
  | 'FLAG_EXPIRED';

export interface GraduationBlockReason {
  readonly code: GraduationBlockReasonCode;
  readonly message: string;
}

export interface FlagGraduationDecision {
  readonly flag: string;
  readonly currentTier: GraduationTier;
  readonly targetTier: GraduationTier;
  readonly allowed: boolean;
  readonly reasons: readonly GraduationBlockReason[];
  readonly evaluatedAtIso: string;
}

type StaleFlagReason = 'expired' | 'missing_expiry' | 'dark_launch_stale' | 'retire_candidate';

export interface StaleFlagInput {
  readonly flag: string;
  readonly kind: GraduationFlagKind;
  readonly defaultValue: string;
  readonly owner: string;
  readonly expiresOn?: string;
  readonly firstSeen?: string;
  readonly disposition?: FlagTriageDisposition;
  readonly deferredWave?: string | null;
}

export interface StaleFlagFinding {
  readonly flag: string;
  readonly owner: string;
  readonly kind: GraduationFlagKind;
  readonly defaultValue: string;
  readonly reason: StaleFlagReason;
  readonly expiresOn?: string;
  readonly daysDark?: number;
  readonly remediation: string;
}

export interface StaleFlagAuditOptions {
  readonly today: string;
  readonly staleWindowDays?: number;
}

export interface StaleFlagAuditReport {
  readonly today: string;
  readonly staleWindowDays: number;
  readonly totalInspected: number;
  readonly findings: readonly StaleFlagFinding[];
  readonly counts: {
    readonly expired: number;
    readonly missingExpiry: number;
    readonly darkLaunchStale: number;
    readonly retireCandidate: number;
  };
}
