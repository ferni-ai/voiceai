/**
 * Tool embedding index and learning state persistence operations.
 */

import { createLogger } from '../../../utils/safe-logger.js';
import {
  COLLECTIONS,
  type CleanForFirestoreFn,
  type FirestoreDB,
  type PersistedLearningState,
  type PersistedToolEmbeddingIndex,
} from './persistence-types.js';

const log = createLogger({ module: 'semantic-router:persistence' });

export async function saveToolEmbeddingWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  index: PersistedToolEmbeddingIndex
): Promise<void> {
  if (!db) return;

  try {
    const docId = `${index.version}:${index.toolId}`;
    await db
      .collection(COLLECTIONS.TOOL_EMBEDDINGS)
      .doc(docId)
      .set(
        cleanForFirestore({
          ...index,
          createdAt: index.createdAt,
          _updatedAt: new Date(),
        })
      );

    log.debug({ toolId: index.toolId, version: index.version }, 'Tool embedding index persisted');
  } catch (error) {
    log.debug({ error: String(error), toolId: index.toolId }, 'Failed to persist tool embedding');
  }
}

export async function loadToolEmbeddingWith(
  db: FirestoreDB | null,
  toolId: string,
  version: string
): Promise<PersistedToolEmbeddingIndex | null> {
  if (!db) return null;

  try {
    const docId = `${version}:${toolId}`;
    const doc = await db.collection(COLLECTIONS.TOOL_EMBEDDINGS).doc(docId).get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      toolId: data.toolId as string,
      version: data.version as string,
      descriptionEmbedding: data.descriptionEmbedding as number[],
      exampleEmbeddings: data.exampleEmbeddings as number[][],
      embeddingModel: data.embeddingModel as string,
      createdAt: (data.createdAt as { toDate?: () => Date })?.toDate?.() || new Date(),
      toolHash: data.toolHash as string,
    };
  } catch (error) {
    log.debug({ error: String(error), toolId, version }, 'Failed to load tool embedding');
    return null;
  }
}

export async function loadAllToolEmbeddingsWith(
  db: FirestoreDB | null,
  version: string
): Promise<PersistedToolEmbeddingIndex[]> {
  if (!db) return [];

  try {
    const query = db.collection(COLLECTIONS.TOOL_EMBEDDINGS).where('version', '==', version);
    const snapshot = await query.get();

    return snapshot.docs.map((doc) => {
      const data = doc.data()!;
      return {
        toolId: data.toolId as string,
        version: data.version as string,
        descriptionEmbedding: data.descriptionEmbedding as number[],
        exampleEmbeddings: data.exampleEmbeddings as number[][],
        embeddingModel: data.embeddingModel as string,
        createdAt: (data.createdAt as { toDate?: () => Date })?.toDate?.() || new Date(),
        toolHash: data.toolHash as string,
      };
    });
  } catch (error) {
    log.debug({ error: String(error), version }, 'Failed to load tool embeddings');
    return [];
  }
}

export async function deleteToolEmbeddingVersionWith(
  db: FirestoreDB | null,
  version: string
): Promise<number> {
  if (!db) return 0;

  try {
    const query = db
      .collection(COLLECTIONS.TOOL_EMBEDDINGS)
      .where('version', '==', version)
      .limit(500);

    const snapshot = await query.get();
    let deleted = 0;

    for (const doc of snapshot.docs) {
      await db.collection(COLLECTIONS.TOOL_EMBEDDINGS).doc(doc.id).delete();
      deleted++;
    }

    log.info({ version, deleted }, 'Deleted old tool embedding version');
    return deleted;
  } catch (error) {
    log.error({ error: String(error), version }, 'Failed to delete tool embedding version');
    return 0;
  }
}

export async function saveLearningStateWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  state: PersistedLearningState
): Promise<void> {
  if (!db) return;

  try {
    await db
      .collection(COLLECTIONS.LEARNING_STATE)
      .doc('global')
      .set(
        cleanForFirestore({
          ...state,
          lastRetrainTime: state.lastRetrainTime || null,
          _updatedAt: new Date(),
        })
      );
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to persist learning state');
  }
}

export async function loadLearningStateWith(
  db: FirestoreDB | null
): Promise<PersistedLearningState | null> {
  if (!db) return null;

  try {
    const doc = await db.collection(COLLECTIONS.LEARNING_STATE).doc('global').get();

    if (!doc.exists) return null;

    const data = doc.data()!;
    return {
      confusionMatrix: data.confusionMatrix as Record<string, Record<string, number>>,
      lastRetrainTime: data.lastRetrainTime
        ? (data.lastRetrainTime as { toDate?: () => Date })?.toDate?.()
        : undefined,
      accuracyHistory:
        (data.accuracyHistory as Array<{ timestamp: unknown; accuracy: number }>)?.map((h) => ({
          timestamp: (h.timestamp as { toDate?: () => Date })?.toDate?.() || new Date(),
          accuracy: h.accuracy,
        })) || [],
    };
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to load learning state');
    return null;
  }
}
