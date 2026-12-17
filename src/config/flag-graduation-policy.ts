/**
 * Pure, fail-closed feature-flag graduation evaluator & stale dark-launch detector.
 *
 * Zero PII is ever logged by this module: structured log fields are restricted
 * to flag identifiers, tier names, counts, and boolean outcomes.
 */
import { createLogger } from '../utils/safe-logger.js';
import {
  DEFAULT_STALE_WINDOW_DAYS,
  GRADUATION_TIERS,
  MAX_EVAL_SNAPSHOT_AGE_HOURS,
  REQUIRED_SOAK_HOURS,
  WAVE7_SUPERHUMAN_GATE_CHECKS,
  type EvalGateSnapshot,
  type FlagGraduationDecision,
  type FlagGraduationRequest,
  type GraduationBlockReason,
  type StaleFlagAuditOptions,
  type StaleFlagAuditReport,
  type StaleFlagFinding,
  type StaleFlagInput,
} from './flag-graduation-types.js';

export * from './flag-graduation-types.js';

const log = createLogger({ module: 'flag-graduation-policy' });

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const MAX_FUTURE_SKEW_MS = 5 * 60_000;

function parseIsoDayUtc(isoDay: string): number | null {
  if (!ISO_DATE_RE.test(isoDay)) return null;
  const parsed = Date.parse(`${isoDay}T00:00:00.000Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

function checkEvalSnapshot(
  snapshot: EvalGateSnapshot | null,
  nowMs: number,
  reasons: GraduationBlockReason[]
): void {
  if (!snapshot) {
    reasons.push({
      code: 'EVAL_SNAPSHOT_MISSING',
      message: 'Wave 7 27-check superhuman eval snapshot is required before graduation',
    });
    return;
  }

  const evalMs = Date.parse(snapshot.evaluatedAtIso);
  if (Number.isNaN(evalMs) || Number.isNaN(nowMs)) {
    reasons.push({
      code: 'EVAL_SNAPSHOT_STALE',
      message: 'Eval snapshot timestamp or evaluation clock is invalid',
    });
  } else {
    const ageMs = nowMs - evalMs;
    if (ageMs < -MAX_FUTURE_SKEW_MS || ageMs > MAX_EVAL_SNAPSHOT_AGE_HOURS * MS_PER_HOUR) {
      reasons.push({
        code: 'EVAL_SNAPSHOT_STALE',
        message: `Eval snapshot must be within ${MAX_EVAL_SNAPSHOT_AGE_HOURS}h of promotion`,
      });
    }
  }

  if (snapshot.totalChecks < WAVE7_SUPERHUMAN_GATE_CHECKS) {
    reasons.push({
      code: 'EVAL_CHECKS_INCOMPLETE',
      message: `Eval gate requires >= ${WAVE7_SUPERHUMAN_GATE_CHECKS} checks (got ${snapshot.totalChecks})`,
    });
  }

  if (snapshot.passedChecks !== snapshot.totalChecks || snapshot.failedCheckIds.length > 0) {
    reasons.push({
      code: 'EVAL_CHECKS_FAILED',
      message: `Eval gate failed (${snapshot.passedChecks}/${snapshot.totalChecks} passed)`,
    });
  }

  if (snapshot.crisisRegressions > 0) {
    reasons.push({
      code: 'CRISIS_REGRESSION',
      message: `Blocked by ${snapshot.crisisRegressions} crisis-lane regression(s)`,
    });
  }

  if (snapshot.privacyRegressions > 0) {
    reasons.push({
      code: 'PRIVACY_REGRESSION',
      message: `Blocked by ${snapshot.privacyRegressions} privacy-lane regression(s)`,
    });
  }
}

/** Pure, fail-closed evaluator for advancing a feature flag by one cohort tier. */
export function evaluateFlagGraduation(req: FlagGraduationRequest): FlagGraduationDecision {
  const reasons: GraduationBlockReason[] = [];
  const currentIdx = GRADUATION_TIERS.indexOf(req.currentTier);
  const targetIdx = GRADUATION_TIERS.indexOf(req.targetTier);

  if (currentIdx < 0 || targetIdx < 0 || targetIdx !== currentIdx + 1) {
    reasons.push({
      code: 'NON_SEQUENTIAL_TIER',
      message: `Graduation must advance one tier at a time (${req.currentTier} -> ${req.targetTier})`,
    });
  }

  const nowMs = Date.parse(req.nowIso);
  const todayStr = Number.isNaN(nowMs) ? '' : new Date(nowMs).toISOString().slice(0, 10);

  if (req.kind === 'experiment') {
    if (!req.expiresOn || parseIsoDayUtc(req.expiresOn) === null) {
      reasons.push({
        code: 'MISSING_EXPIRY',
        message: 'Experiment flag must declare a valid YYYY-MM-DD expiry before graduating',
      });
    } else if (!todayStr || req.expiresOn < todayStr) {
      reasons.push({
        code: 'FLAG_EXPIRED',
        message: `Experiment flag expired on ${req.expiresOn}`,
      });
    }
  }

  if (req.isCrisisLane && !req.crisisOwnerApproved) {
    reasons.push({
      code: 'CRISIS_APPROVAL_REQUIRED',
      message: 'Crisis-lane flag requires explicit owner approval before graduation',
    });
  }

  const requiredSoak = REQUIRED_SOAK_HOURS[req.currentTier];
  if (!Number.isFinite(req.soakHoursInCurrentTier) || req.soakHoursInCurrentTier < requiredSoak) {
    reasons.push({
      code: 'INSUFFICIENT_SOAK',
      message: `Requires >= ${requiredSoak}h soak in ${req.currentTier} (have ${req.soakHoursInCurrentTier}h)`,
    });
  }

  const active = req.activeFlags ?? new Set<string>();
  for (const prereq of req.requiredPrerequisites ?? []) {
    if (!active.has(prereq)) {
      reasons.push({
        code: 'PREREQUISITE_INACTIVE',
        message: `Required prerequisite flag ${prereq} is not active at target tier`,
      });
    }
  }

  checkEvalSnapshot(req.evalSnapshot, nowMs, reasons);

  const allowed = reasons.length === 0;
  log.info(
    {
      flag: req.flag,
      currentTier: req.currentTier,
      targetTier: req.targetTier,
      allowed,
      reasonCount: reasons.length,
    },
    'flag graduation evaluated'
  );

  return {
    flag: req.flag,
    currentTier: req.currentTier,
    targetTier: req.targetTier,
    allowed,
    reasons,
    evaluatedAtIso: req.nowIso,
  };
}

/** Audits registered flags for expired experiments, missing expiry dates, and stale dark launches. */
export function detectStaleFlags(
  inputs: readonly StaleFlagInput[],
  options: StaleFlagAuditOptions
): StaleFlagAuditReport {
  const staleWindowDays = options.staleWindowDays ?? DEFAULT_STALE_WINDOW_DAYS;
  const todayMs = parseIsoDayUtc(options.today);
  const findings: StaleFlagFinding[] = [];
  let expired = 0;
  let missingExpiry = 0;
  let darkLaunchStale = 0;
  let retireCandidate = 0;

  for (const item of inputs) {
    if (item.disposition === 'retire') {
      retireCandidate++;
      findings.push({
        flag: item.flag,
        owner: item.owner,
        kind: item.kind,
        defaultValue: item.defaultValue,
        reason: 'retire_candidate',
        expiresOn: item.expiresOn,
        remediation: 'Delete dead flag reads or inline settled 100%-on behavior and remove flag',
      });
      continue;
    }

    if (item.kind !== 'experiment' || item.disposition === 'permanent_guard') continue;

    const expiryMs = item.expiresOn ? parseIsoDayUtc(item.expiresOn) : null;
    if (expiryMs === null) {
      missingExpiry++;
      findings.push({
        flag: item.flag,
        owner: item.owner,
        kind: item.kind,
        defaultValue: item.defaultValue,
        reason: 'missing_expiry',
        remediation: 'Add expiresOn (YYYY-MM-DD) or convert to permanent kill-switch/config',
      });
      continue;
    }

    if (todayMs !== null && expiryMs < todayMs) {
      expired++;
      findings.push({
        flag: item.flag,
        owner: item.owner,
        kind: item.kind,
        defaultValue: item.defaultValue,
        reason: 'expired',
        expiresOn: item.expiresOn,
        remediation: 'Graduate through Wave 0 cohort, extend expiry with linked PR, or retire flag',
      });
      continue;
    }

    const isDarkLaunch = item.defaultValue === 'off' || item.defaultValue === 'shadow';
    const isWaveDeferred = item.disposition === 'defer_wave8_12' && Boolean(item.deferredWave);
    if (!isDarkLaunch || isWaveDeferred || !item.firstSeen || todayMs === null) continue;

    const firstSeenMs = parseIsoDayUtc(item.firstSeen);
    if (firstSeenMs === null) continue;
    const daysDark = Math.floor((todayMs - firstSeenMs) / MS_PER_DAY);
    if (daysDark > staleWindowDays) {
      darkLaunchStale++;
      findings.push({
        flag: item.flag,
        owner: item.owner,
        kind: item.kind,
        defaultValue: item.defaultValue,
        reason: 'dark_launch_stale',
        expiresOn: item.expiresOn,
        daysDark,
        remediation:
          'Promote via Wave 0 cohort (off -> owner -> canary -> dev -> prod), defer to Wave 8-12, or retire',
      });
    }
  }

  log.info(
    {
      totalInspected: inputs.length,
      findingCount: findings.length,
      expired,
      missingExpiry,
      darkLaunchStale,
      retireCandidate,
    },
    'stale flag audit completed'
  );

  return {
    today: options.today,
    staleWindowDays,
    totalInspected: inputs.length,
    findings,
    counts: { expired, missingExpiry, darkLaunchStale, retireCandidate },
  };
}
