/**
 * Whisper-bus claim filter over the one persona x domain visibility matrix.
 *
 * Who may read which domain lives in memory/domain/persona-visibility.ts; this module
 * only applies the whisper-specific policy on top of it before any Loop-3 specialist
 * consultation or handoff whisper transfer: NONE domains are hard-stripped with
 * content-free owner hints; let-them-lead domains pass as a 0-detail marker; Alex sees
 * sensitive calendar titles masked; Jordan's money access is limited to stated event
 * budgets.
 *
 * @module agents/cognition/whisper-bus/visibility-acl
 */
import {
  containsContactData,
  getDomainAccess,
  isOntologyDomain,
  isSensitiveCalendarTitle,
  maskSensitiveCalendarTitle,
  releasesContent,
  resolveDomainOwnerHint,
  type OntologyDomain,
} from '../../../memory/domain/index.js';

export {
  getDomainAccess,
  resolveDomainOwnerHint,
  type DomainAccess,
} from '../../../memory/domain/index.js';

export type WhisperDomain = OntologyDomain;

export const WHISPER_SPECIALISTS = [
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
] as const;

export type SpecialistPersonaId = (typeof WHISPER_SPECIALISTS)[number];

const LET_THEM_LEAD_STUB = '[let-them-lead sensitivity marker; 0 detail]';
const MAX_WHISPER_LINE_CHARS = 160;

export interface WhisperClaim {
  readonly id: string;
  readonly domain: WhisperDomain;
  readonly summary: string;
  readonly isEventBudget?: boolean;
  readonly isCalendarTitle?: boolean;
  readonly sensitivity?: 'standard' | 'let_them_lead' | 'sensitive';
  readonly observedAt?: string;
}

export interface SpecialistAclFilterResult {
  readonly specialistId: string;
  readonly allowedClaims: readonly WhisperClaim[];
  readonly blockedClaimIds: readonly string[];
  readonly blockedDomains: readonly WhisperDomain[];
  readonly letThemLeadDomains: readonly WhisperDomain[];
  readonly maskedCount: number;
  readonly ownerHints: Readonly<Record<string, SpecialistPersonaId>>;
}

/** Strips phone numbers/emails and collapses whitespace into a single concise whisper line. */
export function sanitizeWhisperLine(raw: string): string {
  const single = raw.replace(/\s+/g, ' ').trim();
  if (!single) return '';
  const clean = containsContactData(single)
    ? single
        .split(/\s+/)
        .map((w) => (/[\d@]/.test(w) ? '' : w))
        .filter(Boolean)
        .join(' ')
        .trim()
    : single;
  return clean.length > MAX_WHISPER_LINE_CHARS
    ? `${clean.slice(0, MAX_WHISPER_LINE_CHARS - 1).trimEnd()}…`
    : clean;
}

/** Filters claims strictly under the R/L/NONE matrix and the whisper sub-domain rules. */
export function filterClaimsForSpecialist(
  specialistId: string,
  claims: readonly WhisperClaim[]
): SpecialistAclFilterResult {
  const allowedClaims: WhisperClaim[] = [];
  const blockedClaimIds: string[] = [];
  const blockedDomainSet = new Set<WhisperDomain>();
  const letThemLeadSet = new Set<WhisperDomain>();
  const ownerHints: Record<string, SpecialistPersonaId> = {};
  let maskedCount = 0;

  for (const claim of claims) {
    const access = getDomainAccess(specialistId, claim.domain);
    const jordanNonBudgetMoney =
      specialistId === 'jordan-taylor' && claim.domain === 'money' && claim.isEventBudget !== true;

    if (access === 'NONE' || jordanNonBudgetMoney) {
      blockedClaimIds.push(claim.id);
      if (isOntologyDomain(claim.domain)) {
        blockedDomainSet.add(claim.domain);
        ownerHints[claim.domain] = resolveDomainOwnerHint(claim.domain);
      }
      continue;
    }

    if (!releasesContent(specialistId, claim.domain) || claim.sensitivity === 'let_them_lead') {
      letThemLeadSet.add(claim.domain);
      allowedClaims.push({
        id: claim.id,
        domain: claim.domain,
        summary: LET_THEM_LEAD_STUB,
        sensitivity: 'let_them_lead',
        observedAt: claim.observedAt,
      });
      continue;
    }

    if (
      specialistId === 'alex-chen' &&
      (claim.isCalendarTitle === true || isSensitiveCalendarTitle(claim.summary))
    ) {
      const masked = maskSensitiveCalendarTitle(claim.summary);
      if (masked !== claim.summary) maskedCount++;
      allowedClaims.push({ ...claim, summary: masked });
      continue;
    }

    allowedClaims.push(claim);
  }

  return {
    specialistId,
    allowedClaims,
    blockedClaimIds,
    blockedDomains: [...blockedDomainSet],
    letThemLeadDomains: [...letThemLeadSet],
    maskedCount,
    ownerHints,
  };
}
