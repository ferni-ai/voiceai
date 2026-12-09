/**
 * 5 Persona-Scoped On-Demand Lookup Functions (Wave 3, W5 / M7):
 *   1. `recallPeople` — people & relationship lookups (`people` domain)
 *   2. `recallFacts` — bi-temporal fact/claim lookups respecting `validFrom`/`validTo` vs `asOf`
 *   3. `recallEpisodes` — past call/event hyperedge lookups
 *   4. `recallActivity` — structured activity/ledger lookups
 *   5. `recallCausalPatterns` — causal edge/pattern lookups
 *
 * Pure domain module: zero Firestore imports, zero vendor SDKs, zero PII in logs.
 *
 * @module memory/domain/scoped-lookups
 */

import { resolveRecordDomain, type OntologyDomain } from './fact-domain.js';
import { getPersonaDomainAccess } from './persona-visibility.js';
import {
  DEFAULT_LOOKUP_LIMIT,
  allowAllDomains,
  checkQueryDomains,
  collectRecordDomains,
  evaluateGate,
  finalizeLookup,
  isHardExcluded,
  matchesSearch,
  toEpochMs,
} from './scoped-lookup-helpers.js';
import type {
  RecallFactsQuery,
  RecallPeopleQuery,
  ScopedFactRecord,
  ScopedLookupContext,
  ScopedLookupResult,
  ScopedPersonRecord,
} from './scoped-lookup-types.js';

export type * from './scoped-lookup-types.js';
export { recallActivity, recallCausalPatterns, recallEpisodes } from './scoped-lookups-events.js';

/** 1. People & relationship lookup scoped by persona visibility (`people` domain). */
export function recallPeople(
  ctx: ScopedLookupContext,
  records: readonly ScopedPersonRecord[],
  query: RecallPeopleQuery = {}
): ScopedLookupResult<ScopedPersonRecord> {
  const gate = evaluateGate<ScopedPersonRecord>('recallPeople', ctx);
  if (!gate.ok) return gate.result;

  const withheld = new Set<OntologyDomain>();
  const access = gate.visibilityEnabled ? getPersonaDomainAccess(ctx.personaId, 'people') : 'R';
  if (
    gate.visibilityEnabled &&
    (access === 'NONE' || gate.rule?.constraints.allowPeopleDetail === 'none')
  ) {
    withheld.add('people');
    return finalizeLookup('recallPeople', ctx.personaId, [], withheld, records.length, true);
  }
  const limit = Math.max(1, query.limit ?? DEFAULT_LOOKUP_LIMIT);
  const items: ScopedPersonRecord[] = [];
  let withheldCount = 0;

  for (const person of records) {
    const combined = `${person.name} ${person.relation ?? ''} ${person.openThread ?? ''} ${person.notes ?? ''}`;
    if (isHardExcluded(person, combined, gate.forgottenTopics)) {
      withheldCount += 1;
      continue;
    }
    const headerDomains = collectRecordDomains(
      person.domain,
      `${person.name} ${person.relation ?? ''}`,
      'people'
    );
    if (gate.visibilityEnabled && !allowAllDomains(ctx.personaId, headerDomains, withheld)) {
      withheldCount += 1;
      continue;
    }
    if (!matchesSearch(`${person.name} ${person.relation ?? ''}`, query.query)) continue;

    if (
      gate.visibilityEnabled &&
      (access === 'L' || gate.rule?.constraints.allowPeopleDetail === 'limited')
    ) {
      items.push({ id: person.id, name: person.name, sensitive: true });
    } else if (
      gate.visibilityEnabled &&
      gate.rule?.constraints.allowPeopleDetail === 'dates_only'
    ) {
      items.push({ id: person.id, name: person.name, relation: person.relation ?? null });
    } else {
      const threadOk =
        !gate.visibilityEnabled ||
        (!person.sensitive &&
          (!person.openThread ||
            allowAllDomains(
              ctx.personaId,
              collectRecordDomains(undefined, person.openThread, 'people'),
              withheld
            )));
      const notesOk =
        !gate.visibilityEnabled ||
        (!person.sensitive &&
          (!person.notes ||
            allowAllDomains(
              ctx.personaId,
              collectRecordDomains(undefined, person.notes, 'people'),
              withheld
            )));
      items.push({
        ...person,
        openThread: threadOk ? (person.openThread ?? null) : null,
        notes: notesOk ? (person.notes ?? null) : null,
      });
    }
    if (items.length >= limit) break;
  }
  return finalizeLookup('recallPeople', ctx.personaId, items, withheld, withheldCount, false);
}

/** 2. Bi-temporal fact/claim lookup respecting `validFrom`/`validTo` against `asOf`. */
export function recallFacts(
  ctx: ScopedLookupContext,
  records: readonly ScopedFactRecord[],
  query: RecallFactsQuery = {}
): ScopedLookupResult<ScopedFactRecord> {
  const gate = evaluateGate<ScopedFactRecord>('recallFacts', ctx);
  if (!gate.ok) return gate.result;

  const hasAsOf = query.asOf !== undefined;
  const asOfMs = hasAsOf ? toEpochMs(query.asOf) : (query.now ?? new Date()).getTime();
  if (asOfMs === null) return finalizeLookup('recallFacts', ctx.personaId, [], new Set(), 0, false);

  const withheld = new Set<OntologyDomain>();
  const denied = gate.visibilityEnabled
    ? checkQueryDomains(ctx.personaId, query.domain, query.query, withheld)
    : false;
  if (denied && query.domain) {
    return finalizeLookup('recallFacts', ctx.personaId, [], withheld, records.length, true);
  }

  const limit = Math.max(1, query.limit ?? DEFAULT_LOOKUP_LIMIT);
  const items: ScopedFactRecord[] = [];
  let withheldCount = 0;

  for (const fact of records) {
    const text = `${fact.attribute} ${fact.openPredicate ?? ''} ${fact.value} ${fact.displayText ?? ''}`;
    if (isHardExcluded(fact, text, gate.forgottenTopics)) {
      withheldCount += 1;
      continue;
    }
    const fromMs = toEpochMs(fact.temporal?.validFrom ?? fact.validFrom ?? null);
    const toEndMs = toEpochMs(fact.temporal?.validTo ?? fact.validTo ?? null);
    const retired = fact.retiredAt ?? fact.supersededAt ?? fact.temporal?.supersededAt ?? null;
    if ((fromMs !== null && fromMs > asOfMs) || (toEndMs !== null && toEndMs <= asOfMs)) continue;
    if (!hasAsOf && (retired !== null || fact.epistemicState === 'superseded')) continue;
    if (
      (query.subjectId && fact.subjectId !== query.subjectId) ||
      (query.attribute && fact.attribute !== query.attribute)
    ) {
      continue;
    }

    const domain = resolveRecordDomain({
      subjectId: fact.subjectId,
      attribute: fact.attribute,
      openPredicate: fact.openPredicate ?? undefined,
      value: fact.value,
      displayText: fact.displayText,
      domain: fact.domain,
    });
    if ((query.domain && domain !== query.domain) || !matchesSearch(text, query.query)) continue;
    if (
      gate.visibilityEnabled &&
      !allowAllDomains(ctx.personaId, collectRecordDomains(domain, text, domain), withheld)
    ) {
      withheldCount += 1;
      continue;
    }
    items.push({ ...fact, domain });
    if (items.length >= limit) break;
  }
  return finalizeLookup('recallFacts', ctx.personaId, items, withheld, withheldCount, denied);
}
