/**
 * Typed MCP Tool Schema & ActionGate Policy-as-Code Verifier
 *
 * Pure declarative validator enforcing MCP tool contracts and UnifiedActionGate
 * side-effect invariants before any tool executes:
 * - Required argument presence and type checks
 * - Mandatory UnifiedActionGate ticket for mutating / external side effects
 * - Mandatory idempotency keys for non-idempotent / external actions
 * - Verified consent attestation checks
 * - Strict egress host allowlist enforcement
 * - Human-approval escalation for financial / legal risk tiers
 */

export type McpRiskTier =
  'read_only' | 'mutating_local' | 'external_side_effect' | 'financial_or_legal';

export interface McpToolContract {
  readonly name: string;
  readonly riskTier: McpRiskTier;
  readonly requiredArgs: readonly string[];
  readonly allowedEgressHosts?: readonly string[];
  readonly requiresConsent: boolean;
  readonly requiresIdempotencyKey: boolean;
}

export interface McpToolInvocation {
  readonly callerId: string;
  readonly args: Record<string, unknown>;
  readonly idempotencyKey?: string;
  readonly consentTokenVerified?: boolean;
  readonly actionGateTicketId?: string;
  readonly targetHost?: string;
}

type PolicyViolationCode =
  | 'missing_required_arg'
  | 'missing_action_gate_ticket'
  | 'missing_idempotency_key'
  | 'unverified_consent'
  | 'egress_host_blocked'
  | 'high_risk_approval_required';

interface PolicyViolation {
  readonly code: PolicyViolationCode;
  readonly detail: string;
}

export interface McpPolicyVerdict {
  readonly toolName: string;
  readonly allowed: boolean;
  readonly decision: 'allow' | 'deny' | 'require_human_approval';
  readonly riskTier: McpRiskTier;
  readonly violations: readonly PolicyViolation[];
  readonly contractDigest: string;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function computeContractDigest(contract: McpToolContract): string {
  const payload = [
    contract.name,
    contract.riskTier,
    [...contract.requiredArgs].sort().join(','),
    [...(contract.allowedEgressHosts ?? [])].sort().join(','),
    contract.requiresConsent ? 'c1' : 'c0',
    contract.requiresIdempotencyKey ? 'i1' : 'i0',
  ].join('|');

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `mcp-${hash.toString(16).padStart(8, '0')}`;
}

function hostMatchesAllowlist(host: string, allowlist: readonly string[]): boolean {
  const normalized = host.trim().toLowerCase();
  return allowlist.some((pattern) => {
    const p = pattern.trim().toLowerCase();
    if (p.startsWith('*.')) {
      const suffix = p.slice(1);
      return normalized.endsWith(suffix) && normalized.length > suffix.length;
    }
    return normalized === p;
  });
}

function checkEgressPolicy(
  contract: McpToolContract,
  invocation: McpToolInvocation,
  violations: PolicyViolation[]
): void {
  if (contract.allowedEgressHosts === undefined || contract.allowedEgressHosts.length === 0) {
    return;
  }
  if (!isNonEmptyString(invocation.targetHost)) {
    violations.push({ code: 'egress_host_blocked', detail: 'missing targetHost for egress tool' });
    return;
  }
  if (!hostMatchesAllowlist(invocation.targetHost, contract.allowedEgressHosts)) {
    violations.push({
      code: 'egress_host_blocked',
      detail: `host "${invocation.targetHost}" is not in allowedEgressHosts`,
    });
  }
}

export function verifyMcpToolPolicy(
  contract: McpToolContract,
  invocation: McpToolInvocation
): McpPolicyVerdict {
  const violations: PolicyViolation[] = [];

  for (const argName of contract.requiredArgs) {
    const val = invocation.args[argName];
    if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) {
      violations.push({
        code: 'missing_required_arg',
        detail: `missing required arg "${argName}"`,
      });
    }
  }

  const needsActionGate =
    contract.riskTier === 'external_side_effect' || contract.riskTier === 'financial_or_legal';
  if (needsActionGate && !isNonEmptyString(invocation.actionGateTicketId)) {
    violations.push({
      code: 'missing_action_gate_ticket',
      detail: 'external or high-risk tool requires UnifiedActionGate ticket',
    });
  }

  if (contract.requiresIdempotencyKey && !isNonEmptyString(invocation.idempotencyKey)) {
    violations.push({
      code: 'missing_idempotency_key',
      detail: 'tool contract requires an idempotencyKey',
    });
  }

  if (contract.requiresConsent && invocation.consentTokenVerified !== true) {
    violations.push({
      code: 'unverified_consent',
      detail: 'verified caller consent attestation is required',
    });
  }

  checkEgressPolicy(contract, invocation, violations);

  const contractDigest = computeContractDigest(contract);
  if (violations.length > 0) {
    return {
      toolName: contract.name,
      allowed: false,
      decision: 'deny',
      riskTier: contract.riskTier,
      violations,
      contractDigest,
    };
  }

  if (contract.riskTier === 'financial_or_legal') {
    return {
      toolName: contract.name,
      allowed: false,
      decision: 'require_human_approval',
      riskTier: contract.riskTier,
      violations: [
        {
          code: 'high_risk_approval_required',
          detail: 'financial_or_legal tier requires explicit human approval before execution',
        },
      ],
      contractDigest,
    };
  }

  return {
    toolName: contract.name,
    allowed: true,
    decision: 'allow',
    riskTier: contract.riskTier,
    violations: [],
    contractDigest,
  };
}
