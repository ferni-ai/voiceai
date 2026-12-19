/**
 * Firestore Persistence for Semantic Router
 *
 * Connection lifecycle, cleanup, public API facade, and FirestorePersistence
 * class wrapper. Collection-specific repository operations live in sibling modules.
 *
 * @module tools/semantic-router/persistence/firestore-persistence
 */

import { cleanForFirestore } from '../../../utils/document-sanitization.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  deleteToolEmbeddingVersionWith,
  loadAllToolEmbeddingsWith,
  loadLearningStateWith,
  loadToolEmbeddingWith,
  saveLearningStateWith,
  saveToolEmbeddingWith,
} from './embeddings-learning-persistence.js';
import {
  COLLECTIONS,
  type CollectionReference,
  type DocumentReference,
  type DocumentSnapshot,
  type DomainAffinity,
  type FirestoreDB,
  type LearningPreferences,
  type PersistedABTest,
  type PersistedCorrection,
  type PersistedLearningState,
  type PersistedRoutingEvent,
  type PersistedToolEmbeddingIndex,
  type PersistedUserProfile,
  type PersonaToolPreference,
  type ToolOutcomeHistory,
} from './persistence-types.js';
import {
  loadABTestsWith,
  loadCorrectionsWith,
  saveABTestWith,
  saveCorrectionWith,
  saveRoutingEventWith,
} from './routing-records-persistence.js';
import { ROUTING_EVENT_RETENTION_MS } from './stored-without-words.js';
import {
  excludeToolWith,
  getEffectiveToolBoostsWith,
  recordToolOutcomeWith,
  unexcludeToolWith,
  updateDomainAffinityWith,
  updateLearningPreferencesWith,
  updatePersonaPreferenceWith,
} from './user-profile-mutations.js';
import {
  createUserProfileWith,
  loadUserProfileWith,
  migrateUserProfileWith,
  saveUserProfileWith,
} from './user-profile-persistence.js';

export {
  COLLECTIONS,
  ROUTING_EVENT_RETENTION_MS,
  type CollectionReference,
  type DocumentReference,
  type DocumentSnapshot,
  type DomainAffinity,
  type FirestoreDB,
  type LearningPreferences,
  type PersistedABTest,
  type PersistedCorrection,
  type PersistedLearningState,
  type PersistedRoutingEvent,
  type PersistedToolEmbeddingIndex,
  type PersistedUserProfile,
  type PersonaToolPreference,
  type ToolOutcomeHistory,
};

const log = createLogger({ module: 'semantic-router:persistence' });

let firestoreInstance: FirestoreDB | null = null;
let initializationPromise: Promise<void> | null = null;

/**
 * Initialize the Firestore connection for semantic router.
 * Reuses existing Firestore instance from memory module if available.
 */
export async function initializeFirestorePersistence(): Promise<void> {
  if (firestoreInstance) return;

  if (initializationPromise) {
    await initializationPromise;
    return;
  }

  initializationPromise = doInitialize();
  await initializationPromise;
  initializationPromise = null;
}

async function doInitialize(): Promise<void> {
  try {
    const { getFirestoreStore } = await import('../../../memory/firestore-store.js');
    const store = getFirestoreStore();

    if (store && (store as unknown as { db?: FirestoreDB }).db) {
      firestoreInstance = (store as unknown as { db: FirestoreDB }).db;
      log.info('Using existing Firestore connection from memory module');
      return;
    }
  } catch {
    log.debug('Memory module Firestore not available, initializing standalone');
  }

  try {
    const hasGCP = Boolean(process.env.GOOGLE_CLOUD_PROJECT);
    if (!hasGCP) {
      log.warn('No GOOGLE_CLOUD_PROJECT - semantic router persistence disabled');
      return;
    }

    const { Firestore } = await import('@google-cloud/firestore');
    firestoreInstance = new Firestore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT,
      databaseId: process.env.FIRESTORE_DATABASE || '(default)',
    }) as unknown as FirestoreDB;

    log.info('Firestore persistence initialized for semantic router');
  } catch (error) {
    log.warn({ error: String(error) }, 'Failed to initialize Firestore - using in-memory only');
  }
}

export function getFirestore(): FirestoreDB | null {
  return firestoreInstance;
}

export function isPersistenceAvailable(): boolean {
  return firestoreInstance !== null;
}

export async function saveCorrection(correction: PersistedCorrection): Promise<void> {
  return saveCorrectionWith(firestoreInstance, cleanForFirestore, correction);
}

export async function loadCorrections(options?: {
  userId?: string;
  since?: Date;
  limit?: number;
}): Promise<PersistedCorrection[]> {
  return loadCorrectionsWith(firestoreInstance, options);
}

export async function saveUserProfile(profile: PersistedUserProfile): Promise<void> {
  return saveUserProfileWith(firestoreInstance, cleanForFirestore, profile);
}

export async function loadUserProfile(userId: string): Promise<PersistedUserProfile | null> {
  return loadUserProfileWith(firestoreInstance, userId);
}

export async function recordToolOutcome(
  userId: string,
  outcome: { toolId: string; success: boolean; latencyMs: number; domain?: string }
): Promise<void> {
  return recordToolOutcomeWith(firestoreInstance, cleanForFirestore, userId, outcome);
}

export async function updateDomainAffinity(
  userId: string,
  domain: string,
  update: Partial<Omit<DomainAffinity, 'domain'>>
): Promise<void> {
  return updateDomainAffinityWith(firestoreInstance, cleanForFirestore, userId, domain, update);
}

export async function excludeTool(userId: string, toolId: string): Promise<void> {
  return excludeToolWith(firestoreInstance, cleanForFirestore, userId, toolId);
}

export async function unexcludeTool(userId: string, toolId: string): Promise<void> {
  return unexcludeToolWith(firestoreInstance, cleanForFirestore, userId, toolId);
}

export async function updatePersonaPreference(
  userId: string,
  personaId: string,
  update: Partial<Omit<PersonaToolPreference, 'personaId'>>
): Promise<void> {
  return updatePersonaPreferenceWith(
    firestoreInstance,
    cleanForFirestore,
    userId,
    personaId,
    update
  );
}

export async function updateLearningPreferences(
  userId: string,
  preferences: Partial<LearningPreferences>
): Promise<void> {
  return updateLearningPreferencesWith(firestoreInstance, cleanForFirestore, userId, preferences);
}

export async function getEffectiveToolBoosts(
  userId: string,
  context?: { personaId?: string; domain?: string }
): Promise<Record<string, number>> {
  return getEffectiveToolBoostsWith(firestoreInstance, userId, context);
}

export async function createUserProfile(userId: string): Promise<PersistedUserProfile> {
  return createUserProfileWith(firestoreInstance, cleanForFirestore, userId);
}

export async function migrateUserProfile(userId: string): Promise<PersistedUserProfile | null> {
  return migrateUserProfileWith(firestoreInstance, cleanForFirestore, userId);
}

export async function saveRoutingEvent(event: PersistedRoutingEvent): Promise<void> {
  return saveRoutingEventWith(firestoreInstance, cleanForFirestore, event);
}

export async function saveABTest(test: PersistedABTest): Promise<void> {
  return saveABTestWith(firestoreInstance, cleanForFirestore, test);
}

export async function loadABTests(options?: {
  status?: 'running' | 'completed' | 'stopped';
}): Promise<PersistedABTest[]> {
  return loadABTestsWith(firestoreInstance, options);
}

export async function saveToolEmbedding(index: PersistedToolEmbeddingIndex): Promise<void> {
  return saveToolEmbeddingWith(firestoreInstance, cleanForFirestore, index);
}

export async function loadToolEmbedding(
  toolId: string,
  version: string
): Promise<PersistedToolEmbeddingIndex | null> {
  return loadToolEmbeddingWith(firestoreInstance, toolId, version);
}

export async function loadAllToolEmbeddings(
  version: string
): Promise<PersistedToolEmbeddingIndex[]> {
  return loadAllToolEmbeddingsWith(firestoreInstance, version);
}

export async function deleteToolEmbeddingVersion(version: string): Promise<number> {
  return deleteToolEmbeddingVersionWith(firestoreInstance, version);
}

export async function saveLearningState(state: PersistedLearningState): Promise<void> {
  return saveLearningStateWith(firestoreInstance, cleanForFirestore, state);
}

export async function loadLearningState(): Promise<PersistedLearningState | null> {
  return loadLearningStateWith(firestoreInstance);
}

export async function cleanupOldData(options: {
  correctionRetentionDays?: number;
  eventRetentionDays?: number;
}): Promise<{ deletedCorrections: number; deletedEvents: number }> {
  if (!firestoreInstance) {
    return { deletedCorrections: 0, deletedEvents: 0 };
  }

  const correctionCutoff = new Date();
  correctionCutoff.setDate(correctionCutoff.getDate() - (options.correctionRetentionDays || 90));

  const eventCutoff = new Date();
  eventCutoff.setDate(eventCutoff.getDate() - (options.eventRetentionDays || 30));

  let deletedCorrections = 0;
  const deletedEvents = 0;

  try {
    const oldCorrections = await firestoreInstance
      .collection(COLLECTIONS.CORRECTIONS)
      .where('timestamp', '<', correctionCutoff)
      .limit(500)
      .get();

    for (const doc of oldCorrections.docs) {
      await firestoreInstance.collection(COLLECTIONS.CORRECTIONS).doc(doc.id).delete();
      deletedCorrections++;
    }

    const cutoffDateStr = eventCutoff.toISOString().split('T')[0];
    log.info({ cutoffDate: cutoffDateStr }, 'Would delete event partitions before this date');
  } catch (error) {
    log.error({ error: String(error) }, 'Cleanup failed');
  }

  return { deletedCorrections, deletedEvents };
}

export class FirestorePersistence {
  private initPromise: Promise<void> | null = null;

  async initialize(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = initializeFirestorePersistence();
    await this.initPromise;
  }

  isAvailable(): boolean {
    return isPersistenceAvailable();
  }

  async saveCorrection(correction: PersistedCorrection): Promise<void> {
    return saveCorrection(correction);
  }

  async loadCorrections(options?: {
    userId?: string;
    since?: Date;
    limit?: number;
  }): Promise<PersistedCorrection[]> {
    return loadCorrections(options);
  }

  async saveUserProfile(profile: PersistedUserProfile): Promise<void> {
    return saveUserProfile(profile);
  }

  async loadUserProfile(userId: string): Promise<PersistedUserProfile | null> {
    return loadUserProfile(userId);
  }

  async createUserProfile(userId: string): Promise<PersistedUserProfile> {
    return createUserProfile(userId);
  }

  async migrateUserProfile(userId: string): Promise<PersistedUserProfile | null> {
    return migrateUserProfile(userId);
  }

  async recordToolOutcome(
    userId: string,
    outcome: { toolId: string; success: boolean; latencyMs: number; domain?: string }
  ): Promise<void> {
    return recordToolOutcome(userId, outcome);
  }

  async updateDomainAffinity(
    userId: string,
    domain: string,
    update: Partial<Omit<DomainAffinity, 'domain'>>
  ): Promise<void> {
    return updateDomainAffinity(userId, domain, update);
  }

  async excludeTool(userId: string, toolId: string): Promise<void> {
    return excludeTool(userId, toolId);
  }

  async unexcludeTool(userId: string, toolId: string): Promise<void> {
    return unexcludeTool(userId, toolId);
  }

  async updatePersonaPreference(
    userId: string,
    personaId: string,
    update: Partial<Omit<PersonaToolPreference, 'personaId'>>
  ): Promise<void> {
    return updatePersonaPreference(userId, personaId, update);
  }

  async updateLearningPreferences(
    userId: string,
    preferences: Partial<LearningPreferences>
  ): Promise<void> {
    return updateLearningPreferences(userId, preferences);
  }

  async getEffectiveToolBoosts(
    userId: string,
    context?: { personaId?: string; domain?: string }
  ): Promise<Record<string, number>> {
    return getEffectiveToolBoosts(userId, context);
  }

  async saveRoutingEvent(event: PersistedRoutingEvent): Promise<void> {
    return saveRoutingEvent(event);
  }

  async saveABTest(test: PersistedABTest): Promise<void> {
    return saveABTest(test);
  }

  async loadABTests(options?: {
    status?: 'running' | 'completed' | 'stopped';
  }): Promise<PersistedABTest[]> {
    return loadABTests(options);
  }

  async saveToolEmbedding(index: PersistedToolEmbeddingIndex): Promise<void> {
    return saveToolEmbedding(index);
  }

  async loadToolEmbedding(
    toolId: string,
    version: string
  ): Promise<PersistedToolEmbeddingIndex | null> {
    return loadToolEmbedding(toolId, version);
  }

  async loadAllToolEmbeddings(version: string): Promise<PersistedToolEmbeddingIndex[]> {
    return loadAllToolEmbeddings(version);
  }

  async deleteToolEmbeddingVersion(version: string): Promise<number> {
    return deleteToolEmbeddingVersion(version);
  }

  async saveLearningState(state: PersistedLearningState): Promise<void> {
    return saveLearningState(state);
  }

  async loadLearningState(): Promise<PersistedLearningState | null> {
    return loadLearningState();
  }

  async cleanup(options: {
    correctionRetentionDays?: number;
    eventRetentionDays?: number;
  }): Promise<{ deletedCorrections: number; deletedEvents: number }> {
    return cleanupOldData(options);
  }
}

let persistenceInstance: FirestorePersistence | null = null;

export function getFirestorePersistence(): FirestorePersistence {
  if (!persistenceInstance) {
    persistenceInstance = new FirestorePersistence();
  }
  return persistenceInstance;
}
