/** Unified Calendar Store facade; helpers live under `./unified-store/`. */

import type { Firestore as FirestoreType } from '@google-cloud/firestore';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { getLogger } from '../../utils/safe-logger.js';
import { recordCalendarSignal } from '../data-layer/domain-signals.js';
import { onCalendarEventChange } from '../data-layer/hooks/calendar-hooks.js';
import { calendarLoadFailed } from './calendar-load-state.js';
import { withOutlookEvents } from './providers/outlook-state.js';
import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
  DayOverview,
  ProviderConnection,
  TimeSlot,
  UpdateEventInput,
  WeekOverview,
} from './types.js';
import {
  buildWeekDayDates,
  computeDayOverview,
  computeFreeTimeSlots,
  computeWeekOverview,
} from './unified-store/availability-analytics.js';
import {
  buildCreatedEvent,
  buildExternalImportRecord,
  buildUpdatedEvent,
  eventToStored,
  filterActiveEventsInRange,
  getDayBounds,
  getWeekBounds,
  hydrateStoredEventsMap,
  runExternalEventImportBatch,
} from './unified-store/event-helpers.js';
import {
  buildUnifiedCalendarView,
  clearCachedPreferences,
  loadCalendarPreferences,
  saveCalendarPreference,
  saveCalendarPreferencesBatch,
  type CalendarPreference,
  type PreferencesFirestoreLike,
  type PreferencesStoreDeps,
  type UnifiedCalendarView,
} from './unified-store/preferences-store.js';
import {
  deleteProviderConnectionRecord,
  findProviderConnection,
  listProviderConnections,
  loadProvidersFromFirestore,
  resetCachedProviders,
  saveProviderConnection,
  type ProviderFirestoreLike,
  type ProviderStoreDeps,
} from './unified-store/provider-store.js';

export type { CalendarPreference, UnifiedCalendarView };

const log = getLogger();
const getUserEventsCollection = (userId: string): string => `users/${userId}/calendar_events`;

let db: FirestoreType | null = null;
let dbInitPromise: Promise<FirestoreType | null> | null = null;

async function initializeFirestore(): Promise<FirestoreType | null> {
  try {
    const { sharedFirestore } = await import('../../utils/shared-firestore.js');
    db = sharedFirestore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCLOUD_PROJECT,
      databaseId: process.env.FIRESTORE_DATABASE ?? '(default)',
    });
    log.info('Unified calendar Firestore initialized');
    return db;
  } catch (error) {
    log.warn({ error }, 'Firestore not available for unified calendar');
    dbInitPromise = null;
    return null;
  }
}

async function getFirestore(): Promise<FirestoreType | null> {
  if (db !== null) return db;
  dbInitPromise ??= initializeFirestore();
  return dbInitPromise;
}

const eventCache = new Map<string, Map<string, CalendarEvent>>();
const loadedUsers = new Set<string>();

const preferencesDeps: PreferencesStoreDeps = {
  getFirestore: async () => (await getFirestore()) as PreferencesFirestoreLike | null,
  sanitizeDocId: (raw) => String(cleanForFirestore(raw)),
  logInfo: (meta, msg) => log.info(meta, msg),
  logWarn: (meta, msg) => log.warn(meta, msg),
  logError: (meta, msg) => log.error(meta, msg),
};

const providerDeps: ProviderStoreDeps = {
  getFirestore: async () => (await getFirestore()) as ProviderFirestoreLike | null,
  cleanForWrite: (data) => cleanForFirestore(data),
  ensureLoaded: async (userId) => loadUserData(userId),
  logInfo: (meta, msg) => log.info(meta, msg),
  logError: (meta, msg) => log.error(meta, msg),
};

function cacheEmpty(userId: string): void {
  loadedUsers.add(userId);
  eventCache.set(userId, new Map());
  resetCachedProviders(userId, new Map());
}

async function loadUserData(userId: string): Promise<void> {
  if (loadedUsers.has(userId)) return;

  const firestore = await getFirestore();
  if (firestore === null) {
    cacheEmpty(userId);
    return;
  }

  try {
    const [eventsSnapshot, providers] = await Promise.all([
      firestore.collection(getUserEventsCollection(userId)).get(),
      loadProvidersFromFirestore(userId, firestore as ProviderFirestoreLike),
    ]);

    const events = hydrateStoredEventsMap(eventsSnapshot.docs);
    eventCache.set(userId, events);
    loadedUsers.add(userId);
    log.debug(
      { userId, eventCount: events.size, providerCount: providers.size },
      'Loaded user calendar data'
    );
  } catch (error) {
    if (calendarLoadFailed(userId, error)) return;
    cacheEmpty(userId);
  }
}

export async function getEvents(
  userId: string,
  startDate: Date,
  endDate: Date
): Promise<CalendarEvent[]> {
  await loadUserData(userId);
  const events = eventCache.get(userId) ?? new Map<string, CalendarEvent>();
  const results = filterActiveEventsInRange(events.values(), startDate, endDate);
  return withOutlookEvents(userId, startDate, endDate, results);
}

export async function getEventsForDay(userId: string, date: Date): Promise<CalendarEvent[]> {
  const { startOfDay, endOfDay } = getDayBounds(date);
  return getEvents(userId, startOfDay, endOfDay);
}
export async function getEventsForWeek(
  userId: string,
  referenceDate: Date = new Date()
): Promise<CalendarEvent[]> {
  const { startOfWeek, endOfWeek } = getWeekBounds(referenceDate);
  return getEvents(userId, startOfWeek, endOfWeek);
}
export async function getEventById(userId: string, eventId: string): Promise<CalendarEvent | null> {
  await loadUserData(userId);
  return eventCache.get(userId)?.get(eventId) ?? null;
}

export async function createEvent(
  userId: string,
  input: CreateEventInput,
  source: CalendarProvider = 'ferni'
): Promise<CalendarEvent> {
  await loadUserData(userId);
  const event = buildCreatedEvent(userId, input, source, new Date());

  const events = eventCache.get(userId) ?? new Map<string, CalendarEvent>();
  events.set(event.id, event);
  eventCache.set(userId, events);

  await persistEvent(userId, event);
  recordCalendarSignal(userId, 'meeting_scheduled', {
    title: event.title,
    duration: Math.round((event.endTime.getTime() - event.startTime.getTime()) / 60000),
  });

  log.info({ userId, eventId: event.id, source }, 'Created calendar event');
  return event;
}

export async function updateEvent(
  userId: string,
  eventId: string,
  updates: UpdateEventInput
): Promise<CalendarEvent | null> {
  await loadUserData(userId);
  const events = eventCache.get(userId);
  const event = events?.get(eventId);
  if (event === undefined || events === undefined) {
    log.warn({ userId, eventId }, 'Event not found for update');
    return null;
  }

  const updated = buildUpdatedEvent(event, updates, new Date());
  events.set(eventId, updated);
  await persistEvent(userId, updated);
  log.info({ userId, eventId }, 'Updated calendar event');
  return updated;
}

export async function deleteEvent(userId: string, eventId: string): Promise<boolean> {
  await loadUserData(userId);
  const events = eventCache.get(userId);
  const event = events?.get(eventId);
  if (event === undefined || events === undefined) return false;

  if (event.syncStatus === 'synced' && event.externalId !== undefined && event.externalId !== '') {
    event.syncStatus = 'deleted';
    event.updatedAt = new Date();
    events.set(eventId, event);
    await persistEvent(userId, event);
    log.info({ userId, eventId }, 'Marked synced event for deletion');
  } else {
    events.delete(eventId);
    await deletePersistedEvent(userId, eventId);
    log.info({ userId, eventId }, 'Deleted local calendar event');
  }
  return true;
}

// eslint-disable-next-line max-params -- public signature preserved for calendar sync callers
export async function importExternalEvent(
  userId: string,
  provider: CalendarProvider,
  externalId: string,
  externalCalendarId: string,
  eventData: Omit<CreateEventInput, 'syncTo'>,
  etag?: string
): Promise<CalendarEvent> {
  await loadUserData(userId);
  const events = eventCache.get(userId) ?? new Map<string, CalendarEvent>();
  const existingEvent = Array.from(events.values()).find(
    (ev) => ev.externalId === externalId && ev.source === provider
  );

  const record = buildExternalImportRecord({
    userId,
    provider,
    externalId,
    externalCalendarId,
    eventData,
    etag,
    existingEvent,
    now: new Date(),
  });

  events.set(record.id, record);
  eventCache.set(userId, events);
  await persistEvent(userId, record);

  log.debug(
    { userId, eventId: record.id, provider, externalId },
    existingEvent !== undefined ? 'Updated event from provider' : 'Imported event from provider'
  );
  return record;
}

export async function importEventsFromProvider(
  userId: string,
  provider: CalendarProvider,
  events: Array<Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>>
): Promise<number> {
  const imported = await runExternalEventImportBatch(
    provider,
    events,
    async (p) =>
      importExternalEvent(
        userId,
        provider,
        p.externalId,
        p.externalCalendarId,
        p.eventData,
        p.etag
      ),
    (error) => log.warn({ error: String(error), userId, provider }, 'Failed to import event')
  );
  log.info({ userId, provider, imported, total: events.length }, 'Imported events from provider');
  return imported;
}

export async function getProviderConnections(userId: string): Promise<ProviderConnection[]> {
  return listProviderConnections(userId, providerDeps);
}

export async function getProviderConnection(
  userId: string,
  provider: CalendarProvider
): Promise<ProviderConnection | null> {
  return findProviderConnection(userId, provider, providerDeps);
}

export async function hasAnyProviderConnected(userId: string): Promise<boolean> {
  const connections = await getProviderConnections(userId);
  return connections.some((c) => c.connected);
}

export async function updateProviderConnection(
  userId: string,
  connection: ProviderConnection
): Promise<void> {
  return saveProviderConnection(userId, connection, providerDeps);
}

export async function removeProviderConnection(
  userId: string,
  provider: CalendarProvider
): Promise<void> {
  return deleteProviderConnectionRecord(userId, provider, providerDeps);
}

export async function findFreeTimeSlots(
  userId: string,
  date: Date,
  options: { minDurationMinutes?: number; workDayOnly?: boolean } = {}
): Promise<TimeSlot[]> {
  const events = await getEventsForDay(userId, date);
  return computeFreeTimeSlots(events, date, options);
}

export async function isTimeSlotAvailable(
  userId: string,
  startTime: Date,
  endTime: Date
): Promise<boolean> {
  const events = await getEvents(userId, startTime, endTime);
  return events.filter((e) => !e.isAllDay).length === 0;
}

export async function getDayOverview(userId: string, date: Date): Promise<DayOverview> {
  const events = await getEventsForDay(userId, date);
  return computeDayOverview(date, events);
}

export async function getWeekOverview(
  userId: string,
  referenceDate: Date = new Date()
): Promise<WeekOverview> {
  const { startOfWeek } = getWeekBounds(referenceDate);
  const days = await Promise.all(
    buildWeekDayDates(startOfWeek).map(async (day) => getDayOverview(userId, day))
  );
  return computeWeekOverview(startOfWeek, days);
}

async function persistEvent(userId: string, event: CalendarEvent): Promise<void> {
  const firestore = await getFirestore();
  if (firestore === null) return;

  try {
    await firestore
      .collection(getUserEventsCollection(userId))
      .doc(event.id)
      .set(cleanForFirestore(eventToStored(event)));

    void onCalendarEventChange(
      userId,
      event.id,
      {
        title: event.title,
        date: event.startTime.toISOString(),
        time: event.startTime.toTimeString().slice(0, 5),
        duration: Math.round((event.endTime.getTime() - event.startTime.getTime()) / 60000),
        attendees: event.attendees,
        notes: event.description,
        importance: 'medium',
      },
      event.syncStatus === 'local' ? 'create' : 'update'
    );
  } catch (error) {
    log.error({ error: String(error), eventId: event.id }, 'Failed to persist event');
  }
}

async function deletePersistedEvent(userId: string, eventId: string): Promise<void> {
  const firestore = await getFirestore();
  if (firestore === null) return;
  try {
    await firestore.collection(getUserEventsCollection(userId)).doc(eventId).delete();
  } catch (error) {
    log.error({ error: String(error), eventId }, 'Failed to delete persisted event');
  }
}

export function clearUserCache(userId: string): void {
  eventCache.delete(userId);
  resetCachedProviders(userId);
  loadedUsers.delete(userId);
}

export async function markEventsForSync(userId: string, eventIds: string[]): Promise<void> {
  await loadUserData(userId);
  const events = eventCache.get(userId);
  if (events === undefined) return;

  const toPersist: CalendarEvent[] = [];
  for (const eventId of eventIds) {
    const event = events.get(eventId);
    if (event?.syncStatus === 'local') {
      event.syncStatus = 'pending';
      toPersist.push(event);
    }
  }
  await Promise.all(toPersist.map(async (ev) => persistEvent(userId, ev)));
}

export async function getEventsNeedingSync(userId: string): Promise<CalendarEvent[]> {
  await loadUserData(userId);
  const events = eventCache.get(userId) ?? new Map<string, CalendarEvent>();
  return Array.from(events.values()).filter(
    (e) => e.syncStatus === 'pending' || e.syncStatus === 'deleted'
  );
}

export async function getCalendarPreferences(userId: string): Promise<CalendarPreference[]> {
  return loadCalendarPreferences(userId, preferencesDeps);
}

export async function getCalendarPreference(
  userId: string,
  calendarId: string
): Promise<CalendarPreference | null> {
  const preferences = await getCalendarPreferences(userId);
  return preferences.find((p) => p.calendarId === calendarId) ?? null;
}

export async function setCalendarPreference(
  userId: string,
  preference: CalendarPreference
): Promise<void> {
  return saveCalendarPreference(userId, preference, preferencesDeps);
}

export async function isCalendarEnabled(userId: string, calendarId: string): Promise<boolean> {
  const pref = await getCalendarPreference(userId, calendarId);
  return pref?.enabled ?? true;
}

export async function getEnabledCalendarIds(userId: string): Promise<string[]> {
  const preferences = await getCalendarPreferences(userId);
  return preferences.filter((p) => p.enabled).map((p) => p.calendarId);
}

export async function setCalendarPreferences(
  userId: string,
  preferences: CalendarPreference[]
): Promise<void> {
  return saveCalendarPreferencesBatch(userId, preferences, preferencesDeps);
}

export function clearPreferencesCache(userId: string): void {
  clearCachedPreferences(userId);
}

export async function getUnifiedCalendarView(userId: string): Promise<UnifiedCalendarView[]> {
  return buildUnifiedCalendarView(userId, preferencesDeps);
}

export default {
  getEvents,
  getEventsForDay,
  getEventsForWeek,
  getEventById,
  createEvent,
  updateEvent,
  deleteEvent,
  importExternalEvent,
  importEventsFromProvider,
  getProviderConnections,
  getProviderConnection,
  hasAnyProviderConnected,
  updateProviderConnection,
  removeProviderConnection,
  findFreeTimeSlots,
  isTimeSlotAvailable,
  getDayOverview,
  getWeekOverview,
  getCalendarPreferences,
  getCalendarPreference,
  setCalendarPreference,
  setCalendarPreferences,
  isCalendarEnabled,
  getEnabledCalendarIds,
  clearPreferencesCache,
  getUnifiedCalendarView,
  clearUserCache,
  markEventsForSync,
  getEventsNeedingSync,
};
