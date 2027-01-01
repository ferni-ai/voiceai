/**
 * Calendar Store External Import & Sync Helpers
 *
 * Coordinates external provider event imports (single & batch) and sync-queue
 * status transitions using injected cache/persistence callbacks.
 *
 * @module services/calendar/store/calendar-store-import
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
  UpdateEventInput,
} from '../types.js';
import {
  buildImportedCalendarEvent,
  buildNewCalendarEvent,
  buildUpdatedExternalEvent,
} from './calendar-store-records.js';

const log = getLogger();

export interface EventSyncPort {
  ensureLoaded: (userId: string) => Promise<void>;
  getUserEvents: (userId: string) => Map<string, CalendarEvent>;
  persist: (userId: string, event: CalendarEvent) => Promise<void>;
  deletePersisted: (userId: string, eventId: string) => Promise<void>;
  onCreatedSignal: (userId: string, event: CalendarEvent) => void;
}

export async function runCreateEvent(
  port: EventSyncPort,
  userId: string,
  input: CreateEventInput,
  source: CalendarProvider
): Promise<CalendarEvent> {
  await port.ensureLoaded(userId);
  const event = buildNewCalendarEvent(userId, input, source, new Date());
  port.getUserEvents(userId).set(event.id, event);
  await port.persist(userId, event);
  port.onCreatedSignal(userId, event);
  log.info({ userId, eventId: event.id, source }, 'Created calendar event');
  return event;
}

export async function runUpdateEvent(
  port: EventSyncPort,
  userId: string,
  eventId: string,
  updates: UpdateEventInput
): Promise<CalendarEvent | null> {
  await port.ensureLoaded(userId);
  const events = port.getUserEvents(userId);
  const event = events.get(eventId);
  if (!event) {
    log.warn({ userId, eventId }, 'Event not found for update');
    return null;
  }
  const updated: CalendarEvent = {
    ...event,
    ...updates,
    updatedAt: new Date(),
    syncStatus: event.syncStatus === 'synced' ? 'pending' : event.syncStatus,
  };
  events.set(eventId, updated);
  await port.persist(userId, updated);
  log.info({ userId, eventId }, 'Updated calendar event');
  return updated;
}

export async function runDeleteEvent(
  port: EventSyncPort,
  userId: string,
  eventId: string
): Promise<boolean> {
  await port.ensureLoaded(userId);
  const events = port.getUserEvents(userId);
  const event = events.get(eventId);
  if (!event) return false;

  if (event.syncStatus === 'synced' && event.externalId) {
    event.syncStatus = 'deleted';
    event.updatedAt = new Date();
    events.set(eventId, event);
    await port.persist(userId, event);
    log.info({ userId, eventId }, 'Marked synced event for deletion');
  } else {
    events.delete(eventId);
    await port.deletePersisted(userId, eventId);
    log.info({ userId, eventId }, 'Deleted local calendar event');
  }
  return true;
}

export async function runImportExternalEvent(
  port: EventSyncPort,
  params: {
    userId: string;
    provider: CalendarProvider;
    externalId: string;
    externalCalendarId: string;
    eventData: Omit<CreateEventInput, 'syncTo'>;
    etag?: string;
  }
): Promise<CalendarEvent> {
  const { userId, provider, externalId, externalCalendarId, eventData, etag } = params;
  await port.ensureLoaded(userId);
  const events = port.getUserEvents(userId);

  let existingEvent: CalendarEvent | undefined;
  for (const event of events.values()) {
    if (event.externalId === externalId && event.source === provider) {
      existingEvent = event;
      break;
    }
  }

  const now = new Date();
  if (existingEvent) {
    const updated = buildUpdatedExternalEvent(existingEvent, eventData, now, etag);
    events.set(existingEvent.id, updated);
    await port.persist(userId, updated);
    log.debug({ userId, eventId: existingEvent.id, provider }, 'Updated event from provider');
    return updated;
  }

  const event = buildImportedCalendarEvent(
    userId,
    provider,
    externalId,
    externalCalendarId,
    eventData,
    now,
    etag
  );
  events.set(event.id, event);
  await port.persist(userId, event);
  log.debug({ userId, eventId: event.id, provider, externalId }, 'Imported event from provider');
  return event;
}

export async function runImportEventsBatch(
  port: EventSyncPort,
  userId: string,
  provider: CalendarProvider,
  events: Array<Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>>
): Promise<number> {
  let imported = 0;
  for (const eventData of events) {
    try {
      await runImportExternalEvent(port, {
        userId,
        provider,
        externalId: eventData.externalId || `${provider}_${Date.now()}_${imported}`,
        externalCalendarId: eventData.externalCalendarId || 'primary',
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
      imported++;
    } catch (error) {
      log.warn({ error: String(error), userId, provider }, 'Failed to import event');
    }
  }
  log.info({ userId, provider, imported, total: events.length }, 'Imported events from provider');
  return imported;
}

export async function runMarkEventsForSync(
  port: EventSyncPort,
  userId: string,
  eventIds: string[]
): Promise<void> {
  await port.ensureLoaded(userId);
  const events = port.getUserEvents(userId);
  for (const eventId of eventIds) {
    const event = events.get(eventId);
    if (event && event.syncStatus === 'local') {
      event.syncStatus = 'pending';
      await port.persist(userId, event);
    }
  }
}
