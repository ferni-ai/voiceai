/**
 * Shared pure gate, domain-check, and privacy helpers for scoped lookups (W5 / M7).
 *
 * Pure domain module: zero Firestore imports, zero vendor SDKs, zero PII in logs.
 *
 * @module memory/domain/scoped-lookup-helpers
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { classifyFactDomain, isOntologyDomain, type OntologyDomain } from './fact-domain.js';
import { isForgotten } from './forgotten.js';
import {
  canPersonaReadDomain,
  getPersonaVisibilityRule,
  resolveOwnerHintsForDomains,
  type PersonaVisibilityRule,
} from './persona-visibility.js';
import type {
  ScopedLookupContext,
  ScopedLookupResult,
  ScopedLookupToolName,
} from './scoped-lookup-types.js';

const log = createLogger({ module: 'scoped-lookups' });

export const DEFAULT_LOOKUP_LIMIT = 20;

interface GatePass {
  readonly ok: true;
  readonly visibilityEnabled: boolean;
  readonly rule: PersonaVisibilityRule | null;
  readonly forgottenTopics: readonly string[];
}

export type GateOutcome<T> =
  GatePass | { readonly ok: false; readonly result: ScopedLookupResult<T> };

export function evaluateGate<T>(
  tool: ScopedLookupToolName,
  ctx: ScopedLookupContext
): GateOutcome<T> {
  if (ctx.crisisActive || ctx.memoryHeld || ctx.forgottenTopics === null) {
    const result: ScopedLookupResult<T> = {
      status: 'suppressed',
      items: [],
      withheldCount: 0,
      ownerHints: [],
    };
    log.debug(
      { tool, personaId: ctx.personaId, status: result.status, returnedCount: 0, withheldCount: 0 },
      'scopedLookup'
    );
    return { ok: false, result };
  }
  const visibilityEnabled = ctx.visibilityEnabled ?? flagOn('PERSONA_VISIBILITY', ctx.env);
  const rule = getPersonaVisibilityRule(ctx.personaId);
  if (visibilityEnabled && !rule) {
    const result: ScopedLookupResult<T> = {
      status: 'unknown_persona',
      items: [],
      withheldCount: 0,
      ownerHints: [],
    };
    log.debug(
      { tool, personaId: ctx.personaId, status: result.status, returnedCount: 0, withheldCount: 0 },
      'scopedLookup'
    );
    return { ok: false, result };
  }
  return { ok: true, visibilityEnabled, rule, forgottenTopics: ctx.forgottenTopics ?? [] };
}

export function finalizeLookup<T>(
  tool: ScopedLookupToolName,
  personaId: string,
  items: readonly T[],
  withheldDomains: ReadonlySet<OntologyDomain>,
  withheldCount: number,
  deniedByQuery: boolean
): ScopedLookupResult<T> {
  const ownerHints = resolveOwnerHintsForDomains([...withheldDomains], personaId);
  const status =
    items.length === 0 && (deniedByQuery || withheldCount > 0) ? 'denied_domain' : 'ok';
  log.debug(
    {
      tool,
      personaId,
      status,
      returnedCount: items.length,
      withheldCount,
      hintCount: ownerHints.length,
    },
    'scopedLookup'
  );
  return { status, items, withheldCount, ownerHints };
}

export const toEpochMs = (input: Date | string | null | undefined): number | null => {
  if (input === null || input === undefined) return null;
  const ms = input instanceof Date ? input.getTime() : Date.parse(input);
  return Number.isFinite(ms) ? ms : null;
};

export const isHardExcluded = (
  record: {
    readonly forgottenAt?: string | null;
    readonly retractedByUser?: boolean;
    readonly epistemicState?: string;
    readonly sensitivity?: string;
  },
  text: string,
  forgottenTopics: readonly string[]
): boolean =>
  record.forgottenAt != null ||
  record.retractedByUser === true ||
  record.epistemicState === 'retracted' ||
  record.epistemicState === 'quarantined' ||
  record.sensitivity === 'crisis_locked' ||
  record.sensitivity === 'minor_held' ||
  isForgotten(text, forgottenTopics);

export const matchesSearch = (haystack: string, query: string | undefined): boolean => {
  const q = query?.trim().toLowerCase();
  if (!q) return true;
  const lower = haystack.toLowerCase();
  return q.split(/\s+/).every((tok) => lower.includes(tok));
};

export function collectRecordDomains(
  explicit: OntologyDomain | undefined,
  text: string,
  fallback: OntologyDomain
): readonly OntologyDomain[] {
  const domains: OntologyDomain[] = [];
  const primary =
    explicit && isOntologyDomain(explicit) ? explicit : classifyFactDomain({ value: text });
  domains.push(primary === 'general' && fallback !== 'general' && !explicit ? fallback : primary);
  const inferred = classifyFactDomain({ value: text });
  if (inferred !== 'general' && !domains.includes(inferred)) domains.push(inferred);
  return domains;
}

export function checkQueryDomains(
  personaId: string,
  explicitDomain: OntologyDomain | undefined,
  queryText: string | undefined,
  withheldDomains: Set<OntologyDomain>
): boolean {
  let denied = false;
  if (
    explicitDomain &&
    !canPersonaReadDomain(personaId, explicitDomain, { includeLimited: false })
  ) {
    withheldDomains.add(explicitDomain);
    denied = true;
  }
  if (queryText?.trim()) {
    const inferred = classifyFactDomain({ value: queryText });
    if (
      inferred !== 'general' &&
      !canPersonaReadDomain(personaId, inferred, { includeLimited: false })
    ) {
      withheldDomains.add(inferred);
      denied = true;
    }
  }
  return denied;
}

export function allowAllDomains(
  personaId: string,
  domains: readonly OntologyDomain[],
  withheldDomains: Set<OntologyDomain>
): boolean {
  let ok = true;
  for (const domain of domains) {
    if (!canPersonaReadDomain(personaId, domain, { includeLimited: false })) {
      withheldDomains.add(domain);
      ok = false;
    }
  }
  return ok;
}
