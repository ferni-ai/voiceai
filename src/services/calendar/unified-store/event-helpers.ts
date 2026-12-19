/**
 * Pure event serialization, date-window, and record builder helpers for Unified Calendar Store.
 *
 * @module calendar/unified-store/event-helpers
 */

import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
  ProviderConnection,
  StoredCalendarEvent,
  StoredProviderConnection,
  SyncStatus,
  UpdateEventInput,
} from '../types.js';

function storedToEvent(stored: StoredCalendarEvent): CalendarEvent {
  return {
    ...stored,
    startTime: new Date(stored.startTime),
    endTime: new Date(stored.endTime),
    lastSyncAttempt:
      stored.lastSyncAttempt !== undefined ? new Date(stored.lastSyncAttempt) : undefined,
    createdAt: new Date(stored.createdAt),
    updatedAt: new Date(stored.updatedAt),
  };
}

export function eventToStored(event: CalendarEvent): StoredCalendarEvent {
  return {
    ...event,
    startTime: event.startTime.toISOString(),
    endTime: event.endTime.toISOString(),
    lastSyncAttempt: event.lastSyncAttempt?.toISOString(),
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

export function storedToProvider(stored: StoredProviderConnection): ProviderConnection {
  return {
    ...stored,
    lastSyncedAt: stored.lastSyncedAt !== undefined ? new Date(stored.lastSyncedAt) : undefined,
  };
}

function generateEventId(): string {
  return `evt_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
}

function resolveEventEndTime(
  startTime: Date,
  endTime: Date | undefined,
  durationMinutes: number | undefined
): Date {
  return endTime ?? new Date(startTime.getTime() + (durationMinutes ?? 60) * 60 * 1000);
}

export function getDayBounds(date: Date): { startOfDay: Date; endOfDay: Date } {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);
  return { startOfDay, endOfDay };
}

export function getWeekBounds(referenceDate: Date): { startOfWeek: Date; endOfWeek: Date } {
  const startOfWeek = new Date(referenceDate);
  startOfWeek.setDate(referenceDate.getDate() - referenceDate.getDay());
  startOfWeek.setHours(0, 0, 0, 0);

  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  endOfWeek.setHours(23, 59, 59, 999);
  return { startOfWeek, endOfWeek };
}

export function filterActiveEventsInRange(
  events: Iterable<CalendarEvent>,
  startDate: Date,
  endDate: Date
): CalendarEvent[] {
  const results: CalendarEvent[] = [];
  for (const event of events) {
    if (event.status === 'cancelled' || event.syncStatus === 'deleted') continue;
    if (event.endTime >= startDate && event.startTime <= endDate) {
      results.push(event);
    }
  }
  return results;
}

export function buildCreatedEvent(
  userId: string,
  input: CreateEventInput,
  source: CalendarProvider,
  now: Date
): CalendarEvent {
  const syncStatus: SyncStatus = source === 'ferni' ? 'local' : 'synced';
  return {
    id: generateEventId(),
    userId,
    title: input.title,
    description: input.description,
    location: input.location,
    startTime: input.startTime,
    endTime: resolveEventEndTime(input.startTime, input.endTime, input.durationMinutes),
    isAllDay: input.isAllDay ?? false,
    attendees: input.attendees ?? [],
    status: 'confirmed',
    source,
    syncStatus,
    reminders: input.reminders ?? [{ method: 'popup', minutesBefore: 15 }],
    color: input.color,
    recurrence: input.recurrence,
    createdAt: now,
    updatedAt: now,
  };
}

export function buildUpdatedEvent(
  event: CalendarEvent,
  updates: UpdateEventInput,
  now: Date
): CalendarEvent {
  return {
    ...event,
    ...updates,
    updatedAt: now,
    syncStatus: event.syncStatus === 'synced' ? 'pending' : event.syncStatus,
  };
}

export function buildExternalImportRecord(params: {
  userId: string;
  provider: CalendarProvider;
  externalId: string;
  externalCalendarId: string;
  eventData: Omit<CreateEventInput, 'syncTo'>;
  etag?: string;
  existingEvent?: CalendarEvent;
  now: Date;
}): CalendarEvent {
  const { userId, provider, externalId, externalCalendarId, eventData, etag, existingEvent, now } =
    params;
  const endTime = resolveEventEndTime(
    eventData.startTime,
    eventData.endTime,
    eventData.durationMinutes
  );

  if (existingEvent !== undefined) {
    return {
      ...existingEvent,
      title: eventData.title,
      description: eventData.description,
      location: eventData.location,
      startTime: eventData.startTime,
      endTime,
      isAllDay: eventData.isAllDay ?? false,
      attendees: eventData.attendees ?? [],
      reminders: eventData.reminders ?? [],
      syncStatus: 'synced',
      lastSyncAttempt: now,
      updatedAt: now,
      etag,
    };
  }

  return {
    id: generateEventId(),
    userId,
    title: eventData.title,
    description: eventData.description,
    location: eventData.location,
    startTime: eventData.startTime,
    endTime,
    isAllDay: eventData.isAllDay ?? false,
    attendees: eventData.attendees ?? [],
    status: 'confirmed',
    source: provider,
    externalId,
    externalCalendarId,
    syncStatus: 'synced',
    lastSyncAttempt: now,
    reminders: eventData.reminders ?? [],
    color: eventData.color,
    createdAt: now,
    updatedAt: now,
    etag,
  };
}

export interface ImportOnePayload {
  readonly externalId: string;
  readonly externalCalendarId: string;
  readonly eventData: Omit<CreateEventInput, 'syncTo'>;
  readonly etag?: string;
}

export async function runExternalEventImportBatch(
  provider: CalendarProvider,
  events: ReadonlyArray<Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>>,
  importOne: (payload: ImportOnePayload) => Promise<CalendarEvent>,
  onError: (error: unknown) => void
): Promise<number> {
  return events.reduce<Promise<number>>(async (accPromise, eventData, idx) => {
    const count = await accPromise;
    try {
      await importOne({
        externalId: eventData.externalId ?? `${provider}_${Date.now()}_${idx}`,
        externalCalendarId: eventData.externalCalendarId ?? 'primary',
        eventData: {
          title: eventData.title,
          description: eventData.description,
          location: eventData.location,
          startTime: eventData.startTime,
          endTime: eventData.endTime,
          isAllDay: eventData.isAllDay,
          attendees: eventData.attendees,
          reminders: eventData.reminders,
          color: eventData.color,
        },
        etag: eventData.etag,
      });
      return count + 1;
    } catch (error) {
      onError(error);
      return count;
    }
  }, Promise.resolve(0));
}

export function hydrateStoredEventsMap(
  docs: ReadonlyArray<{ data: () => unknown }>
): Map<string, CalendarEvent> {
  const events = new Map<string, CalendarEvent>();
  for (const doc of docs) {
    const stored = doc.data() as StoredCalendarEvent;
    events.set(stored.id, storedToEvent(stored));
  }
  return events;
}
