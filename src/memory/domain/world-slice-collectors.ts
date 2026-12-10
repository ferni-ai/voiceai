/**
 * Section collectors for zero-read per-persona world slices (W3).
 *
 * Pure domain helpers: zero Firestore imports, zero vendor SDKs.
 *
 * @module memory/domain/world-slice-collectors
 */

import { containsContactData } from './contact-data.js';
import { classifyFactDomain, resolveRecordDomain, type OntologyDomain } from './fact-domain.js';
import { isForgotten } from './forgotten.js';
import {
  DEFAULT_BUSY_CALENDAR_LABEL,
  canPersonaReadDomain,
  getPersonaDomainAccess,
  getPersonaVisibilityRule,
  isSensitiveCalendarTitle,
  maskCalendarTitleForPersona,
} from './persona-visibility.js';
import type {
  SectionWrapper,
  WorldSliceCalendarEvent,
  WorldSliceCallSheet,
  WorldSliceFact,
  WorldSlicePerson,
} from './world-slice-types.js';

export interface SliceCollector {
  readonly lines: string[];
  withheld: number;
  add: (domain: OntologyDomain, rawText: string, prefix?: string) => void;
}

const cleanOneLine = (raw: string): string =>
  raw
    .normalize('NFKC')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function unwrapSection<T>(input: T | SectionWrapper<T> | undefined): T | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input === 'object' && 'value' in input && 'prov' in input) {
    const prov = (input as SectionWrapper<T>).prov;
    return prov && prov.builtAt === null ? undefined : (input as SectionWrapper<T>).value;
  }
  return input as T;
}

function canReadContent(personaId: string, primary: OntologyDomain, text: string): boolean {
  if (!canPersonaReadDomain(personaId, primary, { includeLimited: false })) return false;
  const inferred = classifyFactDomain({ value: text });
  return (
    inferred === 'general' || canPersonaReadDomain(personaId, inferred, { includeLimited: false })
  );
}

export function createSliceCollector(
  personaId: string,
  forgottenTopics: readonly string[]
): SliceCollector {
  const seen = new Set<string>();
  const collector: SliceCollector = {
    lines: [],
    withheld: 0,
    add(domain, rawText, prefix = '') {
      const cleaned = cleanOneLine(rawText);
      if (!cleaned) return;
      if (
        isForgotten(cleaned, forgottenTopics) ||
        containsContactData(cleaned) ||
        !canReadContent(personaId, domain, cleaned)
      ) {
        collector.withheld += 1;
        return;
      }
      const line = `- ${prefix}${cleaned}`;
      const key = line.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        collector.lines.push(line);
      }
    },
  };
  return collector;
}

function collectFacts(
  facts: readonly WorldSliceFact[] | undefined,
  collector: SliceCollector
): void {
  for (const f of facts ?? []) {
    if (
      f.forgottenAt != null ||
      f.retiredAt != null ||
      f.validTo != null ||
      f.retractedByUser === true ||
      f.epistemicState === 'retracted' ||
      f.epistemicState === 'quarantined' ||
      f.epistemicState === 'superseded'
    ) {
      collector.withheld += 1;
      continue;
    }
    const domain = resolveRecordDomain({
      subjectId: f.subjectId,
      attribute: f.attribute,
      openPredicate: f.openPredicate ?? undefined,
      value: f.value,
      displayText: f.displayText,
      text: f.text,
      domain: f.domain,
    });
    collector.add(domain, f.displayText ?? f.value ?? f.text ?? '');
  }
}

function collectCalendar(
  personaId: string,
  events: readonly WorldSliceCalendarEvent[] | undefined,
  forgottenTopics: readonly string[],
  collector: SliceCollector
): void {
  if (!events?.length) return;
  const canSchedule =
    canPersonaReadDomain(personaId, 'dates', { includeLimited: false }) ||
    canPersonaReadDomain(personaId, 'work', { includeLimited: false });
  if (!canSchedule) {
    collector.withheld += events.length;
    return;
  }
  const mustMask =
    getPersonaVisibilityRule(personaId)?.constraints.maskSensitiveCalendarTitles ?? true;
  for (const event of events) {
    const raw = cleanOneLine(event.title);
    if (!raw) continue;
    if (isForgotten(raw, forgottenTopics) || containsContactData(raw)) {
      collector.withheld += 1;
      continue;
    }
    const explicitDenied =
      event.domain !== undefined &&
      !canPersonaReadDomain(personaId, event.domain, { includeLimited: false });
    const inferred = classifyFactDomain({ value: raw });
    const contentDenied =
      inferred !== 'general' &&
      !canPersonaReadDomain(personaId, inferred, { includeLimited: false });
    const masked = maskCalendarTitleForPersona(personaId, raw);
    const shouldMask =
      masked.masked ||
      (mustMask && (explicitDenied || contentDenied || isSensitiveCalendarTitle(raw)));
    if ((explicitDenied || contentDenied) && !shouldMask) {
      collector.withheld += 1;
      continue;
    }
    const time = event.start ?? event.startTime;
    const label = shouldMask ? DEFAULT_BUSY_CALENDAR_LABEL : masked.title;
    const line = `- ${label}${time ? ` (${cleanOneLine(time)})` : ''}`;
    if (!collector.lines.includes(line)) collector.lines.push(line);
    if (explicitDenied || contentDenied) collector.withheld += 1;
  }
}

function collectPeople(
  personaId: string,
  people: readonly WorldSlicePerson[] | undefined,
  forgottenTopics: readonly string[],
  collector: SliceCollector
): void {
  if (!people?.length) return;
  const rule = getPersonaVisibilityRule(personaId);
  const access = getPersonaDomainAccess(personaId, 'people');
  if (!rule || access === 'NONE' || rule.constraints.allowPeopleDetail === 'none') {
    collector.withheld += people.length;
    return;
  }
  for (const p of people) {
    const name = cleanOneLine(p.name);
    if (
      p.forgottenAt != null ||
      !name ||
      isForgotten(name, forgottenTopics) ||
      containsContactData(name) ||
      (p.domain && !canPersonaReadDomain(personaId, p.domain, { includeLimited: false }))
    ) {
      collector.withheld += 1;
      continue;
    }
    if (access === 'L' || rule.constraints.allowPeopleDetail === 'limited') {
      if (!canReadContent(personaId, 'general', name)) {
        collector.withheld += 1;
        continue;
      }
      collector.lines.push(`- They may bring up ${name}; let them lead.`);
      continue;
    }
    const rel = p.relation ? cleanOneLine(p.relation) : '';
    if (rule.constraints.allowPeopleDetail === 'dates_only') {
      collector.add('people', rel ? `${name} (${rel})` : name);
      continue;
    }
    const thread =
      !p.sensitive && p.openThread && canReadContent(personaId, 'people', p.openThread)
        ? cleanOneLine(p.openThread)
        : '';
    collector.add('people', `${name}${rel ? ` (${rel})` : ''}${thread ? `: ${thread}` : ''}`);
  }
}

export function collectCallSheetLines(
  personaId: string,
  callSheet: WorldSliceCallSheet,
  forgottenTopics: readonly string[],
  collector: SliceCollector
): void {
  collectCalendar(personaId, callSheet.calendarEvents, forgottenTopics, collector);
  const unfinished = unwrapSection(callSheet.unfinished);
  for (const d of unfinished?.upcomingDates ?? []) {
    collector.add(d.domain ?? 'dates', d.text, d.on ? `${cleanOneLine(d.on)}: ` : '');
  }
  for (const l of unfinished?.openLoops ?? []) collector.add(l.domain ?? 'work', l.text);
  for (const o of unfinished?.ferniOwes ?? [])
    collector.add(o.domain ?? 'general', o.text, 'Promised: ');
  for (const h of callSheet.habits ?? []) {
    collector.add(h.domain ?? 'health', `${h.name}${h.status ? ` (${h.status})` : ''}`);
  }
  for (const note of callSheet.practiceNotes ?? []) collector.add('practice', note);
  for (const note of callSheet.relationshipNotes ?? []) collector.add('general', note);
  collectFacts(callSheet.facts, collector);
  collectPeople(personaId, unwrapSection(callSheet.people), forgottenTopics, collector);
  for (const item of unwrapSection(callSheet.changed) ?? []) {
    collector.add(classifyFactDomain({ value: item }), item);
  }
  for (const t of unwrapSection(callSheet.topics)?.recurring ?? []) {
    collector.add(classifyFactDomain({ value: t.label }), t.label);
  }
}
