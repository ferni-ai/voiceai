/**
 * Calendar Preferences Persistence & Unified View Controller.
 *
 * Receives Firestore + docId sanitizer callbacks from the parent store so this
 * module stays vendor-SDK free and strictly under 300 lines.
 *
 * @module calendar/unified-store/preferences-store
 */

import type { CalendarProvider } from '../types.js';
import {
  mergeUnifiedCalendarViews,
  type CalendarPreference,
  type UnifiedCalendarView,
} from './preferences-view.js';

export type { CalendarPreference, UnifiedCalendarView };

interface FirestoreBatchLike {
  set: (docRef: unknown, data: unknown) => unknown;
  commit: () => Promise<unknown>;
}

interface FirestoreDocSnapshotLike {
  data: () => unknown;
}

interface FirestoreCollectionLike {
  get: () => Promise<{ forEach: (cb: (doc: FirestoreDocSnapshotLike) => void) => void }>;
  doc: (id: string) => { set: (data: unknown) => Promise<unknown> };
}

export interface PreferencesFirestoreLike {
  collection: (path: string) => FirestoreCollectionLike;
  batch: () => FirestoreBatchLike;
}

export interface PreferencesStoreDeps {
  readonly getFirestore: () => Promise<PreferencesFirestoreLike | null>;
  readonly sanitizeDocId: (raw: string) => string;
  readonly logInfo: (meta: Record<string, unknown>, msg: string) => void;
  readonly logWarn: (meta: Record<string, unknown>, msg: string) => void;
  readonly logError: (meta: Record<string, unknown>, msg: string) => void;
}

const PREFERENCES_COLLECTION = 'calendar_preferences';
const preferencesCache = new Map<string, Map<string, CalendarPreference>>();

function getUserPreferencesCollection(userId: string): string {
  return `users/${userId}/${PREFERENCES_COLLECTION}`;
}

export async function loadCalendarPreferences(
  userId: string,
  deps: PreferencesStoreDeps
): Promise<CalendarPreference[]> {
  const cached = preferencesCache.get(userId);
  if (cached !== undefined) return Array.from(cached.values());

  const firestore = await deps.getFirestore();
  if (firestore === null) return [];

  try {
    const snapshot = await firestore.collection(getUserPreferencesCollection(userId)).get();
    const preferences = new Map<string, CalendarPreference>();
    snapshot.forEach((doc) => {
      const data = doc.data() as CalendarPreference;
      preferences.set(data.calendarId, data);
    });
    preferencesCache.set(userId, preferences);
    return Array.from(preferences.values());
  } catch (error) {
    deps.logError({ userId, error: String(error) }, 'Failed to load calendar preferences');
    return [];
  }
}

export async function saveCalendarPreference(
  userId: string,
  preference: CalendarPreference,
  deps: PreferencesStoreDeps
): Promise<void> {
  const firestore = await deps.getFirestore();
  if (firestore === null) {
    deps.logWarn({ userId }, 'Firestore not available, preferences not persisted');
    return;
  }

  try {
    const docId = deps.sanitizeDocId(`${preference.provider}_${preference.calendarId}`);
    const prefWithTimestamp: CalendarPreference = {
      ...preference,
      updatedAt: new Date().toISOString(),
    };
    await firestore
      .collection(getUserPreferencesCollection(userId))
      .doc(docId)
      .set(prefWithTimestamp);

    const userCache = preferencesCache.get(userId) ?? new Map<string, CalendarPreference>();
    userCache.set(preference.calendarId, prefWithTimestamp);
    preferencesCache.set(userId, userCache);
    deps.logInfo({ userId, calendarId: preference.calendarId }, 'Calendar preference saved');
  } catch (error) {
    deps.logError({ userId, error: String(error) }, 'Failed to save calendar preference');
    throw error;
  }
}

export async function saveCalendarPreferencesBatch(
  userId: string,
  preferences: readonly CalendarPreference[],
  deps: PreferencesStoreDeps
): Promise<void> {
  const firestore = await deps.getFirestore();
  if (firestore === null) return;

  try {
    const batch = firestore.batch();
    const collection = firestore.collection(getUserPreferencesCollection(userId));
    const timestamp = new Date().toISOString();

    for (const pref of preferences) {
      const docId = deps.sanitizeDocId(`${pref.provider}_${pref.calendarId}`);
      batch.set(collection.doc(docId), { ...pref, updatedAt: timestamp });
    }
    await batch.commit();

    const userCache = preferencesCache.get(userId) ?? new Map<string, CalendarPreference>();
    for (const pref of preferences) {
      userCache.set(pref.calendarId, { ...pref, updatedAt: timestamp });
    }
    preferencesCache.set(userId, userCache);
    deps.logInfo({ userId, count: preferences.length }, 'Calendar preferences saved in batch');
  } catch (error) {
    deps.logError({ userId, error: String(error) }, 'Failed to batch save calendar preferences');
    throw error;
  }
}

export function clearCachedPreferences(userId: string): void {
  preferencesCache.delete(userId);
}

export async function buildUnifiedCalendarView(
  userId: string,
  deps: PreferencesStoreDeps
): Promise<UnifiedCalendarView[]> {
  const { getSelectedCalendars } = await import('../calendar-selection.js');
  const [googleCalendars, appleCalendars, outlookCalendars, preferences] = await Promise.all([
    getSelectedCalendars(userId, 'google' satisfies CalendarProvider),
    getSelectedCalendars(userId, 'apple' satisfies CalendarProvider),
    getSelectedCalendars(userId, 'outlook' satisfies CalendarProvider),
    loadCalendarPreferences(userId, deps),
  ]);
  return mergeUnifiedCalendarViews(googleCalendars, appleCalendars, outlookCalendars, preferences);
}
