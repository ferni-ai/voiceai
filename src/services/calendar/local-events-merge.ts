/**
 * Local calendar event merge helpers so voice-created events in local_calendar_events
 * and the unified store remain visible when Google Calendar is connected.
 *
 * @module services/calendar/local-events-merge
 */
import type { Firestore } from '@google-cloud/firestore';
import { getFirestoreDatabase } from '../../config/environment.js';
import type { CalendarEvent } from './calendar-service.js';
import type { CalendarEvent as UnifiedCalendarEvent } from './types.js';

let localCalendarDbPromise: Promise<Firestore> | null = null;

function localCalendarDb(): Promise<Firestore> {
  localCalendarDbPromise ??= import('@google-cloud/firestore').then(
    ({ Firestore }) =>
      new Firestore({
        projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
        databaseId: getFirestoreDatabase(),
      })
  );
  return localCalendarDbPromise;
}

export async function readLocalCalendarEventsInRange(
  userId: string,
  startDate: Date,
  endDate: Date
): Promise<CalendarEvent[]> {
  try {
    const db = await localCalendarDb();
    const snap = await db
      .collection('local_calendar_events')
      .where('userId', '==', userId)
      .limit(200)
      .get();
    const out: CalendarEvent[] = [];
    for (const doc of snap.docs) {
      const d = doc.data();
      const startTime = new Date(String(d.startTime ?? ''));
      const endTime = new Date(String(d.endTime ?? ''));
      if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) continue;
      if (startTime < startDate || startTime > endDate) continue;
      out.push({
        id: typeof d.id === 'string' && d.id ? d.id : doc.id,
        title: typeof d.title === 'string' && d.title ? d.title : '(No title)',
        description: typeof d.description === 'string' ? d.description : undefined,
        location: typeof d.location === 'string' ? d.location : undefined,
        startTime,
        endTime,
        isAllDay: Boolean(d.isAllDay),
        attendees: Array.isArray(d.attendees)
          ? d.attendees.filter((a): a is string => typeof a === 'string')
          : [],
        status: d.status === 'tentative' || d.status === 'cancelled' ? d.status : 'confirmed',
        calendarId: 'local',
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function mergeWithLocalEvents(
  googleEvents: CalendarEvent[],
  localEvents: CalendarEvent[],
  unifiedEvents: UnifiedCalendarEvent[],
  toCalendarEvent: (u: UnifiedCalendarEvent, calendarId: string) => CalendarEvent
): CalendarEvent[] {
  const seenIds = new Set<string>(googleEvents.map((e) => e.id).filter(Boolean));
  const seenSig = new Set<string>(
    googleEvents.map((e) => `${e.title.trim().toLowerCase()}|${e.startTime.getTime()}`)
  );
  const merged: CalendarEvent[] = [...googleEvents];

  const appendIfUnique = (ev: CalendarEvent, externalId?: string): void => {
    if (ev.status === 'cancelled') return;
    if (ev.id && seenIds.has(ev.id)) return;
    if (externalId && seenIds.has(externalId)) return;
    const sig = `${ev.title.trim().toLowerCase()}|${ev.startTime.getTime()}`;
    if (seenSig.has(sig)) return;
    if (ev.id) seenIds.add(ev.id);
    if (externalId) seenIds.add(externalId);
    seenSig.add(sig);
    merged.push(ev);
  };

  for (const ev of localEvents) appendIfUnique(ev);
  for (const u of unifiedEvents) {
    if (u.externalId && seenIds.has(u.externalId)) continue;
    appendIfUnique(toCalendarEvent(u, 'local'), u.externalId);
  }

  merged.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  return merged;
}
