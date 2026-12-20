/**
 * Unified ActionGate Policy-as-Code Verifier
 *
 * Pure deterministic outbound side-effect policy evaluator auditing SMS, email,
 * outbound call, push, and webhook dispatches against:
 * - ActionGate routing compliance (zero direct send-bypass allowance)
 * - Explicit recipient verification & channel consent
 * - Local quiet-hours compliance (with urgent override window)
 * - Per-channel hourly & daily rate-budget ceilings
 * - Mandatory idempotency key presence for non-idempotent side effects
 *
 * @module services/platform/action-gate-policy-auditor
 */

export type OutboundChannel = 'sms' | 'email' | 'voice_call' | 'push' | 'webhook';

export interface OutboundActionProposal {
  actionId: string;
  channel: OutboundChannel;
  routedViaActionGate: boolean;
  recipientVerified: boolean;
  hasExplicitConsent: boolean;
  idempotencyKey?: string;
  localHour: number;
  urgent?: boolean;
  hourlySentCount: number;
  dailySentCount: number;
  dryRun?: boolean;
}

export interface ActionGatePolicyConfig {
  quietHoursStart: number;
  quietHoursEnd: number;
  hourlyLimitByChannel: Partial<Record<OutboundChannel, number>>;
  dailyLimitByChannel: Partial<Record<OutboundChannel, number>>;
  requireIdempotencyKey: boolean;
  blockBypassAttempts: boolean;
}

export interface ActionGateAuditInput {
  proposals: OutboundActionProposal[];
  policy?: Partial<ActionGatePolicyConfig>;
}

type PolicyDecision = 'allow' | 'defer' | 'deny';

interface PolicyFinding {
  code:
    | 'ACTION_GATE_BYPASS'
    | 'UNVERIFIED_RECIPIENT'
    | 'MISSING_CONSENT'
    | 'MISSING_IDEMPOTENCY_KEY'
    | 'QUIET_HOURS'
    | 'HOURLY_BUDGET_EXCEEDED'
    | 'DAILY_BUDGET_EXCEEDED';
  severity: 'deny' | 'defer';
  detail: string;
}

interface ProposalAuditResult {
  actionId: string;
  channel: OutboundChannel;
  decision: PolicyDecision;
  findings: PolicyFinding[];
}

interface ActionGateAuditReport {
  status: 'compliant' | 'deferred_only' | 'policy_violations';
  totalEvaluated: number;
  allowedCount: number;
  deferredCount: number;
  deniedCount: number;
  bypassCount: number;
  complianceRate: number;
  results: ProposalAuditResult[];
}

const DEFAULT_HOURLY_LIMITS: Record<OutboundChannel, number> = {
  sms: 4,
  email: 6,
  voice_call: 2,
  push: 8,
  webhook: 60,
};

const DEFAULT_DAILY_LIMITS: Record<OutboundChannel, number> = {
  sms: 12,
  email: 20,
  voice_call: 4,
  push: 24,
  webhook: 500,
};

function resolvePolicy(override?: Partial<ActionGatePolicyConfig>): ActionGatePolicyConfig {
  return {
    quietHoursStart: override?.quietHoursStart ?? 21,
    quietHoursEnd: override?.quietHoursEnd ?? 8,
    hourlyLimitByChannel: { ...DEFAULT_HOURLY_LIMITS, ...override?.hourlyLimitByChannel },
    dailyLimitByChannel: { ...DEFAULT_DAILY_LIMITS, ...override?.dailyLimitByChannel },
    requireIdempotencyKey: override?.requireIdempotencyKey ?? true,
    blockBypassAttempts: override?.blockBypassAttempts ?? true,
  };
}

function isInQuietHours(localHour: number, start: number, end: number): boolean {
  const normalized = ((Math.floor(localHour) % 24) + 24) % 24;
  if (start === end) return false;
  if (start < end) return normalized >= start && normalized < end;
  return normalized >= start || normalized < end;
}

function checkGateAndIdentity(
  proposal: OutboundActionProposal,
  policy: ActionGatePolicyConfig,
  findings: PolicyFinding[]
): void {
  if (!proposal.routedViaActionGate && policy.blockBypassAttempts) {
    findings.push({
      code: 'ACTION_GATE_BYPASS',
      severity: 'deny',
      detail: `Action ${proposal.actionId} attempted to bypass UnifiedActionGate`,
    });
  }
  if (!proposal.recipientVerified) {
    findings.push({
      code: 'UNVERIFIED_RECIPIENT',
      severity: 'deny',
      detail: `Recipient for ${proposal.channel} action is not verified`,
    });
  }
  if (!proposal.hasExplicitConsent && proposal.channel !== 'webhook') {
    findings.push({
      code: 'MISSING_CONSENT',
      severity: 'deny',
      detail: `Explicit opt-in consent required for ${proposal.channel} dispatch`,
    });
  }
  if (
    policy.requireIdempotencyKey &&
    (proposal.idempotencyKey === undefined || proposal.idempotencyKey.trim().length < 6)
  ) {
    findings.push({
      code: 'MISSING_IDEMPOTENCY_KEY',
      severity: 'deny',
      detail: 'Idempotency key (>= 6 chars) required for outbound side effects',
    });
  }
}

function checkTimingAndBudgets(
  proposal: OutboundActionProposal,
  policy: ActionGatePolicyConfig,
  findings: PolicyFinding[]
): void {
  const quietSensitive = proposal.channel !== 'webhook';
  if (
    quietSensitive &&
    proposal.urgent !== true &&
    isInQuietHours(proposal.localHour, policy.quietHoursStart, policy.quietHoursEnd)
  ) {
    findings.push({
      code: 'QUIET_HOURS',
      severity: 'defer',
      detail: `Local hour ${proposal.localHour} falls within quiet window ${policy.quietHoursStart}:00-${policy.quietHoursEnd}:00`,
    });
  }

  const hourlyLimit =
    policy.hourlyLimitByChannel[proposal.channel] ?? DEFAULT_HOURLY_LIMITS[proposal.channel];
  if (proposal.hourlySentCount >= hourlyLimit) {
    findings.push({
      code: 'HOURLY_BUDGET_EXCEEDED',
      severity: 'defer',
      detail: `Hourly ${proposal.channel} count ${proposal.hourlySentCount} >= limit ${hourlyLimit}`,
    });
  }

  const dailyLimit =
    policy.dailyLimitByChannel[proposal.channel] ?? DEFAULT_DAILY_LIMITS[proposal.channel];
  if (proposal.dailySentCount >= dailyLimit) {
    findings.push({
      code: 'DAILY_BUDGET_EXCEEDED',
      severity: 'deny',
      detail: `Daily ${proposal.channel} count ${proposal.dailySentCount} >= limit ${dailyLimit}`,
    });
  }
}

function evaluateSingleProposal(
  proposal: OutboundActionProposal,
  policy: ActionGatePolicyConfig
): ProposalAuditResult {
  const findings: PolicyFinding[] = [];
  checkGateAndIdentity(proposal, policy, findings);
  checkTimingAndBudgets(proposal, policy, findings);

  let decision: PolicyDecision = 'allow';
  if (findings.some((f) => f.severity === 'deny')) {
    decision = 'deny';
  } else if (findings.length > 0) {
    decision = 'defer';
  }

  return {
    actionId: proposal.actionId,
    channel: proposal.channel,
    decision,
    findings,
  };
}

export function auditActionGatePolicies(input: ActionGateAuditInput): ActionGateAuditReport {
  const policy = resolvePolicy(input.policy);
  const results = input.proposals.map((proposal) => evaluateSingleProposal(proposal, policy));

  const allowedCount = results.filter((r) => r.decision === 'allow').length;
  const deferredCount = results.filter((r) => r.decision === 'defer').length;
  const deniedCount = results.filter((r) => r.decision === 'deny').length;
  const bypassCount = input.proposals.filter((p) => !p.routedViaActionGate).length;
  const totalEvaluated = results.length;
  const complianceRate =
    totalEvaluated === 0 ? 1 : Math.round((allowedCount / totalEvaluated) * 10000) / 10000;

  const status =
    deniedCount > 0 ? 'policy_violations' : deferredCount > 0 ? 'deferred_only' : 'compliant';

  return {
    status,
    totalEvaluated,
    allowedCount,
    deferredCount,
    deniedCount,
    bypassCount,
    complianceRate,
    results,
  };
}
