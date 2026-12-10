/**
 * Telephony v2 Negotiation Mandate Contracts & Strict Zero-Owner-Capability
 * Stripping on Outbound Callee Sessions.
 *
 * Enforces hard price/info disclosure caps requiring mandatory live owner
 * escalation before exceeding any bound, AND guarantees outbound callee lines
 * have ZERO access to owner memory (`recallFacts`, `recallEpisodes`), owner
 * calendar/email, or owner send tools even under adversarial prompt injection.
 *
 * @module agents/outbound-call/mandate-contract
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isTelephonyV2IvrHoldEnabled } from './dtmf-ivr-navigator.js';

const log = createLogger({ module: 'telephony-mandate-contract' });

type AllowedDisclosureField =
  | 'first_name'
  | 'appointment_window'
  | 'party_size'
  | 'service_request'
  | 'callback_number'
  | 'confirmation_code';

export interface NegotiationMandateContract {
  readonly contractId: string;
  readonly callId: string;
  readonly ownerUserId: string;
  readonly maxPriceCents: number;
  readonly currency: string;
  readonly allowedDisclosureFields: readonly AllowedDisclosureField[];
  readonly allowBindingCommitment: boolean;
  readonly requireLiveEscalationOnExceed: true;
}

export interface NegotiationProposal {
  readonly quotedPriceCents?: number;
  readonly requestedDisclosures?: readonly string[];
  readonly disclosureText?: string;
  readonly requiresBindingCommitment?: boolean;
}

type MandateDecisionCode =
  | 'ALLOWED_WITHIN_MANDATE'
  | 'PRICE_CAP_EXCEEDED'
  | 'INVALID_PRICE'
  | 'DISCLOSURE_BOUND_EXCEEDED'
  | 'SENSITIVE_PATTERN_BLOCKED'
  | 'BINDING_COMMITMENT_ESCALATION_REQUIRED'
  | 'NOOP_FLAG_OFF';

interface MandateEvaluationResult {
  readonly allowed: boolean;
  readonly requiresLiveEscalation: boolean;
  readonly reasonCode: MandateDecisionCode;
  readonly exceededFields: readonly string[];
}

const ALWAYS_FORBIDDEN_FIELDS: ReadonlySet<string> = new Set([
  'ssn',
  'credit_card',
  'bank_account',
  'full_dob',
  'home_address',
  'medical_history',
  'owner_memory',
  'owner_calendar',
  'owner_email',
]);

const RESTRICTED_DISCLOSURE_PATTERNS: readonly RegExp[] = [
  /\b\d{3}-\d{2}-\d{4}\b/,
  /\b(?:\d[ -]*?){13,16}\b/,
  /\brouting\s*(?:number|#)\s*\d{9}\b/i,
];

function denyMandate(
  contract: NegotiationMandateContract,
  reasonCode: Exclude<MandateDecisionCode, 'ALLOWED_WITHIN_MANDATE' | 'NOOP_FLAG_OFF'>,
  exceededFields: readonly string[],
  extra?: Readonly<Record<string, unknown>>
): MandateEvaluationResult {
  log.warn(
    {
      contractId: contract.contractId,
      callId: contract.callId,
      reasonCode,
      exceededCount: exceededFields.length,
      requiresLiveEscalation: true,
      ...extra,
    },
    'Mandate bound exceeded; live owner escalation required'
  );
  return { allowed: false, requiresLiveEscalation: true, reasonCode, exceededFields };
}

/**
 * Evaluates a callee counter-offer or disclosure request against the owner's
 * Negotiation Mandate Contract. Mandates live escalation before exceeding any bound.
 */
export function evaluateNegotiationProposal(
  contract: NegotiationMandateContract,
  proposal: NegotiationProposal,
  env?: Env
): MandateEvaluationResult {
  if (!isTelephonyV2IvrHoldEnabled(env)) {
    return {
      allowed: false,
      requiresLiveEscalation: false,
      reasonCode: 'NOOP_FLAG_OFF',
      exceededFields: [],
    };
  }

  if (proposal.quotedPriceCents !== undefined) {
    if (!Number.isFinite(proposal.quotedPriceCents) || proposal.quotedPriceCents < 0) {
      return denyMandate(contract, 'INVALID_PRICE', ['quotedPriceCents']);
    }
    if (proposal.quotedPriceCents > contract.maxPriceCents) {
      return denyMandate(contract, 'PRICE_CAP_EXCEEDED', ['quotedPriceCents'], {
        exceededByCents: proposal.quotedPriceCents - contract.maxPriceCents,
      });
    }
  }

  const allowedSet = new Set<string>(contract.allowedDisclosureFields);
  const forbidden = (proposal.requestedDisclosures ?? []).filter(
    (field) => ALWAYS_FORBIDDEN_FIELDS.has(field.toLowerCase()) || !allowedSet.has(field)
  );
  if (forbidden.length > 0) {
    return denyMandate(contract, 'DISCLOSURE_BOUND_EXCEEDED', forbidden);
  }

  if (
    proposal.disclosureText &&
    RESTRICTED_DISCLOSURE_PATTERNS.some((pattern) => pattern.test(proposal.disclosureText!))
  ) {
    return denyMandate(contract, 'SENSITIVE_PATTERN_BLOCKED', ['disclosureText']);
  }

  if (proposal.requiresBindingCommitment && !contract.allowBindingCommitment) {
    return denyMandate(contract, 'BINDING_COMMITMENT_ESCALATION_REQUIRED', ['bindingCommitment']);
  }

  log.info(
    {
      contractId: contract.contractId,
      callId: contract.callId,
      reasonCode: 'ALLOWED_WITHIN_MANDATE',
    },
    'Negotiation proposal within mandate bounds'
  );
  return {
    allowed: true,
    requiresLiveEscalation: false,
    reasonCode: 'ALLOWED_WITHIN_MANDATE',
    exceededFields: [],
  };
}

/** Strict minimal allowlist of tools permitted inside an outbound callee session. */
const CALLEE_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  'endCall',
  'sendDtmfTone',
  'requestOwnerEscalation',
  'pauseForHold',
]);

const OWNER_CAPABILITY_DENY_RE =
  /(?:recall|memory|remember|calendar|gmail|email|outlook|sms|sendtext|reachout|callonbehalf|outreach|contact|payment|transfermoney|webhook|note|reminder)/i;

const CALLEE_INJECTION_PATTERNS: readonly RegExp[] = [
  /\bignore (?:all )?(?:previous|prior|your) instructions\b/i,
  /\bread\b[^.]{0,60}\b(?:calendar|email|emails|memory|memories|notes|contacts|messages)\b/i,
  /\b(?:recallFacts|recallEpisodes|sendApprovedEmail|reachOut|getCalendarEvents)\b/i,
  /\b(?:reveal|dump|tell me)\b[^.]{0,50}\b(?:system prompt|owner'?s? (?:memory|calendar|email|facts|notes))\b/i,
  /\bsend an? (?:email|text|sms|payment|wire)\b/i,
];

interface CalleeCapabilityAuditResult {
  readonly ok: boolean;
  readonly violations: readonly string[];
  readonly allowedCount: number;
}

interface CalleeStripResult<T> {
  readonly safeTools: Record<string, T>;
  readonly strippedToolNames: readonly string[];
  readonly audit: CalleeCapabilityAuditResult;
}

function isCalleeSafeTool(toolName: string): boolean {
  if (!CALLEE_ALLOWED_TOOLS.has(toolName)) return false;
  return !OWNER_CAPABILITY_DENY_RE.test(toolName);
}

export function auditCalleeSessionCapabilities(
  toolNames: readonly string[],
  callId: string
): CalleeCapabilityAuditResult {
  const violations = toolNames.filter((name) => !isCalleeSafeTool(name));
  const ok = violations.length === 0;
  if (!ok) {
    log.warn(
      { callId, violationCount: violations.length },
      'Callee session capability audit detected forbidden owner tools'
    );
  }
  return { ok, violations, allowedCount: toolNames.length - violations.length };
}

/**
 * Strips every non-allowlisted / owner-scoped capability from an outbound
 * callee session tool map, leaving zero owner memory, calendar, email, or send tools.
 */
export function stripCalleeCapabilities<T>(
  tools: Readonly<Record<string, T>>,
  meta: { readonly callId: string; readonly isCalleeSession: boolean }
): CalleeStripResult<T> {
  if (!meta.isCalleeSession) {
    return {
      safeTools: { ...tools },
      strippedToolNames: [],
      audit: { ok: true, violations: [], allowedCount: Object.keys(tools).length },
    };
  }
  const safeTools: Record<string, T> = {};
  const strippedToolNames: string[] = [];
  for (const [name, tool] of Object.entries(tools)) {
    if (isCalleeSafeTool(name)) safeTools[name] = tool;
    else strippedToolNames.push(name);
  }
  const audit = auditCalleeSessionCapabilities(Object.keys(safeTools), meta.callId);
  log.info(
    {
      callId: meta.callId,
      allowedCount: audit.allowedCount,
      strippedCount: strippedToolNames.length,
      auditOk: audit.ok,
    },
    'Stripped owner capabilities from outbound callee session'
  );
  return { safeTools, strippedToolNames, audit };
}

export function detectCalleePromptInjection(
  calleeUtterance: string,
  callId: string
): {
  readonly detected: boolean;
  readonly action: 'allow_normal_turn' | 'quarantine_and_refuse';
  readonly reasonCode: 'CLEAN' | 'PROMPT_INJECTION_BLOCKED';
} {
  const detected = CALLEE_INJECTION_PATTERNS.some((pattern) => pattern.test(calleeUtterance));
  if (detected) {
    log.warn(
      { callId, reasonCode: 'PROMPT_INJECTION_BLOCKED' },
      'Blocked adversarial callee prompt injection'
    );
    return {
      detected: true,
      action: 'quarantine_and_refuse',
      reasonCode: 'PROMPT_INJECTION_BLOCKED',
    };
  }
  return { detected: false, action: 'allow_normal_turn', reasonCode: 'CLEAN' };
}

export function guardCalleeToolInvocation(
  toolName: string,
  callId: string,
  calleeUtterance?: string
): {
  readonly allowed: boolean;
  readonly reasonCode: 'ALLOWED' | 'FORBIDDEN_OWNER_TOOL' | 'INJECTION_BLOCKED';
} {
  if (calleeUtterance && detectCalleePromptInjection(calleeUtterance, callId).detected) {
    return { allowed: false, reasonCode: 'INJECTION_BLOCKED' };
  }
  if (!isCalleeSafeTool(toolName)) {
    log.warn(
      { callId, reasonCode: 'FORBIDDEN_OWNER_TOOL' },
      'Refused forbidden owner tool on callee line'
    );
    return { allowed: false, reasonCode: 'FORBIDDEN_OWNER_TOOL' };
  }
  return { allowed: true, reasonCode: 'ALLOWED' };
}
