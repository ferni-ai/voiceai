/**
 * Calendar Store Preferences Cache & Unified View Operations
 *
 * Manages per-calendar user preferences cache and coordinates persistence
 * through an injected backend adapter so Firestore stays encapsulated in
 * unified-calendar-store.ts.
 *
 * @module services/calendar/store/calendar-store-preferences
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { CalendarProvider, ProviderConnection } from '../types.js';
import type { CalendarPreference, UnifiedCalendarView } from '../unified-calendar-store.js';
import { mergeCalendarsWithPreferences } from './calendar-store-records.js';

const log = getLogger();

export interface ProviderStoragePort {
  ensureLoaded: (userId: string) => Promise<void>;
  getUserProviders: (userId: string) => Map<CalendarProvider, ProviderConnection>;
  persistProvider: (userId: string, connection: ProviderConnection) => Promise<void>;
  deleteProvider: (userId: string, provider: CalendarProvider) => Promise<void>;
}

export async function listProviderConnections(
  port: ProviderStoragePort,
  userId: string
): Promise<ProviderConnection[]> {
  await port.ensureLoaded(userId);
  return Array.from(port.getUserProviders(userId).values());
}

export async function findProviderConnection(
  port: ProviderStoragePort,
  userId: string,
  provider: CalendarProvider
): Promise<ProviderConnection | null> {
  await port.ensureLoaded(userId);
  return port.getUserProviders(userId).get(provider) || null;
}

export async function upsertProviderConnection(
  port: ProviderStoragePort,
  userId: string,
  connection: ProviderConnection
): Promise<void> {
  await port.ensureLoaded(userId);
  port.getUserProviders(userId).set(connection.provider, connection);
  await port.persistProvider(userId, connection);
  log.info(
    { userId, provider: connection.provider, connected: connection.connected },
    'Updated provider connection'
  );
}

export async function deleteUserProviderConnection(
  port: ProviderStoragePort,
  userId: string,
  provider: CalendarProvider
): Promise<void> {
  await port.ensureLoaded(userId);
  port.getUserProviders(userId).delete(provider);
  await port.deleteProvider(userId, provider);
  log.info({ userId, provider }, 'Removed provider connection');
}

export interface PreferencesStoragePort {
  loadAll: (userId: string) => Promise<CalendarPreference[] | null>;
  saveOne: (userId: string, pref: CalendarPreference) => Promise<boolean>;
  saveBatch: (userId: string, prefs: CalendarPreference[]) => Promise<boolean>;
}

const preferencesCache = new Map<string, Map<string, CalendarPreference>>();

export async function loadCalendarPreferences(
  userId: string,
  storage: PreferencesStoragePort
): Promise<CalendarPreference[]> {
  const cached = preferencesCache.get(userId);
  if (cached) return Array.from(cached.values());

  try {
    const loaded = await storage.loadAll(userId);
    if (!loaded) return [];
    const preferences = new Map<string, CalendarPreference>();
    for (const pref of loaded) {
      preferences.set(pref.calendarId, pref);
    }
    preferencesCache.set(userId, preferences);
    return Array.from(preferences.values());
  } catch (error) {
    log.error({ userId, error: String(error) }, 'Failed to load calendar preferences');
    return [];
  }
}

export async function saveCalendarPreference(
  userId: string,
  preference: CalendarPreference,
  storage: PreferencesStoragePort
): Promise<void> {
  const prefWithTimestamp: CalendarPreference = {
    ...preference,
    updatedAt: new Date().toISOString(),
  };

  try {
    const persisted = await storage.saveOne(userId, prefWithTimestamp);
    if (!persisted) {
      log.warn({ userId }, 'Firestore not available, preferences not persisted');
      return;
    }

    const userCache = preferencesCache.get(userId) ?? new Map<string, CalendarPreference>();
    userCache.set(preference.calendarId, prefWithTimestamp);
    preferencesCache.set(userId, userCache);
    log.info({ userId, calendarId: preference.calendarId }, 'Calendar preference saved');
  } catch (error) {
    log.error({ userId, error: String(error) }, 'Failed to save calendar preference');
    throw error;
  }
}

export async function saveCalendarPreferencesBatch(
  userId: string,
  preferences: CalendarPreference[],
  storage: PreferencesStoragePort
): Promise<void> {
  const nowIso = new Date().toISOString();
  const stamped = preferences.map((pref) => ({ ...pref, updatedAt: nowIso }));

  try {
    const persisted = await storage.saveBatch(userId, stamped);
    if (!persisted) return;

    const userCache = preferencesCache.get(userId) ?? new Map<string, CalendarPreference>();
    for (const pref of stamped) {
      userCache.set(pref.calendarId, pref);
    }
    preferencesCache.set(userId, userCache);
    log.info({ userId, count: preferences.length }, 'Calendar preferences saved in batch');
  } catch (error) {
    log.error({ userId, error: String(error) }, 'Failed to batch save calendar preferences');
    throw error;
  }
}

export function clearCachedPreferences(userId: string): void {
  preferencesCache.delete(userId);
}

export async function buildUnifiedCalendarView(
  userId: string,
  storage: PreferencesStoragePort
): Promise<UnifiedCalendarView[]> {
  const { getSelectedCalendars } = await import('../calendar-selection.js');
  const [googleCalendars, appleCalendars, outlookCalendars, preferences] = await Promise.all([
    getSelectedCalendars(userId, 'google'),
    getSelectedCalendars(userId, 'apple'),
    getSelectedCalendars(userId, 'outlook'),
    loadCalendarPreferences(userId, storage),
  ]);
  return mergeCalendarsWithPreferences(
    googleCalendars,
    appleCalendars,
    outlookCalendars,
    preferences
  );
}
