/**
 * Engagement Firestore Store
 *
 * Persists daily rituals, streaks, emotional weather, and engagement data to Firestore.
 * Provides the foundation for all engagement features requiring persistence.
 *
 * Collections:
 * - engagement_profiles/{userId} - Main engagement profile
 * - engagement_profiles/{userId}/ritual_streaks/{ritualId} - Individual ritual streaks
 * - engagement_profiles/{userId}/weather_history/{date} - Daily emotional weather
 * - engagement_profiles/{userId}/predictions/{predictionId} - Weekly predictions
 * - engagement_profiles/{userId}/team_huddles/{huddleId} - Team huddle history
 */

import { cleanForFirestore } from '../../utils/document-sanitize.js';
import { getLogger } from '../../utils/safe-logger.js';
import { writeUnlessErased, type GuardedWriteDb } from './engagement-write-unless-erased.js';
import type { EmotionalWeather, RitualStreak, UserRitualProfile } from '../daily-rituals.js';
import {
  averageRealAccuracy,
  scorePrediction,
  type PredictionScore,
} from './prediction-scoring.js';

// ============================================================================
// TYPES
// ============================================================================

export interface EngagementProfile {
  userId: string;
  activeRituals: string[];
  totalRitualDays: number;
  longestOverallStreak: number;
  lastEngagementAt: string; // ISO date
  preferences: {
    preferredTime: 'morning' | 'afternoon' | 'evening';
    reminderEnabled: boolean;
    favoritePersona?: string;
  };
  stats: {
    totalSkyChecks: number;
    totalPredictions: number;
    predictionAccuracy: number;
    teamHuddlesAttended: number;
    memoryCallbacksTriggered: number;
  };
  /** 🎮 Game memory - music games, insights, milestones */
  gameMemory?: import('../../types/user-profile.js').GameMemory;
  /** 🎵 Music preferences across sessions */
  musicMemory?: import('../../types/user-profile.js').MusicMemory;
  createdAt: string;
  updatedAt: string;
}

export interface StoredRitualStreak {
  ritualId: string;
  personaId: string;
  currentStreak: number;
  longestStreak: number;
  lastCompletedAt: string;
  totalCompletions: number;
  streakHistory: Array<{
    startDate: string;
    endDate: string;
    length: number;
  }>;
}

export interface StoredWeatherEntry {
  date: string;
  weather: EmotionalWeather;
  ritualId: string;
  insights?: string[];
}

export interface StoredPrediction {
  id: string;
  weekOf: string;
  predictions: Record<string, number>;
  actuals?: Record<string, number>;
  accuracy?: number;
  createdAt: string;
  completedAt?: string;
}

export interface StoredTeamHuddle {
  id: string;
  participatingPersonas: string[];
  topic: string;
  userHighlights: string[];
  celebratedMilestones: string[];
  occurredAt: string;
}

// ============================================================================
// FIRESTORE INTERFACES
// ============================================================================

interface WriteBatch {
  delete: (ref: DocumentReference) => WriteBatch;
  commit: () => Promise<unknown>;
}

interface Firestore extends GuardedWriteDb<DocumentReference> {
  collection: (path: string) => CollectionReference;
  batch: () => WriteBatch;
}

interface CollectionReference {
  /** No id: a new document with an id Firestore picks */
  doc: (id?: string) => DocumentReference;
  orderBy: (field: string, direction?: 'asc' | 'desc') => Query;
  limit: (n: number) => Query;
  where: (field: string, op: string, value: unknown) => Query;
  get: () => Promise<QuerySnapshot>;
}

interface DocumentReference {
  id: string;
  set: (data: unknown, options?: { merge?: boolean }) => Promise<unknown>;
  get: () => Promise<DocumentSnapshot>;
  delete: () => Promise<unknown>;
  update: (data: unknown) => Promise<unknown>;
  collection: (name: string) => CollectionReference;
}

interface DocumentSnapshot {
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
  id: string;
  ref: DocumentReference;
}

interface QuerySnapshot {
  empty: boolean;
  docs: DocumentSnapshot[];
  size: number;
}

interface Query {
  orderBy: (field: string, direction?: 'asc' | 'desc') => Query;
  limit: (n: number) => Query;
  where: (field: string, op: string, value: unknown) => Query;
  get: () => Promise<QuerySnapshot>;
}

// ============================================================================
// ENGAGEMENT STORE
// ============================================================================

/** Tags the stand-in profile a failed read returns. Spread copies keep it; Firestore drops it. */
const READ_FAILED = Symbol('engagementProfileReadFailed');

export class EngagementStore {
  private db: Firestore | null = null;
  private readonly COLLECTION = 'engagement_profiles';
  private memoryCache = new Map<string, EngagementProfile>();

  /** Initialize Firestore connection */
  async initialize(): Promise<void> {
    if (this.db) return;

    try {
      const { Firestore } = await import('@google-cloud/firestore');
      this.db = new Firestore({
        projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
        databaseId: process.env.FIRESTORE_DATABASE || '(default)',
      }) as unknown as Firestore;
      getLogger().info('Engagement store initialized with Firestore');
    } catch (error) {
      getLogger().warn({ error }, 'Firestore not available, using memory cache');
    }
  }

  /** Get or create engagement profile */
  async getProfile(userId: string): Promise<EngagementProfile> {
    const cached = this.memoryCache.get(userId);
    if (cached) return cached;

    if (this.db) {
      try {
        const doc = await this.db.collection(this.COLLECTION).doc(userId).get();
        const data = doc.exists ? doc.data() : undefined;
        if (data) {
          const profile = data as unknown as EngagementProfile;
          this.memoryCache.set(userId, profile);
          return profile;
        }
      } catch (error) {
        // A failed read is not a new user: the stand-in is never cached, and saveProfile drops it.
        getLogger().warn({ error, userId }, 'Failed to fetch engagement profile; using a default');
        return Object.assign(this.createDefaultProfile(userId), { [READ_FAILED]: true as const });
      }
    }

    // No document yet (or no Firestore): a new user's default profile
    const profile = this.createDefaultProfile(userId);
    await this.saveProfile(profile);
    return profile;
  }

  /** Save engagement profile */
  async saveProfile(profile: EngagementProfile): Promise<void> {
    if ((profile as { [READ_FAILED]?: true })[READ_FAILED]) {
      // Saving it would overwrite the real stored profile with defaults.
      getLogger().warn({ userId: profile.userId }, 'Engagement profile read failed; not saving');
      return;
    }
    profile.updatedAt = new Date().toISOString();
    this.memoryCache.set(profile.userId, profile);

    if (this.db) {
      try {
        const ref = this.db.collection(this.COLLECTION).doc(profile.userId);
        if (!(await this.write(profile.userId, ref, profile, 'profile')))
          this.memoryCache.delete(profile.userId);
      } catch (error) {
        getLogger().warn({ error, userId: profile.userId }, 'Failed to save engagement profile');
      }
    }
  }

  /** engagement_profiles/{userId}/{subcollection}/{id}; no id: a new document */
  private under(db: Firestore, userId: string, subcollection: string, id?: string) {
    const collection = db.collection(this.COLLECTION).doc(userId).collection(subcollection);
    return id === undefined ? collection.doc() : collection.doc(id); // doc(undefined) throws
  }

  /** Writes one engagement document; false when the account is erased (writeUnlessErased) */
  private async write(
    userId: string,
    target: DocumentReference,
    data: object,
    kind: string,
    merge = true
  ) {
    if (!this.db) return false;
    const profiles = this.COLLECTION;
    const doc = cleanForFirestore(data);
    return writeUnlessErased(this.db, { profiles, userId, target, data: doc, merge, kind });
  }

  /**
   * Get ritual streak
   */
  async getRitualStreak(userId: string, ritualId: string): Promise<StoredRitualStreak | null> {
    if (this.db) {
      try {
        const doc = await this.db
          .collection(this.COLLECTION)
          .doc(userId)
          .collection('ritual_streaks')
          .doc(ritualId)
          .get();
        if (doc.exists) {
          const data = doc.data();
          if (data) {
            return data as unknown as StoredRitualStreak;
          }
        }
      } catch (error) {
        getLogger().warn({ error, userId, ritualId }, 'Failed to fetch ritual streak');
      }
    }
    return null;
  }

  /**
   * Save ritual streak
   */
  async saveRitualStreak(userId: string, streak: StoredRitualStreak): Promise<void> {
    if (this.db) {
      try {
        const ref = this.under(this.db, userId, 'ritual_streaks', streak.ritualId);
        await this.write(userId, ref, streak, 'ritual_streaks');
      } catch (error) {
        getLogger().warn(
          { error, userId, ritualId: streak.ritualId },
          'Failed to save ritual streak'
        );
      }
    }
  }

  /**
   * Record emotional weather
   */
  async recordWeather(userId: string, entry: StoredWeatherEntry): Promise<void> {
    if (this.db) {
      try {
        const docId = entry.date.split('T')[0]; // Use date as ID for easy lookup
        const ref = this.under(this.db, userId, 'weather_history', docId);
        if (!(await this.write(userId, ref, entry, 'weather_history'))) return;

        // Update profile stats
        const profile = await this.getProfile(userId);
        profile.stats.totalSkyChecks++;
        await this.saveProfile(profile);
      } catch (error) {
        getLogger().warn({ error, userId }, 'Failed to record weather');
      }
    }
  }

  /**
   * Get weather history
   */
  async getWeatherHistory(userId: string, days = 30): Promise<StoredWeatherEntry[]> {
    if (!this.db) return [];

    try {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - days);
      const cutoffStr = cutoff.toISOString().split('T')[0];

      const snapshot = await this.db
        .collection(this.COLLECTION)
        .doc(userId)
        .collection('weather_history')
        .where('date', '>=', cutoffStr)
        .orderBy('date', 'desc')
        .limit(days)
        .get();

      return snapshot.docs
        .map((doc) => doc.data())
        .filter((data): data is Record<string, unknown> => data !== undefined)
        .map((data) => data as unknown as StoredWeatherEntry);
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to get weather history');
      return [];
    }
  }

  /** Saves a prediction. False when it wasn't written: no Firestore, an erased account, or a failed write. */
  async savePrediction(userId: string, prediction: StoredPrediction): Promise<boolean> {
    if (!this.db) return false;
    try {
      const ref = this.under(this.db, userId, 'predictions', prediction.id);
      if (!(await this.write(userId, ref, prediction, 'predictions'))) return false;
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to save prediction');
      return false;
    }
    if (!prediction.completedAt) {
      const profile = await this.getProfile(userId);
      profile.stats.totalPredictions++;
      await this.saveProfile(profile);
    }
    return true;
  }

  /**
   * Get recent predictions
   */
  async getRecentPredictions(userId: string, limit = 10): Promise<StoredPrediction[]> {
    if (!this.db) return [];

    try {
      const snapshot = await this.db
        .collection(this.COLLECTION)
        .doc(userId)
        .collection('predictions')
        .orderBy('createdAt', 'desc')
        .limit(limit)
        .get();

      return snapshot.docs
        .map((doc) => doc.data())
        .filter((data): data is Record<string, unknown> => data !== undefined)
        .map((data) => data as unknown as StoredPrediction);
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to get predictions');
      return [];
    }
  }

  /**
   * Record team huddle
   */
  async recordTeamHuddle(userId: string, huddle: StoredTeamHuddle): Promise<void> {
    if (this.db) {
      try {
        const ref = this.under(this.db, userId, 'team_huddles', huddle.id);
        if (!(await this.write(userId, ref, huddle, 'team_huddles', false))) return;

        const profile = await this.getProfile(userId);
        profile.stats.teamHuddlesAttended++;
        await this.saveProfile(profile);
      } catch (error) {
        getLogger().warn({ error, userId }, 'Failed to record team huddle');
      }
    }
  }

  /**
   * Get all ritual streaks for a user
   */
  async getAllStreaks(userId: string): Promise<StoredRitualStreak[]> {
    if (!this.db) return [];

    try {
      const snapshot = await this.db
        .collection(this.COLLECTION)
        .doc(userId)
        .collection('ritual_streaks')
        .get();

      return snapshot.docs
        .map((doc) => doc.data())
        .filter((data): data is Record<string, unknown> => data !== undefined)
        .map((data) => data as unknown as StoredRitualStreak);
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to get all streaks');
      return [];
    }
  }

  /**
   * Score a prediction against the actual values and save the result.
   *
   * Returns null when the prediction doesn't exist or can't be written, and
   * 'no-matching-metric' when none of the actuals names a predicted metric
   * (nothing to score, so nothing is saved).
   */
  async updatePredictionActuals(
    userId: string,
    predictionId: string,
    actuals: Record<string, number>
  ): Promise<PredictionScore | 'no-matching-metric' | null> {
    if (!this.db) return null;

    try {
      const ref = this.db
        .collection(this.COLLECTION)
        .doc(userId)
        .collection('predictions')
        .doc(predictionId);
      const doc = await ref.get();

      if (!doc.exists) return null;

      const data = doc.data();
      if (!data) return null;
      const prediction = data as unknown as StoredPrediction;

      const score = scorePrediction(prediction.predictions ?? {}, actuals);
      if (!score) return 'no-matching-metric';

      const result = { actuals, accuracy: score.accuracy, completedAt: new Date().toISOString() };
      if (!(await this.write(userId, ref, result, 'predictions'))) return null;

      // Running accuracy counts only real scores (not the old unmatched 0s).
      const profile = await this.getProfile(userId);
      const average = averageRealAccuracy(await this.getRecentPredictions(userId, 20));
      if (average !== null) {
        profile.stats.predictionAccuracy = average;
        await this.saveProfile(profile);
      }

      return score;
    } catch (error) {
      getLogger().warn({ error, userId, predictionId }, 'Failed to update prediction actuals');
      return null;
    }
  }

  /**
   * Create default profile
   */
  private createDefaultProfile(userId: string): EngagementProfile {
    const now = new Date().toISOString();
    return {
      userId,
      activeRituals: [],
      totalRitualDays: 0,
      longestOverallStreak: 0,
      lastEngagementAt: now,
      preferences: {
        preferredTime: 'morning',
        reminderEnabled: false,
      },
      stats: {
        totalSkyChecks: 0,
        totalPredictions: 0,
        predictionAccuracy: 0,
        teamHuddlesAttended: 0,
        memoryCallbacksTriggered: 0,
      },
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * Convert to UserRitualProfile format for backward compatibility
   */
  async toRitualProfile(userId: string): Promise<UserRitualProfile> {
    const profile = await this.getProfile(userId);
    const streaks = await this.getAllStreaks(userId);
    const weather = await this.getWeatherHistory(userId, 90);

    const streaksMap: Record<string, RitualStreak> = {};
    for (const streak of streaks) {
      streaksMap[streak.ritualId] = {
        ritualId: streak.ritualId,
        userId,
        currentStreak: streak.currentStreak,
        longestStreak: streak.longestStreak,
        lastCompletedAt: new Date(streak.lastCompletedAt),
        totalCompletions: streak.totalCompletions,
        streakHistory: streak.streakHistory.map((h) => ({
          startDate: new Date(h.startDate),
          endDate: new Date(h.endDate),
          length: h.length,
        })),
      };
    }

    return {
      userId,
      activeRituals: profile.activeRituals,
      streaks: streaksMap,
      emotionalWeatherHistory: weather.map((w) => ({
        date: new Date(w.date),
        weather: w.weather,
      })),
      weeklyInsights: [],
      lastRitualDate: new Date(profile.lastEngagementAt),
      totalRitualDays: profile.totalRitualDays,
      preferences: profile.preferences,
    };
  }

  // ============================================================================
  // CONVERSATION SESSION METHODS (for conversation-history.ts)
  // ============================================================================

  async addConversationSession(userId: string, session: Record<string, unknown>): Promise<void> {
    if (!this.db) return;
    try {
      const ref = this.under(this.db, userId, 'conversation_sessions');
      const doc = { ...session, createdAt: new Date().toISOString() };
      await this.write(userId, ref, doc, 'conversation_sessions', false);
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to add conversation session');
    }
  }

  async getConversationSessions(
    userId: string,
    limit = 50
  ): Promise<Array<Record<string, unknown>>> {
    if (!this.db) return [];
    try {
      const docRef = this.db.collection(this.COLLECTION).doc(userId);
      const sessionsRef = docRef.collection('conversation_sessions');
      const snapshot = await sessionsRef.orderBy('createdAt', 'desc').limit(limit).get();
      return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to get conversation sessions');
      throw error; // The history panel shows an error; [] would claim no conversations
    }
  }

  async getConversationSession(
    userId: string,
    sessionId: string
  ): Promise<Record<string, unknown> | null> {
    if (!this.db) return null;
    try {
      const docRef = this.db.collection(this.COLLECTION).doc(userId);
      const sessionDoc = await docRef.collection('conversation_sessions').doc(sessionId).get();
      if (!sessionDoc.exists) return null;
      return { id: sessionDoc.id, ...sessionDoc.data() };
    } catch (error) {
      getLogger().warn({ error, userId, sessionId }, 'Failed to get conversation session');
      return null;
    }
  }

  async addInsightToLatestSession(userId: string, insight: string): Promise<void> {
    if (!this.db) return;
    try {
      const sessions = await this.getConversationSessions(userId, 1);
      if (sessions.length === 0) return;
      const latestSession = sessions[0];
      const docRef = this.db.collection(this.COLLECTION).doc(userId);
      const sessionRef = docRef.collection('conversation_sessions').doc(latestSession.id as string);
      const existingInsights = (latestSession.insights as string[]) || [];
      await sessionRef.update(cleanForFirestore({ insights: [...existingInsights, insight] }));
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to add insight to session');
    }
  }

  async addHighlightToLatestSession(userId: string, highlight: string): Promise<void> {
    if (!this.db) return;
    try {
      const sessions = await this.getConversationSessions(userId, 1);
      if (sessions.length === 0) return;
      const latestSession = sessions[0];
      const docRef = this.db.collection(this.COLLECTION).doc(userId);
      const sessionRef = docRef.collection('conversation_sessions').doc(latestSession.id as string);
      const existingHighlights = (latestSession.highlights as string[]) || [];
      await sessionRef.update(
        cleanForFirestore({ highlights: [...existingHighlights, highlight] })
      );
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to add highlight to session');
    }
  }

  async updateSessionMood(
    userId: string,
    sessionId: string,
    mood: string,
    energy?: string
  ): Promise<void> {
    if (!this.db) return;
    try {
      const docRef = this.db.collection(this.COLLECTION).doc(userId);
      const sessionRef = docRef.collection('conversation_sessions').doc(sessionId);
      const update: Record<string, string> = { mood };
      if (energy) update.energy = energy;
      await sessionRef.update(cleanForFirestore(update));
    } catch (error) {
      getLogger().warn({ error, userId, sessionId }, 'Failed to update session mood');
    }
  }

  // Alias for getRecentPredictions for data-export.ts compatibility
  async getPredictions(userId: string, limit = 100): Promise<StoredPrediction[]> {
    return this.getRecentPredictions(userId, limit);
  }

  // Alias for getAllStreaks for data-export.ts compatibility
  async getRitualStreaks(userId: string): Promise<StoredRitualStreak[]> {
    return this.getAllStreaks(userId);
  }

  /** Firestore batch write limit */
  private readonly FIRESTORE_BATCH_LIMIT = 500;

  async deleteUserData(userId: string): Promise<void> {
    if (!this.db) {
      // Clear from memory cache
      this.memoryCache.delete(userId);
      return;
    }
    try {
      const docRef = this.db.collection(this.COLLECTION).doc(userId);

      // Delete subcollections
      const subcollections = [
        'conversation_sessions',
        'ritual_streaks',
        'weather_entries',
        'predictions',
        'team_huddles',
      ];
      for (const subcol of subcollections) {
        const snapshot = await docRef.collection(subcol).get();

        // Process in batches to respect Firestore's 500-operation limit
        const { docs } = snapshot;
        for (let i = 0; i < docs.length; i += this.FIRESTORE_BATCH_LIMIT) {
          const chunk = docs.slice(i, i + this.FIRESTORE_BATCH_LIMIT);
          const batch = this.db.batch();
          chunk.forEach((doc) => batch.delete(doc.ref));
          await batch.commit();
        }
      }

      // Delete main document
      await docRef.delete();

      // Clear from cache
      this.memoryCache.delete(userId);

      getLogger().info({ userId }, 'User data deleted successfully');
    } catch (error) {
      getLogger().error({ error, userId }, 'Failed to delete user data');
      throw error;
    }
  }

  /**
   * Get user IDs that have been active in the last N days
   */
  async getActiveUserIds(daysActive = 30): Promise<string[]> {
    if (!this.db) {
      getLogger().warn('Firestore not initialized');
      return [];
    }

    try {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - daysActive);
      const cutoffTimestamp = cutoff.toISOString();

      // Query Firestore for users active since cutoff
      const snapshot = await this.db
        .collection('engagement_profiles')
        .where('lastEngagementAt', '>=', cutoffTimestamp)
        .get();

      const userIds = snapshot.docs.map((doc) => doc.id);
      getLogger().debug({ userCount: userIds.length, daysActive }, 'Got active user IDs');
      return userIds;
    } catch (error) {
      getLogger().error({ error }, 'Failed to get active user IDs');
      return [];
    }
  }
}

// ============================================================================
// SINGLETON
// ============================================================================

let engagementStore: EngagementStore | null = null;

export async function getEngagementStore(): Promise<EngagementStore> {
  if (!engagementStore) {
    engagementStore = new EngagementStore();
    await engagementStore.initialize();
  }
  return engagementStore;
}

export function resetEngagementStore(): void {
  engagementStore = null;
}

export default EngagementStore;
