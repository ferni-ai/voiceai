/**
 * Event, Activity, and Causal Pattern Persona-Scoped Lookups (Wave 3, W5 / M7):
 *   3. `recallEpisodes` — past call/event hyperedge lookups
 *   4. `recallActivity` — structured activity/ledger lookups
 *   5. `recallCausalPatterns` — causal edge/pattern lookups
 *
 * Pure domain module: zero Firestore imports, zero vendor SDKs, zero PII in logs.
 *
 * @module memory/domain/scoped-lookups-events
 */

import type { OntologyDomain } from './fact-domain.js';
import {
  DEFAULT_BUSY_CALENDAR_LABEL,
  isSensitiveCalendarTitle,
  maskCalendarTitleForPersona,
} from './persona-visibility.js';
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
  RecallActivityQuery,
  RecallCausalPatternsQuery,
  RecallEpisodesQuery,
  ScopedActivityRecord,
  ScopedCausalPatternRecord,
  ScopedEpisodeRecord,
  ScopedLookupContext,
  ScopedLookupResult,
} from './scoped-lookup-types.js';

const CAUSAL_PREDICATES = new Set([
  'causes',
  'enables',
  'blocks',
  'aggravates',
  'mitigates',
  'correlates_with',
  'triggers',
]);

/** 3. Past call/event hyperedge lookup scoped by persona domain. */
export function recallEpisodes(
  ctx: ScopedLookupContext,
  records: readonly ScopedEpisodeRecord[],
  query: RecallEpisodesQuery = {}
): ScopedLookupResult<ScopedEpisodeRecord> {
  const gate = evaluateGate<ScopedEpisodeRecord>('recallEpisodes', ctx);
  if (!gate.ok) return gate.result;

  const withheld = new Set<OntologyDomain>();
  const denied = gate.visibilityEnabled
    ? checkQueryDomains(ctx.personaId, query.domain, query.query, withheld)
    : false;
  if (denied && query.domain) {
    return finalizeLookup('recallEpisodes', ctx.personaId, [], withheld, records.length, true);
  }

  const fromMs = toEpochMs(query.from);
  const toEndMs = toEpochMs(query.to);
  const limit = Math.max(1, query.limit ?? DEFAULT_LOOKUP_LIMIT);
  const items: ScopedEpisodeRecord[] = [];
  let withheldCount = 0;

  for (const ep of records) {
    const text = `${ep.trigger} ${ep.summary}`;
    if (isHardExcluded(ep, text, gate.forgottenTopics)) {
      withheldCount += 1;
      continue;
    }
    if (!query.includeCancelled && ep.lifecycle === 'cancelled') continue;
    const epMs = toEpochMs(
      ep.temporal?.validFrom ?? ep.eventDate ?? ep.temporal?.eventDate ?? null
    );
    if (
      (fromMs !== null && epMs !== null && epMs < fromMs) ||
      (toEndMs !== null && epMs !== null && epMs > toEndMs)
    ) {
      continue;
    }

    const domains = collectRecordDomains(ep.domain, text, ep.eventDate ? 'dates' : 'general');
    if ((query.domain && !domains.includes(query.domain)) || !matchesSearch(text, query.query)) {
      continue;
    }
    if (gate.visibilityEnabled && !allowAllDomains(ctx.personaId, domains, withheld)) {
      withheldCount += 1;
      continue;
    }
    const mustMask =
      gate.visibilityEnabled && (gate.rule?.constraints.maskSensitiveCalendarTitles ?? true);
    items.push({
      ...ep,
      trigger:
        mustMask && isSensitiveCalendarTitle(ep.trigger)
          ? DEFAULT_BUSY_CALENDAR_LABEL
          : maskCalendarTitleForPersona(ctx.personaId, ep.trigger).title,
      summary:
        mustMask && isSensitiveCalendarTitle(ep.summary) ? DEFAULT_BUSY_CALENDAR_LABEL : ep.summary,
    });
    if (items.length >= limit) break;
  }
  return finalizeLookup('recallEpisodes', ctx.personaId, items, withheld, withheldCount, denied);
}

/** 4. Structured activity/ledger lookup scoped by persona domain. */
export function recallActivity(
  ctx: ScopedLookupContext,
  records: readonly ScopedActivityRecord[],
  query: RecallActivityQuery = {}
): ScopedLookupResult<ScopedActivityRecord> {
  const gate = evaluateGate<ScopedActivityRecord>('recallActivity', ctx);
  if (!gate.ok) return gate.result;

  const withheld = new Set<OntologyDomain>();
  const denied = gate.visibilityEnabled
    ? checkQueryDomains(ctx.personaId, query.domain, query.query, withheld)
    : false;
  if (denied && query.domain) {
    return finalizeLookup('recallActivity', ctx.personaId, [], withheld, records.length, true);
  }

  const limit = Math.max(1, query.limit ?? DEFAULT_LOOKUP_LIMIT);
  const items: ScopedActivityRecord[] = [];
  let withheldCount = 0;

  for (const act of records) {
    const text = [
      act.kind,
      act.subject.name,
      act.subject.relationship ?? '',
      act.asked?.words ?? '',
      act.outcome?.summary ?? '',
      act.outcome?.theySaid ?? '',
    ].join(' ');
    if (isHardExcluded(act, text, gate.forgottenTopics)) {
      withheldCount += 1;
      continue;
    }
    if (
      (query.kind && act.kind !== query.kind) ||
      (query.states !== undefined && query.states.length > 0 && !query.states.includes(act.state))
    ) {
      continue;
    }
    const domains = collectRecordDomains(act.domain, text, 'work');
    if ((query.domain && !domains.includes(query.domain)) || !matchesSearch(text, query.query)) {
      continue;
    }
    if (gate.visibilityEnabled && !allowAllDomains(ctx.personaId, domains, withheld)) {
      withheldCount += 1;
      continue;
    }
    items.push(act);
    if (items.length >= limit) break;
  }
  return finalizeLookup('recallActivity', ctx.personaId, items, withheld, withheldCount, denied);
}

/** 5. Causal edge/pattern lookup scoped by persona domain. */
export function recallCausalPatterns(
  ctx: ScopedLookupContext,
  records: readonly ScopedCausalPatternRecord[],
  query: RecallCausalPatternsQuery = {}
): ScopedLookupResult<ScopedCausalPatternRecord> {
  const gate = evaluateGate<ScopedCausalPatternRecord>('recallCausalPatterns', ctx);
  if (!gate.ok) return gate.result;

  const withheld = new Set<OntologyDomain>();
  const denied = gate.visibilityEnabled
    ? checkQueryDomains(ctx.personaId, query.domain, query.query, withheld)
    : false;
  if (denied && query.domain) {
    return finalizeLookup(
      'recallCausalPatterns',
      ctx.personaId,
      [],
      withheld,
      records.length,
      true
    );
  }

  const limit = Math.max(1, query.limit ?? DEFAULT_LOOKUP_LIMIT);
  const items: ScopedCausalPatternRecord[] = [];
  let withheldCount = 0;

  for (const edge of records) {
    if (
      !edge.views?.includes('causal') &&
      edge.causalMeta === undefined &&
      !CAUSAL_PREDICATES.has(edge.predicate)
    ) {
      continue;
    }
    const text = `${edge.predicate} ${edge.qualifier ?? ''} ${edge.causalMeta?.mechanism ?? ''}`;
    if (isHardExcluded(edge, text, gate.forgottenTopics)) {
      withheldCount += 1;
      continue;
    }
    if (query.entityId && edge.sourceId !== query.entityId && edge.targetId !== query.entityId) {
      continue;
    }
    if (query.modifiableOnly && edge.causalMeta?.modifiableByCaller !== true) continue;
    const domains = collectRecordDomains(edge.domain, text, 'general');
    if ((query.domain && !domains.includes(query.domain)) || !matchesSearch(text, query.query)) {
      continue;
    }
    if (gate.visibilityEnabled && !allowAllDomains(ctx.personaId, domains, withheld)) {
      withheldCount += 1;
      continue;
    }
    items.push(edge);
    if (items.length >= limit) break;
  }
  return finalizeLookup(
    'recallCausalPatterns',
    ctx.personaId,
    items,
    withheld,
    withheldCount,
    denied
  );
}
