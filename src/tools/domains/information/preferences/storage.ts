/**
 * User Preferences Storage
 *
 * Firestore persistence for user information preferences.
 * Enables "Better Than Human" personalization across sessions.
 */

import { isRequireFixMemoryEnabled } from '../../../../config/require-fix-memory-flag.js';
import { getAdminFirestore } from '../../../../utils/firebase-admin-app.js';
import { cleanForFirestore } from '../../../../utils/document-sanitize.js';
import { getLogger } from '../../../../utils/safe-logger.js';
import type {
  UserInfoPreferences,
  PreferenceUpdate,
  PreferenceOperationResult,
  TeamPreference,
  LocationPreference,
} from './types.js';
import { DEFAULT_PREFERENCES } from './types.js';

const log = getLogger();

// ============================================================================
// IN-MEMORY CACHE (also serves as fallback storage)
// ============================================================================

/**
 * Cache for preferences (also used as primary storage when Firestore unavailable)
 * Key: userId, Value: { preferences, timestamp }
 */
const preferencesCache = new Map<string, { preferences: UserInfoPreferences; timestamp: number }>();

// Short, so a worker holding a stale copy stops serving it (and stops writing it back) quickly.
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

// ============================================================================
// FIRESTORE HELPERS
// ============================================================================

// Firestore instance (lazy loaded)
let db: FirebaseFirestore.Firestore | null = null;
let firestoreInitAttempted = false;

/**
 * Get Firestore instance (lazy initialization)
 */
function getFirestoreDb(): FirebaseFirestore.Firestore | null {
  // In memory only until REQUIRE_FIX_MEMORY is on
  if (!isRequireFixMemoryEnabled()) return null;
  if (firestoreInitAttempted) return db;

  firestoreInitAttempted = true;
  try {
    db = getAdminFirestore();
    log.info('📋 Firestore initialized for preferences');
  } catch (error) {
    log.warn({ error: String(error) }, '📋 Firestore not available, using memory only');
    db = null;
  }
  return db;
}

/**
 * Firestore collection path for preferences
 */
function getPreferencesPath(userId: string): string {
  return `bogle_users/${userId}/info_preferences`;
}

// ============================================================================
// CRUD OPERATIONS
// ============================================================================

/** A Firestore document as preferences: stored fields over the defaults. */
function preferencesFromDocument(data: UserInfoPreferences): UserInfoPreferences {
  return {
    ...DEFAULT_PREFERENCES,
    ...data,
    updatedAt: data.updatedAt instanceof Date ? data.updatedAt : new Date(),
  };
}

/**
 * Get user preferences (from cache, then Firestore, then defaults)
 */
export async function getUserPreferences(userId: string): Promise<UserInfoPreferences> {
  // Check cache first
  const cached = preferencesCache.get(userId);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    log.debug({ userId }, '📋 Returning cached preferences');
    return cached.preferences;
  }

  // Try Firestore
  const firestore = getFirestoreDb();
  if (firestore) {
    try {
      const doc = await firestore.collection(getPreferencesPath(userId)).doc('current').get();
      if (doc.exists) {
        const preferences = preferencesFromDocument(doc.data() as UserInfoPreferences);

        // Update cache
        preferencesCache.set(userId, { preferences, timestamp: Date.now() });
        log.debug({ userId }, '📋 Loaded preferences from Firestore');
        return preferences;
      }
    } catch (error) {
      log.warn({ userId, error: String(error) }, '📋 Error loading preferences');
    }
  }

  // Return defaults (or cached if available but stale)
  if (cached) {
    return cached.preferences;
  }

  log.debug({ userId }, '📋 Using default preferences');
  return { ...DEFAULT_PREFERENCES };
}

/**
 * Save user preferences
 */
export async function saveUserPreferences(
  userId: string,
  preferences: UserInfoPreferences
): Promise<boolean> {
  // Update cache immediately
  const updated = {
    ...preferences,
    updatedAt: new Date(),
  };
  preferencesCache.set(userId, { preferences: updated, timestamp: Date.now() });

  // Persist to Firestore
  const firestore = getFirestoreDb();
  if (firestore) {
    try {
      // Firestore rejects undefined fields, and the defaults have some (homeLocation)
      await firestore
        .collection(getPreferencesPath(userId))
        .doc('current')
        .set(cleanForFirestore(updated));
      log.info({ userId }, '📋 Preferences saved to Firestore');
      return true;
    } catch (error) {
      log.error({ userId, error: String(error) }, '📋 Error saving preferences');
      return false;
    }
  }

  return true; // Memory-only mode
}

/**
 * The base for a write, read from Firestore rather than the cache. Null when
 * Firestore is on and the read failed: a write built on defaults would replace
 * the whole stored document and wipe every other field.
 */
async function preferencesForWrite(userId: string): Promise<UserInfoPreferences | null> {
  const firestore = getFirestoreDb();
  if (!firestore) return getUserPreferences(userId); // memory-only mode: the cache is the store
  try {
    const doc = await firestore.collection(getPreferencesPath(userId)).doc('current').get();
    return doc.exists
      ? preferencesFromDocument(doc.data() as UserInfoPreferences)
      : { ...DEFAULT_PREFERENCES };
  } catch (error) {
    log.error({ userId, error: String(error) }, '📋 Could not read preferences before a write');
    return null;
  }
}

/**
 * What an edit decides from the stored preferences: a change to write, or an
 * answer that needs no write ("already on your list").
 */
export type PreferenceEdit = { update: PreferenceUpdate } | { done: PreferenceOperationResult };

/**
 * Edit preferences from the stored document. The edit sees the fresh read, so
 * the field it changes is built from what is stored, not from this worker's
 * cache. If the read fails (Firestore on), nothing is written.
 */
export async function editUserPreferences(
  userId: string,
  edit: (current: UserInfoPreferences) => PreferenceEdit
): Promise<PreferenceOperationResult> {
  try {
    const current = await preferencesForWrite(userId);
    if (!current) {
      return {
        success: false,
        message: "I couldn't read your preferences just now, so that change wasn't made.",
      };
    }
    const decided = edit(current);
    if ('done' in decided) return decided.done;

    const updated: UserInfoPreferences = {
      ...current,
      ...decided.update,
      updatedAt: new Date(),
      version: current.version,
    };

    const success = await saveUserPreferences(userId, updated);
    return {
      success,
      message: success ? 'Preferences updated!' : 'Could not save preferences.',
      preferences: updated,
    };
  } catch (error) {
    log.error({ userId, error: String(error) }, '📋 Error updating preferences');
    return {
      success: false,
      message: 'Something went wrong updating your preferences.',
    };
  }
}

/**
 * Update specific preference fields
 */
export async function updateUserPreferences(
  userId: string,
  update: PreferenceUpdate
): Promise<PreferenceOperationResult> {
  return editUserPreferences(userId, () => ({ update }));
}

// ============================================================================
// CONVENIENCE METHODS
// ============================================================================

/**
 * Add a favorite team
 */
export async function addFavoriteTeam(
  userId: string,
  team: TeamPreference
): Promise<PreferenceOperationResult> {
  return editUserPreferences(userId, (prefs) => {
    const exists = prefs.favoriteTeams.some(
      (t) => t.name.toLowerCase() === team.name.toLowerCase()
    );
    if (exists) {
      return { done: { success: true, message: `${team.name} is already in your favorites!` } };
    }
    return { update: { favoriteTeams: [...prefs.favoriteTeams, team] } };
  });
}

/**
 * Remove a favorite team
 */
export async function removeFavoriteTeam(
  userId: string,
  teamName: string
): Promise<PreferenceOperationResult> {
  return editUserPreferences(userId, (prefs) => {
    const updated = prefs.favoriteTeams.filter(
      (t) => t.name.toLowerCase() !== teamName.toLowerCase()
    );
    if (updated.length === prefs.favoriteTeams.length) {
      return { done: { success: true, message: `${teamName} wasn't in your favorites.` } };
    }
    return { update: { favoriteTeams: updated } };
  });
}

/**
 * Get user's favorite teams
 */
export async function getFavoriteTeams(userId: string): Promise<TeamPreference[]> {
  const prefs = await getUserPreferences(userId);
  return prefs.favoriteTeams;
}

/**
 * Add a stock to watchlist
 */
export async function addToWatchlist(
  userId: string,
  symbol: string
): Promise<PreferenceOperationResult> {
  const normalized = symbol.toUpperCase();
  return editUserPreferences(userId, (prefs) => {
    if (prefs.stockWatchlist.includes(normalized)) {
      return { done: { success: true, message: `${normalized} is already on your watchlist!` } };
    }
    return { update: { stockWatchlist: [...prefs.stockWatchlist, normalized] } };
  });
}

/**
 * Remove a stock from watchlist
 */
export async function removeFromWatchlist(
  userId: string,
  symbol: string
): Promise<PreferenceOperationResult> {
  const normalized = symbol.toUpperCase();
  return editUserPreferences(userId, (prefs) => {
    const updated = prefs.stockWatchlist.filter((s) => s !== normalized);
    if (updated.length === prefs.stockWatchlist.length) {
      return { done: { success: true, message: `${normalized} wasn't on your watchlist.` } };
    }
    return { update: { stockWatchlist: updated } };
  });
}

/**
 * Get user's stock watchlist
 */
export async function getWatchlist(userId: string): Promise<string[]> {
  const prefs = await getUserPreferences(userId);
  return prefs.stockWatchlist;
}

/**
 * Save a location
 */
export async function saveLocation(
  userId: string,
  location: LocationPreference
): Promise<PreferenceOperationResult> {
  const name = location.name.toLowerCase();
  return editUserPreferences(userId, (prefs) => {
    // Special handling for home/work
    if (name === 'home') return { update: { homeLocation: location } };
    if (name === 'work') return { update: { workLocation: location } };

    // Update the existing entry, or add one
    const existingIndex = prefs.savedLocations.findIndex((l) => l.name.toLowerCase() === name);
    const updatedLocations =
      existingIndex >= 0
        ? prefs.savedLocations.map((l, i) => (i === existingIndex ? location : l))
        : [...prefs.savedLocations, location];
    return { update: { savedLocations: updatedLocations } };
  });
}

/**
 * Get a saved location by name
 */
export async function getSavedLocation(
  userId: string,
  name: string
): Promise<LocationPreference | null> {
  const prefs = await getUserPreferences(userId);
  const normalized = name.toLowerCase();

  if (normalized === 'home') return prefs.homeLocation || null;
  if (normalized === 'work') return prefs.workLocation || null;

  return prefs.savedLocations.find((l) => l.name.toLowerCase() === normalized) || null;
}

/**
 * Add a news interest
 */
export async function addNewsInterest(
  userId: string,
  topic: string
): Promise<PreferenceOperationResult> {
  const normalized = topic.toLowerCase();
  return editUserPreferences(userId, (prefs) => {
    if (prefs.newsInterests.some((t) => t.toLowerCase() === normalized)) {
      return { done: { success: true, message: `${topic} is already in your interests!` } };
    }
    return { update: { newsInterests: [...prefs.newsInterests, topic] } };
  });
}

/**
 * Add a topic to avoid
 */
export async function addAvoidTopic(
  userId: string,
  topic: string
): Promise<PreferenceOperationResult> {
  const normalized = topic.toLowerCase();
  return editUserPreferences(userId, (prefs) => {
    if (prefs.avoidTopics.some((t) => t.toLowerCase() === normalized)) {
      return { done: { success: true, message: `${topic} is already on your avoid list.` } };
    }
    return { update: { avoidTopics: [...prefs.avoidTopics, topic] } };
  });
}

/**
 * Set or add allergy information
 * @param mode - 'replace' (default) replaces all, 'add' appends new allergies
 */
export async function setAllergies(
  userId: string,
  allergies: string[],
  mode: 'replace' | 'add' = 'replace'
): Promise<PreferenceOperationResult> {
  if (mode !== 'add') return updateUserPreferences(userId, { allergies });

  const normalized = allergies.map((a) => a.toLowerCase().trim());
  return editUserPreferences(userId, (prefs) => {
    const existingNormalized = prefs.allergies.map((a) => a.toLowerCase());
    // Only add new allergies (deduped)
    const newAllergies = normalized.filter((a) => !existingNormalized.includes(a));
    if (newAllergies.length === 0) {
      return { done: { success: true, message: 'Already knew about these allergies.' } };
    }
    return { update: { allergies: [...prefs.allergies, ...newAllergies] } };
  });
}

/**
 * Clear preferences cache for a user
 */
export function clearPreferencesCache(userId?: string): void {
  if (userId) {
    preferencesCache.delete(userId);
  } else {
    preferencesCache.clear();
  }
}
