/**
 * Unified Calendar Store
 *
 * Canonical source of truth for calendar events, provider connections,
 * availability calculations, and per-calendar preferences backed by Firestore.
 *
 * @module calendar/unified-calendar-store
 */

import type { Firestore as FirestoreType } from '@google-cloud/firestore';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { getLogger } from '../../utils/safe-logger.js';
import { recordCalendarSignal } from '../data-layer/domain-signals.js';
import { onCalendarEventChange } from '../data-layer/hooks/calendar-hooks.js';
import { calendarLoadFailed } from './calendar-load-state.js';
import { withOutlookEvents } from './providers/outlook-state.js';
import {
  computeDayOverview,
  computeFreeTimeSlots,
  computeWeekOverview,
  getDayRange,
  getWeekRange,
} from './store/calendar-store-availability.js';
import {
  runCreateEvent,
  runDeleteEvent,
  runImportEventsBatch,
  runImportExternalEvent,
  runMarkEventsForSync,
  runUpdateEvent,
  type EventSyncPort,
} from './store/calendar-store-import.js';
import {
  buildUnifiedCalendarView,
  clearCachedPreferences,
  deleteUserProviderConnection,
  findProviderConnection,
  listProviderConnections,
  loadCalendarPreferences,
  saveCalendarPreference,
  saveCalendarPreferencesBatch,
  upsertProviderConnection,
  type PreferencesStoragePort,
  type ProviderStoragePort,
} from './store/calendar-store-preferences.js';
import { eventToStored, storedToEvent, storedToProvider } from './store/calendar-store-records.js';
import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
  DayOverview,
  ProviderConnection,
  StoredCalendarEvent,
  StoredProviderConnection,
  TimeSlot,
  UpdateEventInput,
  WeekOverview,
} from './types.js';

const log = getLogger();

let db: FirestoreType | null = null;
let dbInitPromise: Promise<FirestoreType | null> | null = null;

async function getFirestore(): Promise<FirestoreType | null> {
  if (db) return db;
  if (dbInitPromise) return dbInitPromise;
  dbInitPromise = initializeFirestore();
  return dbInitPromise;
}

async function initializeFirestore(): Promise<FirestoreType | null> {
  try {
    const { sharedFirestore } = await import('../../utils/shared-firestore.js');
    db = sharedFirestore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
      databaseId: process.env.FIRESTORE_DATABASE || '(default)',
    });
    log.info('Unified calendar Firestore initialized');
    return db;
  } catch (error) {
    log.warn({ error }, 'Firestore not available for unified calendar');
    dbInitPromise = null;
    return null;
  }
}

const getUserEventsCollection = (userId: string): string => `users/${userId}/calendar_events`;
const getUserProvidersCollection = (userId: string): string => `users/${userId}/calendar_providers`;
const getUserPreferencesCollection = (userId: string): string =>
  `users/${userId}/calendar_preferences`;

const eventCache = new Map<string, Map<string, CalendarEvent>>();
const providerCache = new Map<string, Map<CalendarProvider, ProviderConnection>>();
const loadedUsers = new Set<string>();

function cacheEmpty(userId: string): void {
  loadedUsers.add(userId);
  eventCache.set(userId, new Map());
  providerCache.set(userId, new Map());
}

async function loadUserData(userId: string): Promise<void> {
  if (loadedUsers.has(userId)) return;

  const firestore = await getFirestore();
  if (!firestore) return cacheEmpty(userId);

  try {
    const eventsSnapshot = await firestore.collection(getUserEventsCollection(userId)).get();
    const events = new Map<string, CalendarEvent>();
    for (const doc of eventsSnapshot.docs) {
      const stored = doc.data() as StoredCalendarEvent;
      events.set(stored.id, storedToEvent(stored));
    }
    eventCache.set(userId, events);

    const providersSnapshot = await firestore.collection(getUserProvidersCollection(userId)).get();
    const providers = new Map<CalendarProvider, ProviderConnection>();
    for (const doc of providersSnapshot.docs) {
      const stored = doc.data() as StoredProviderConnection;
      providers.set(stored.provider, storedToProvider(stored));
    }
    providerCache.set(userId, providers);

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
  const events = eventCache.get(userId) || new Map<string, CalendarEvent>();
  const results: CalendarEvent[] = [];

  for (const event of events.values()) {
    if (event.status === 'cancelled' || event.syncStatus === 'deleted') continue;
    if (event.endTime >= startDate && event.startTime <= endDate) results.push(event);
  }

  return withOutlookEvents(userId, startDate, endDate, results);
}

export async function getEventsForDay(userId: string, date: Date): Promise<CalendarEvent[]> {
  const { start, end } = getDayRange(date);
  return getEvents(userId, start, end);
}

export async function getEventsForWeek(
  userId: string,
  referenceDate: Date = new Date()
): Promise<CalendarEvent[]> {
  const { start, end } = getWeekRange(referenceDate);
  return getEvents(userId, start, end);
}

export async function getEventById(userId: string, eventId: string): Promise<CalendarEvent | null> {
  await loadUserData(userId);
  return eventCache.get(userId)?.get(eventId) || null;
}

const eventSyncPort: EventSyncPort = {
  ensureLoaded: loadUserData,
  getUserEvents: (userId) => {
    let events = eventCache.get(userId);
    if (!events) {
      events = new Map();
      eventCache.set(userId, events);
    }
    return events;
  },
  persist: persistEvent,
  deletePersisted: deletePersistedEvent,
  onCreatedSignal: (userId, event) => {
    recordCalendarSignal(userId, 'meeting_scheduled', {
      title: event.title,
      duration: event.endTime
        ? Math.round((event.endTime.getTime() - event.startTime.getTime()) / 60000)
        : undefined,
    });
  },
};

export async function createEvent(
  userId: string,
  input: CreateEventInput,
  source: CalendarProvider = 'ferni'
): Promise<CalendarEvent> {
  return runCreateEvent(eventSyncPort, userId, input, source);
}

export async function updateEvent(
  userId: string,
  eventId: string,
  updates: UpdateEventInput
): Promise<CalendarEvent | null> {
  return runUpdateEvent(eventSyncPort, userId, eventId, updates);
}

export async function deleteEvent(userId: string, eventId: string): Promise<boolean> {
  return runDeleteEvent(eventSyncPort, userId, eventId);
}

export async function importExternalEvent(
  userId: string,
  provider: CalendarProvider,
  externalId: string,
  externalCalendarId: string,
  eventData: Omit<CreateEventInput, 'syncTo'>,
  etag?: string
): Promise<CalendarEvent> {
  return runImportExternalEvent(eventSyncPort, {
    userId,
    provider,
    externalId,
    externalCalendarId,
    eventData,
    etag,
  });
}

export async function importEventsFromProvider(
  userId: string,
  provider: CalendarProvider,
  events: Array<Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>>
): Promise<number> {
  return runImportEventsBatch(eventSyncPort, userId, provider, events);
}

const providerStoragePort: ProviderStoragePort = {
  ensureLoaded: loadUserData,
  getUserProviders: (userId) => {
    let providers = providerCache.get(userId);
    if (!providers) {
      providers = new Map();
      providerCache.set(userId, providers);
    }
    return providers;
  },
  persistProvider: async (userId, connection) => {
    const firestore = await getFirestore();
    if (!firestore) return;
    try {
      const stored: StoredProviderConnection = {
        ...connection,
        lastSyncedAt: connection.lastSyncedAt?.toISOString(),
      };
      await firestore
        .collection(getUserProvidersCollection(userId))
        .doc(connection.provider)
        .set(cleanForFirestore(stored));
    } catch (error) {
      log.error(
        { error: String(error), provider: connection.provider },
        'Failed to persist provider connection'
      );
    }
  },
  deleteProvider: async (userId, provider) => {
    const firestore = await getFirestore();
    if (!firestore) return;
    try {
      await firestore.collection(getUserProvidersCollection(userId)).doc(provider).delete();
    } catch (error) {
      log.error({ error: String(error), provider }, 'Failed to delete provider connection');
    }
  },
};

export const getProviderConnections = (userId: string): Promise<ProviderConnection[]> =>
  listProviderConnections(providerStoragePort, userId);

export const getProviderConnection = (
  userId: string,
  provider: CalendarProvider
): Promise<ProviderConnection | null> =>
  findProviderConnection(providerStoragePort, userId, provider);

export async function hasAnyProviderConnected(userId: string): Promise<boolean> {
  return (await getProviderConnections(userId)).some((c) => c.connected);
}

export const updateProviderConnection = (
  userId: string,
  connection: ProviderConnection
): Promise<void> => upsertProviderConnection(providerStoragePort, userId, connection);

export const removeProviderConnection = (
  userId: string,
  provider: CalendarProvider
): Promise<void> => deleteUserProviderConnection(providerStoragePort, userId, provider);

export async function findFreeTimeSlots(
  userId: string,
  date: Date,
  options: { minDurationMinutes?: number; workDayOnly?: boolean } = {}
): Promise<TimeSlot[]> {
  return computeFreeTimeSlots(await getEventsForDay(userId, date), date, options);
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
  return computeDayOverview(date, await getEventsForDay(userId, date));
}

export async function getWeekOverview(
  userId: string,
  referenceDate: Date = new Date()
): Promise<WeekOverview> {
  return computeWeekOverview(referenceDate, (day) => getDayOverview(userId, day));
}

async function persistEvent(userId: string, event: CalendarEvent): Promise<void> {
  const firestore = await getFirestore();
  if (!firestore) return;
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
        duration: event.endTime
          ? Math.round((event.endTime.getTime() - event.startTime.getTime()) / 60000)
          : undefined,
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
  if (!firestore) return;
  try {
    await firestore.collection(getUserEventsCollection(userId)).doc(eventId).delete();
  } catch (error) {
    log.error({ error: String(error), eventId }, 'Failed to delete persisted event');
  }
}

export function clearUserCache(userId: string): void {
  eventCache.delete(userId);
  providerCache.delete(userId);
  loadedUsers.delete(userId);
}

export async function markEventsForSync(userId: string, eventIds: string[]): Promise<void> {
  return runMarkEventsForSync(eventSyncPort, userId, eventIds);
}

export async function getEventsNeedingSync(userId: string): Promise<CalendarEvent[]> {
  await loadUserData(userId);
  return Array.from((eventCache.get(userId) || new Map()).values()).filter(
    (e) => e.syncStatus === 'pending' || e.syncStatus === 'deleted'
  );
}

export interface CalendarPreference {
  calendarId: string;
  provider: CalendarProvider;
  enabled: boolean;
  nickname?: string;
  colorOverride?: string;
  includeInBusy: boolean;
  includeInBriefings: boolean;
  updatedAt: string;
}

export interface UnifiedCalendarView {
  id: string;
  displayName: string;
  originalName: string;
  provider: CalendarProvider;
  enabled: boolean;
  primary: boolean;
  color?: string;
  originalColor?: string;
  owner?: string;
  canEdit: boolean;
  includeInBusy: boolean;
  includeInBriefings: boolean;
  nickname?: string;
  colorOverride?: string;
}

const preferencesStorage: PreferencesStoragePort = {
  async loadAll(userId) {
    const firestore = await getFirestore();
    if (!firestore) return null;
    const snapshot = await firestore.collection(getUserPreferencesCollection(userId)).get();
    return snapshot.docs.map((doc) => doc.data() as CalendarPreference);
  },
  async saveOne(userId, pref) {
    const firestore = await getFirestore();
    if (!firestore) return false;
    const docId = cleanForFirestore(`${pref.provider}_${pref.calendarId}`);
    await firestore
      .collection(getUserPreferencesCollection(userId))
      .doc(docId)
      .set(cleanForFirestore(pref));
    return true;
  },
  async saveBatch(userId, prefs) {
    const firestore = await getFirestore();
    if (!firestore) return false;
    const batch = firestore.batch();
    const collectionPath = getUserPreferencesCollection(userId);
    for (const pref of prefs) {
      const docId = cleanForFirestore(`${pref.provider}_${pref.calendarId}`);
      batch.set(firestore.collection(collectionPath).doc(docId), cleanForFirestore(pref));
    }
    await batch.commit();
    return true;
  },
};

export const getCalendarPreferences = (userId: string): Promise<CalendarPreference[]> =>
  loadCalendarPreferences(userId, preferencesStorage);
export const getCalendarPreference = async (
  userId: string,
  calendarId: string
): Promise<CalendarPreference | null> =>
  (await getCalendarPreferences(userId)).find((p) => p.calendarId === calendarId) || null;
export const setCalendarPreference = (userId: string, pref: CalendarPreference): Promise<void> =>
  saveCalendarPreference(userId, pref, preferencesStorage);
export const isCalendarEnabled = async (userId: string, calendarId: string): Promise<boolean> =>
  (await getCalendarPreference(userId, calendarId))?.enabled ?? true;
export const getEnabledCalendarIds = async (userId: string): Promise<string[]> =>
  (await getCalendarPreferences(userId)).filter((p) => p.enabled).map((p) => p.calendarId);
export const setCalendarPreferences = (
  userId: string,
  prefs: CalendarPreference[]
): Promise<void> => saveCalendarPreferencesBatch(userId, prefs, preferencesStorage);
export const clearPreferencesCache = (userId: string): void => clearCachedPreferences(userId);
export const getUnifiedCalendarView = (userId: string): Promise<UnifiedCalendarView[]> =>
  buildUnifiedCalendarView(userId, preferencesStorage);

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
