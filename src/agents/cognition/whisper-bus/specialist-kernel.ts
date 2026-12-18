/**
 * Read-Only Specialist Whisper Kernel (Loop 3).
 *
 * Enforces W1-W5 R/L/NONE domain ACLs before invoking any specialist consult
 * function, executes strictly through executeReadOnlyGuarded, strips contact
 * data, and returns a concise provenance-tagged 1-line whisper without forcing
 * a spoken handoff.
 *
 * @module agents/cognition/whisper-bus/specialist-kernel
 */
import { createLogger } from '../../../utils/safe-logger.js';
import type { InsightProvenance } from '../dual-process/insight-envelope.js';
import { executeReadOnlyGuarded } from '../dual-process/read-only-guard.js';
import {
  filterClaimsForSpecialist,
  getDomainAccess,
  resolveDomainOwnerHint,
  sanitizeWhisperLine,
  type DomainAccess,
  type SpecialistPersonaId,
  type WhisperClaim,
  type WhisperDomain,
} from './visibility-acl.js';

export {
  getDomainAccess,
  resolveDomainOwnerHint,
  WHISPER_SPECIALISTS,
  type SpecialistPersonaId,
  type WhisperClaim,
  type WhisperDomain,
} from './visibility-acl.js';

const log = createLogger({ module: 'SpecialistWhisperKernel' });

const SPECIALIST_DISPLAY: Readonly<Record<SpecialistPersonaId, string>> = {
  'maya-santos': 'Maya',
  'peter-john': 'Peter',
  'alex-chen': 'Alex',
  'jordan-taylor': 'Jordan',
  'nayan-patel': 'Nayan',
};

export interface SpecialistWhisper {
  readonly id: string;
  readonly specialistId: SpecialistPersonaId;
  readonly specialistName: string;
  readonly primaryDomain: WhisperDomain;
  readonly line: string;
  readonly confidence: number;
  readonly provenance: readonly InsightProvenance[];
  readonly claimIds: readonly string[];
  readonly highStakes: boolean;
  readonly forcedHandoff: false;
  readonly accessLevels: Readonly<Record<string, DomainAccess>>;
}

export type SpecialistConsultFn = (
  input: {
    readonly specialistId: SpecialistPersonaId;
    readonly callerUtterance: string;
    readonly permittedClaims: readonly WhisperClaim[];
    readonly allowedDomains: readonly WhisperDomain[];
  },
  signal: AbortSignal
) => Promise<{
  readonly line: string;
  readonly confidence: number;
  readonly primaryDomain?: WhisperDomain;
  readonly highStakes?: boolean;
} | null>;

export interface SpecialistKernelRequest {
  readonly sessionId: string;
  readonly turnNumber: number;
  readonly specialistId: SpecialistPersonaId;
  readonly callerUtterance: string;
  readonly requestedDomains: readonly WhisperDomain[];
  readonly claims: readonly WhisperClaim[];
  readonly signal: AbortSignal;
  readonly consult?: SpecialistConsultFn;
}

export interface SpecialistKernelOutcome {
  readonly status: 'whisper' | 'denied' | 'aborted' | 'empty';
  readonly specialistId: SpecialistPersonaId;
  readonly whisper: SpecialistWhisper | null;
  readonly deniedDomains: readonly WhisperDomain[];
  readonly blockedClaimCount: number;
  readonly ownerHints: Readonly<Record<string, SpecialistPersonaId>>;
}

function defaultConsult(
  permittedClaims: readonly WhisperClaim[],
  allowedDomains: readonly WhisperDomain[]
): { line: string; confidence: number; primaryDomain: WhisperDomain; highStakes: boolean } | null {
  const concrete = permittedClaims.find((c) => c.sensitivity !== 'let_them_lead');
  if (!concrete) return null;
  const primaryDomain = allowedDomains.includes(concrete.domain)
    ? concrete.domain
    : (allowedDomains[0] ?? concrete.domain);
  return {
    line: concrete.summary,
    confidence: 0.8,
    primaryDomain,
    highStakes: primaryDomain === 'money' || primaryDomain === 'health',
  };
}

function evaluateDomainRequests(
  specialistId: SpecialistPersonaId,
  requestedDomains: readonly WhisperDomain[]
): {
  allowedDomains: WhisperDomain[];
  deniedDomains: WhisperDomain[];
  accessLevels: Record<string, DomainAccess>;
  ownerHints: Record<string, SpecialistPersonaId>;
} {
  const allowedDomains: WhisperDomain[] = [];
  const deniedDomains: WhisperDomain[] = [];
  const accessLevels: Record<string, DomainAccess> = {};
  const ownerHints: Record<string, SpecialistPersonaId> = {};
  for (const domain of requestedDomains) {
    const access = getDomainAccess(specialistId, domain);
    accessLevels[domain] = access;
    if (access === 'NONE') {
      deniedDomains.push(domain);
      const owner = resolveDomainOwnerHint(domain);
      if (owner) ownerHints[domain] = owner;
    } else {
      allowedDomains.push(domain);
    }
  }
  return { allowedDomains, deniedDomains, accessLevels, ownerHints };
}

/** Runs one read-only specialist whisper kernel under strict W1-W5 domain ACL enforcement. */
export async function runSpecialistKernel(
  req: SpecialistKernelRequest
): Promise<SpecialistKernelOutcome> {
  if (req.signal.aborted) {
    return {
      status: 'aborted',
      specialistId: req.specialistId,
      whisper: null,
      deniedDomains: [],
      blockedClaimCount: 0,
      ownerHints: {},
    };
  }

  const { allowedDomains, deniedDomains, accessLevels, ownerHints } = evaluateDomainRequests(
    req.specialistId,
    req.requestedDomains
  );
  const filtered = filterClaimsForSpecialist(req.specialistId, req.claims);
  for (const [dom, owner] of Object.entries(filtered.ownerHints)) ownerHints[dom] = owner;

  if (allowedDomains.length === 0) {
    log.info(
      {
        sessionId: req.sessionId,
        turnNumber: req.turnNumber,
        specialistId: req.specialistId,
        status: 'denied',
        deniedDomainCount: deniedDomains.length,
        blockedClaimCount: filtered.blockedClaimIds.length,
      },
      'WHISPER_KERNEL_ACL_DENIED'
    );
    return {
      status: 'denied',
      specialistId: req.specialistId,
      whisper: null,
      deniedDomains,
      blockedClaimCount: filtered.blockedClaimIds.length,
      ownerHints,
    };
  }

  const raw = await executeReadOnlyGuarded(
    { name: 'readOntologyContext', readOnly: true },
    async (sig) =>
      req.consult
        ? req.consult(
            {
              specialistId: req.specialistId,
              callerUtterance: req.callerUtterance,
              permittedClaims: filtered.allowedClaims,
              allowedDomains,
            },
            sig
          )
        : defaultConsult(filtered.allowedClaims, allowedDomains),
    req.signal
  );

  if (req.signal.aborted) {
    return {
      status: 'aborted',
      specialistId: req.specialistId,
      whisper: null,
      deniedDomains,
      blockedClaimCount: filtered.blockedClaimIds.length,
      ownerHints,
    };
  }

  const line = raw ? sanitizeWhisperLine(raw.line) : '';
  if (!raw || !line) {
    return {
      status: 'empty',
      specialistId: req.specialistId,
      whisper: null,
      deniedDomains,
      blockedClaimCount: filtered.blockedClaimIds.length,
      ownerHints,
    };
  }

  const primaryDomain =
    raw.primaryDomain && getDomainAccess(req.specialistId, raw.primaryDomain) !== 'NONE'
      ? raw.primaryDomain
      : allowedDomains[0]!;
  const claimIds = filtered.allowedClaims.map((c) => c.id);
  const provenance: InsightProvenance[] = [
    {
      source: `whisper:${req.specialistId}`,
      refId: claimIds[0] ?? `turn-${req.turnNumber}`,
      readOnly: true,
    },
    ...filtered.allowedClaims.slice(0, 2).map((c) => ({
      source: `claim:${c.domain}`,
      refId: c.id,
      readOnly: true as const,
    })),
  ];

  const whisper: SpecialistWhisper = {
    id: `w_${req.sessionId}_${req.turnNumber}_${req.specialistId}`,
    specialistId: req.specialistId,
    specialistName: SPECIALIST_DISPLAY[req.specialistId],
    primaryDomain,
    line,
    confidence: Math.max(0, Math.min(1, Math.round(raw.confidence * 100) / 100)),
    provenance,
    claimIds,
    highStakes: raw.highStakes ?? (primaryDomain === 'money' || primaryDomain === 'health'),
    forcedHandoff: false,
    accessLevels,
  };

  log.info(
    {
      sessionId: req.sessionId,
      turnNumber: req.turnNumber,
      specialistId: req.specialistId,
      status: 'whisper',
      allowedClaimCount: filtered.allowedClaims.length,
      blockedClaimCount: filtered.blockedClaimIds.length,
      maskedCount: filtered.maskedCount,
      deniedDomainCount: deniedDomains.length,
      confidence: whisper.confidence,
    },
    'WHISPER_KERNEL_COMPLETE'
  );

  return {
    status: 'whisper',
    specialistId: req.specialistId,
    whisper,
    deniedDomains,
    blockedClaimCount: filtered.blockedClaimIds.length,
    ownerHints,
  };
}
