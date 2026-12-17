/**
 * User profile serialization, loading, saving, creation, and v2 migration
 * for semantic router persistence.
 */

import { createLogger } from '../../../utils/safe-logger.js';
import {
  COLLECTIONS,
  type CleanForFirestoreFn,
  type DomainAffinity,
  type FirestoreDB,
  type LearningPreferences,
  type PersistedUserProfile,
  type PersonaToolPreference,
  type ToolOutcomeHistory,
} from './persistence-types.js';

const log = createLogger({ module: 'semantic-router:persistence' });

function deserializeUserProfile(
  data: Record<string, unknown>,
  userId: string
): PersistedUserProfile {
  const domainAffinities: Record<string, DomainAffinity> | undefined = data.domainAffinities
    ? Object.fromEntries(
        Object.entries(data.domainAffinities as Record<string, unknown>).map(([domain, aff]) => {
          const affData = aff as Record<string, unknown>;
          return [
            domain,
            {
              domain,
              usageCount: affData.usageCount as number,
              successRate: affData.successRate as number,
              avgSatisfaction: affData.avgSatisfaction as number,
              lastUsed: (affData.lastUsed as { toDate?: () => Date })?.toDate?.() || new Date(),
            },
          ];
        })
      )
    : undefined;

  const personaPreferences: Record<string, PersonaToolPreference> | undefined =
    data.personaPreferences
      ? Object.fromEntries(
          Object.entries(data.personaPreferences as Record<string, unknown>).map(
            ([personaId, pref]) => {
              const prefData = pref as Record<string, unknown>;
              return [
                personaId,
                {
                  personaId,
                  favoriteTools: (prefData.favoriteTools as string[]) || [],
                  avoidedTools: (prefData.avoidedTools as string[]) || [],
                  customBoosts: (prefData.customBoosts as Record<string, number>) || {},
                  lastInteraction:
                    (prefData.lastInteraction as { toDate?: () => Date })?.toDate?.() || new Date(),
                },
              ];
            }
          )
        )
      : undefined;

  const toolOutcomes: Record<string, ToolOutcomeHistory> | undefined = data.toolOutcomes
    ? Object.fromEntries(
        Object.entries(data.toolOutcomes as Record<string, unknown>).map(([toolId, outcome]) => {
          const outcomeData = outcome as Record<string, unknown>;
          return [
            toolId,
            {
              toolId,
              totalCalls: outcomeData.totalCalls as number,
              successCount: outcomeData.successCount as number,
              failureCount: outcomeData.failureCount as number,
              avgLatencyMs: outcomeData.avgLatencyMs as number,
              lastOutcome: outcomeData.lastOutcome as 'success' | 'failure' | 'unknown',
              lastUsed: (outcomeData.lastUsed as { toDate?: () => Date })?.toDate?.() || new Date(),
            },
          ];
        })
      )
    : undefined;

  return {
    userId,
    toolBoosts: (data.toolBoosts as Record<string, number>) || {},
    vocabulary: (data.vocabulary as Record<string, string>) || {},
    timePatterns: (data.timePatterns as Record<string, Record<string, number>>) || {},
    contextPatterns: (data.contextPatterns as Record<string, Record<string, number>>) || {},
    totalInteractions: (data.totalInteractions as number) || 0,
    lastUpdated: (data.lastUpdated as { toDate?: () => Date })?.toDate?.() || new Date(),
    correctionRate: (data.correctionRate as number) || 0,
    domainAffinities,
    excludedTools: (data.excludedTools as string[]) || undefined,
    personaPreferences,
    toolOutcomes,
    learningPreferences: data.learningPreferences as LearningPreferences | undefined,
    profileVersion: (data.profileVersion as number) || 1,
    createdAt: (data.createdAt as { toDate?: () => Date })?.toDate?.() || undefined,
  };
}

export async function saveUserProfileWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  profile: PersistedUserProfile
): Promise<void> {
  if (!db) {
    log.debug('Firestore not available - profile not persisted');
    return;
  }

  try {
    await db
      .collection(COLLECTIONS.USER_PROFILES)
      .doc(profile.userId)
      .set(
        cleanForFirestore({
          ...profile,
          lastUpdated: profile.lastUpdated,
          _updatedAt: new Date(),
        })
      );

    log.debug({ userId: profile.userId }, 'User profile persisted to Firestore');
  } catch (error) {
    log.error({ error: String(error), userId: profile.userId }, 'Failed to persist user profile');
  }
}

export async function loadUserProfileWith(
  db: FirestoreDB | null,
  userId: string
): Promise<PersistedUserProfile | null> {
  if (!db) {
    return null;
  }

  try {
    const doc = await db.collection(COLLECTIONS.USER_PROFILES).doc(userId).get();

    if (!doc.exists) {
      return null;
    }

    const data = doc.data()!;
    return deserializeUserProfile(data, doc.id);
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to load user profile');
    return null;
  }
}

export async function createUserProfileWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  userId: string
): Promise<PersistedUserProfile> {
  const profile: PersistedUserProfile = {
    userId,
    toolBoosts: {},
    vocabulary: {},
    timePatterns: {},
    contextPatterns: {},
    totalInteractions: 0,
    lastUpdated: new Date(),
    correctionRate: 0,
    domainAffinities: {},
    excludedTools: [],
    personaPreferences: {},
    toolOutcomes: {},
    learningPreferences: {
      adaptationRate: 0.5,
      experimentalToolsEnabled: false,
      preferredComplexity: 'standard',
      allowMultiToolPlans: true,
    },
    profileVersion: 2,
    createdAt: new Date(),
  };

  await saveUserProfileWith(db, cleanForFirestore, profile);
  return profile;
}

export async function migrateUserProfileWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  userId: string
): Promise<PersistedUserProfile | null> {
  const profile = await loadUserProfileWith(db, userId);
  if (!profile) {
    return null;
  }

  if (profile.profileVersion && profile.profileVersion >= 2) {
    return profile;
  }

  const migrated: PersistedUserProfile = {
    ...profile,
    domainAffinities: profile.domainAffinities || {},
    excludedTools: profile.excludedTools || [],
    personaPreferences: profile.personaPreferences || {},
    toolOutcomes: profile.toolOutcomes || {},
    learningPreferences: profile.learningPreferences || {
      adaptationRate: 0.5,
      experimentalToolsEnabled: false,
      preferredComplexity: 'standard',
      allowMultiToolPlans: true,
    },
    profileVersion: 2,
    createdAt: profile.createdAt || new Date(),
    lastUpdated: new Date(),
  };

  await saveUserProfileWith(db, cleanForFirestore, migrated);
  log.info({ userId }, 'User profile migrated to FTIS v2');
  return migrated;
}
