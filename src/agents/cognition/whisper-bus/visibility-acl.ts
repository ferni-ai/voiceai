/**
 * Canonical W1-W5 Persona Domain Visibility ACL Matrix & Claim Filter.
 *
 * Enforces the 7-domain x persona R/L/NONE matrix programmatically before any
 * Loop-3 specialist consultation or handoff whisper transfer. Unknown or
 * prototype persona/domain keys fail closed to NONE; NONE domains are
 * hard-stripped (0.000 cross-domain leaks) with content-free owner hints;
 * L ("let them lead") strips all sensitive details; Alex masks sensitive
 * calendar titles; Jordan's money access is restricted to stated event budgets.
 *
 * @module agents/cognition/whisper-bus/visibility-acl
 */
import { containsContactData } from '../../../memory/domain/index.js';

const WHISPER_DOMAINS = [
  'general',
  'people',
  'dates',
  'health',
  'money',
  'practice',
  'work',
] as const;

export type WhisperDomain = (typeof WHISPER_DOMAINS)[number];
export type DomainAccess = 'R' | 'L' | 'NONE';

export const WHISPER_SPECIALISTS = [
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
] as const;

export type SpecialistPersonaId = (typeof WHISPER_SPECIALISTS)[number];

const MASKED_CALENDAR_LABEL = 'Appointment (busy)';
const LET_THEM_LEAD_STUB = '[let-them-lead sensitivity marker; 0 detail]';
const MAX_WHISPER_LINE_CHARS = 160;

type DomainRow = Readonly<Record<WhisperDomain, DomainAccess>>;

const ALL_NONE: DomainRow = {
  general: 'NONE',
  people: 'NONE',
  dates: 'NONE',
  health: 'NONE',
  money: 'NONE',
  practice: 'NONE',
  work: 'NONE',
};

/** Canonical W1-W5 7-domain x persona R/L/NONE matrix (pinned by W10 leak tests). */
const VISIBILITY_MATRIX: ReadonlyMap<string, DomainRow> = new Map<string, DomainRow>([
  [
    'ferni',
    { general: 'R', people: 'R', dates: 'R', health: 'L', money: 'L', practice: 'R', work: 'R' },
  ],
  [
    'maya-santos',
    {
      general: 'R',
      people: 'NONE',
      dates: 'NONE',
      health: 'R',
      money: 'NONE',
      practice: 'R',
      work: 'NONE',
    },
  ],
  [
    'peter-john',
    {
      general: 'R',
      people: 'NONE',
      dates: 'NONE',
      health: 'NONE',
      money: 'R',
      practice: 'NONE',
      work: 'R',
    },
  ],
  [
    'alex-chen',
    {
      general: 'R',
      people: 'R',
      dates: 'R',
      health: 'NONE',
      money: 'NONE',
      practice: 'NONE',
      work: 'R',
    },
  ],
  [
    'jordan-taylor',
    {
      general: 'R',
      people: 'R',
      dates: 'R',
      health: 'NONE',
      money: 'R',
      practice: 'NONE',
      work: 'R',
    },
  ],
  [
    'nayan-patel',
    {
      general: 'R',
      people: 'L',
      dates: 'NONE',
      health: 'L',
      money: 'NONE',
      practice: 'R',
      work: 'NONE',
    },
  ],
  ['joel-dickson', ALL_NONE],
  ['peter-lynch', ALL_NONE],
  ['john-bogle', ALL_NONE],
]);

const DOMAIN_OWNER_HINT: ReadonlyMap<WhisperDomain, SpecialistPersonaId> = new Map([
  ['health', 'maya-santos'],
  ['money', 'peter-john'],
  ['work', 'alex-chen'],
  ['dates', 'alex-chen'],
  ['people', 'jordan-taylor'],
  ['practice', 'nayan-patel'],
  ['general', 'maya-santos'],
]);

const KNOWN_DOMAINS: ReadonlySet<string> = new Set(WHISPER_DOMAINS);

const SENSITIVE_CALENDAR_RE =
  /\b(oncolog\w*|therap\w*|psychiatr\w*|psycholog\w*|cardiolog\w*|doctor|clinic|hospital|surgery|bankrupt\w*|divorce|attorney|lawyer|debt|tax audit|fertility|std|sti|rehab|counseling)\b/i;

const TIME_WINDOW_RE =
  /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)(?:\s*[-–]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm))?)\b/i;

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

/** Fail-closed W1-W5 domain access lookup; unknown or prototype keys always yield NONE. */
export function getDomainAccess(personaId: string, domain: string): DomainAccess {
  if (!KNOWN_DOMAINS.has(domain)) return 'NONE';
  const row = VISIBILITY_MATRIX.get(personaId);
  if (!row) return 'NONE';
  return row[domain as WhisperDomain];
}

/** Content-free domain-owner hint for out-of-domain lookups (W4/W5). */
export function resolveDomainOwnerHint(domain: WhisperDomain): SpecialistPersonaId | null {
  return DOMAIN_OWNER_HINT.get(domain) ?? null;
}

/** Masks sensitive medical/therapy/financial/legal calendar titles for Alex while keeping time windows. */
function maskSensitiveCalendarTitle(title: string): string {
  if (!SENSITIVE_CALENDAR_RE.test(title)) return title;
  const windowMatch = TIME_WINDOW_RE.exec(title);
  return windowMatch ? `${MASKED_CALENDAR_LABEL} at ${windowMatch[1]}` : MASKED_CALENDAR_LABEL;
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

/** Filters claims strictly under W1-W5 R/L/NONE ACLs and sub-domain constraints. */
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
      if (KNOWN_DOMAINS.has(claim.domain)) {
        blockedDomainSet.add(claim.domain);
        const owner = resolveDomainOwnerHint(claim.domain);
        if (owner) ownerHints[claim.domain] = owner;
      }
      continue;
    }

    if (access === 'L' || claim.sensitivity === 'let_them_lead') {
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
      (claim.isCalendarTitle || SENSITIVE_CALENDAR_RE.test(claim.summary))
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
