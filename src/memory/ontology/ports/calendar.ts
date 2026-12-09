/**
 * Ephemeral in-call Calendar Source-Record Port (Google Calendar & iOS EventKit).
 *
 * Source-record invariant (§4.2): raw calendar events are NEVER bulk-copied or persisted
 * into `bogle_users/{uid}/facts`. They are read live for the active call, projected into
 * ephemeral `OntologyHyperedge` frames, and sensitive titles (medical, therapy, legal)
 * are masked to `"appointment"` by default (`W2`).
 *
 * Strictly gated by `ONTOLOGY_MAPPERS` (off -> zero reads, zero writes).
 * Pure port module: zero Firestore imports.
 *
 * @module memory/ontology/ports/calendar
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { isSensitiveThread } from '../../recall/sensitive.js';
import { asClaimId, asConceptId, asEntityId } from '../domain/ids.js';
import type { OntologyHyperedge } from '../domain/relationship.js';
import { buildHyperedge, deriveHyperedgeId } from '../use-cases/graph-builders.js';
import { isValidMemberUserId } from '../use-cases/entity-redirect.js';
import {
  clipText,
  makeBelief,
  makeProvenance,
  makeTemporalWindow,
  ontologyMappersEnabled,
} from '../mapping/shared.js';

const log = createLogger({ module: 'ontology-port-calendar' });

const EXTRA_SENSITIVE_CALENDAR_RE =
  /\b(?:oncolog\w*|psychiatr\w*|psycholog\w*|counsel(?:or|ing)|attorney|lawyer|legal|court|custody|probation|rehab|detox|fertility|ivf|std|sti|clinic|mri|ct scan|ultrasound|radiology|chemotherapy|mental health)\b/i;

export const MASKED_CALENDAR_TITLE = 'appointment';

export type CalendarProvider = 'google_calendar' | 'eventkit';

export interface RawCalendarEvent {
  readonly id: string;
  readonly provider: CalendarProvider;
  readonly calendarId?: string;
  readonly title: string;
  readonly startIso: string;
  readonly endIso: string;
  readonly allDay?: boolean;
  readonly cancelled?: boolean;
}

export interface CalendarWindowQuery {
  readonly startIso: string;
  readonly endIso: string;
  readonly callerTimeZone?: string | null;
}

/** Source port implemented by Google Calendar OAuth or iOS EventKit device bridge. */
export interface CalendarSourcePort {
  readonly provider: CalendarProvider;
  readonly listUpcomingEvents: (
    userId: string,
    window: CalendarWindowQuery
  ) => Promise<readonly RawCalendarEvent[]>;
}

export interface EphemeralCalendarItem {
  readonly eventId: string;
  readonly externalUri: string;
  readonly renderedTitle: string;
  readonly titleMasked: boolean;
  readonly hyperedge: OntologyHyperedge;
}

export interface CalendarReadOptions extends CalendarWindowQuery {
  readonly maskSensitiveTitles?: boolean;
  readonly minorHeld?: boolean;
  readonly now?: Date;
}

export type CalendarReadResult =
  | {
      readonly ok: true;
      readonly provider: CalendarProvider;
      readonly ephemeral: true;
      readonly persistedToFacts: 0;
      readonly items: readonly EphemeralCalendarItem[];
      readonly callSheetSummary: string;
    }
  | {
      readonly ok: false;
      readonly reason: 'disabled' | 'not_member' | 'minor_held';
      readonly ephemeral: true;
      readonly persistedToFacts: 0;
      readonly items: readonly [];
    };

/** True when a calendar title reveals medical, therapy, grief, financial, or legal details. */
export function isSensitiveCalendarTitle(title: string): boolean {
  return isSensitiveThread(title) || EXTRA_SENSITIVE_CALENDAR_RE.test(title);
}

/** Masks sensitive calendar titles to `"appointment"` while preserving ordinary event names. */
export function maskSensitiveCalendarTitle(title: string): {
  readonly title: string;
  readonly masked: boolean;
} {
  const cleaned = clipText(title, 160);
  if (!cleaned) return { title: MASKED_CALENDAR_TITLE, masked: true };
  if (isSensitiveCalendarTitle(cleaned)) {
    return { title: MASKED_CALENDAR_TITLE, masked: true };
  }
  return { title: cleaned, masked: false };
}

function externalUriFor(event: RawCalendarEvent): string {
  const prefix = event.provider === 'google_calendar' ? 'uri:gcal' : 'uri:eventkit';
  const cal = event.calendarId ? `${event.calendarId}:` : '';
  return `${prefix}:${cal}${event.id}`;
}

/**
 * Reads live calendar events into ephemeral in-call `OntologyHyperedge` frames.
 * Zero writes to `facts`; sensitive titles masked by default.
 */
export async function readEphemeralCalendarHyperedges(
  port: CalendarSourcePort,
  userId: string,
  opts: CalendarReadOptions,
  env: Env = process.env
): Promise<CalendarReadResult> {
  if (!ontologyMappersEnabled(env)) {
    return { ok: false, reason: 'disabled', ephemeral: true, persistedToFacts: 0, items: [] };
  }
  if (!isValidMemberUserId(userId)) {
    return { ok: false, reason: 'not_member', ephemeral: true, persistedToFacts: 0, items: [] };
  }
  if (opts.minorHeld) {
    return { ok: false, reason: 'minor_held', ephemeral: true, persistedToFacts: 0, items: [] };
  }

  const events = await port.listUpcomingEvents(userId, {
    startIso: opts.startIso,
    endIso: opts.endIso,
    callerTimeZone: opts.callerTimeZone,
  });

  const shouldMask = opts.maskSensitiveTitles !== false;
  const nowIso = (opts.now ?? new Date()).toISOString();
  const conceptId = asConceptId('cnc_core:calendar_event');
  const items: EphemeralCalendarItem[] = [];
  let maskedCount = 0;

  for (const ev of events) {
    if (ev.cancelled) continue;
    const masked = shouldMask
      ? maskSensitiveCalendarTitle(ev.title)
      : { title: clipText(ev.title, 160) || MASKED_CALENDAR_TITLE, masked: false };
    if (masked.masked) maskedCount++;

    const externalUri = externalUriFor(ev);
    const temporal = makeTemporalWindow({
      validFrom: ev.startIso,
      validTo: ev.endIso,
      eventDate: ev.startIso.slice(0, 10),
      recordedAt: nowIso,
      callerTimeZone: opts.callerTimeZone ?? null,
      temporalCertainty: 'exact',
    });
    const provenance = makeProvenance({
      speaker: 'external_source',
      sourceKind: 'external_port',
      utteredAt: nowIso,
      externalUri,
      kind: 'evidence',
    });
    const hyperedge = buildHyperedge(
      userId,
      deriveHyperedgeId(conceptId, externalUri, ev.startIso),
      {
        eventConceptId: conceptId,
        trigger: masked.title,
        summary: clipText(masked.title, 200),
        roles: [{ role: 'agent', entityId: asEntityId('self') }],
        temporal,
        lifecycle: ev.startIso > nowIso ? 'upcoming' : 'ongoing',
        affect: { primaryEmotion: null, valence: 0, intensity: 0.2 },
        evidenceClaimIds: [asClaimId(`clm_ephemeral_${ev.id.replace(/[^\w:.@-]/g, '_')}`)],
        domain: 'work',
        sensitivity: masked.masked ? 'private_sensitive' : 'ordinary',
        belief: makeBelief(0.95, 1, 'direct_confirmed'),
        provenance,
      },
      null
    );
    if (hyperedge) {
      items.push({
        eventId: ev.id,
        externalUri,
        renderedTitle: masked.title,
        titleMasked: masked.masked,
        hyperedge,
      });
    }
  }

  log.debug(
    { uid: userId, provider: port.provider, count: items.length, maskedCount },
    'Projected ephemeral calendar hyperedges'
  );

  const summary =
    items.length === 0
      ? '0 events'
      : `${items.length} event${items.length === 1 ? '' : 's'}, first at ${items[0]!.hyperedge.temporal.validFrom?.slice(11, 16) ?? 'scheduled'}`;

  return {
    ok: true,
    provider: port.provider,
    ephemeral: true,
    persistedToFacts: 0,
    items,
    callSheetSummary: summary,
  };
}
