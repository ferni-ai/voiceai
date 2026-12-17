/**
 * Legacy fallback memory tools (remember, recall, reinforce, update, relationship summary).
 *
 * @module agents/shared/tool-executors/legacy/memory-tools
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { cleanForFirestore } from '../../../../utils/firestore-utils.js';
import type { ToolExecutionContext } from '../types.js';
import {
  deduplicateMemories,
  fallbackFactSearch,
  formatRecalledMemories,
  getRelationshipSummary,
  reinforceMemory,
  scoreFactDocument,
  type MemoryItem,
} from './memory-helpers.js';
import {
  handled,
  type FactsCollectionGetter,
  type LegacyDispatchResult,
} from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

async function rememberAboutUser(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  getFactsCol: FactsCollectionGetter
): Promise<string> {
  const fact = args.fact as string;
  const category = (args.category as string) || 'personal';
  const importance = (args.importance as string) || 'medium';
  const emotionalContext = args.emotionalContext as string | undefined;

  if (!fact) return 'Please specify what you want me to remember.';

  log.info(
    { fact, category, importance, userId: ctx.userId },
    '💾 Remembering fact (WITH EMBEDDING)'
  );

  if (!ctx.userId) return '';

  try {
    const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
    const db = getAdminFirestore();

    let embedding: number[] | null = null;
    try {
      const { embed } = await import('../../../../memory/embeddings.js');
      embedding = await embed(fact);
      log.debug(
        { factLength: fact.length, embeddingDim: embedding.length },
        'Generated embedding for memory'
      );
    } catch (embedErr) {
      log.warn({ error: String(embedErr) }, 'Embedding generation failed, storing without');
    }

    const memoryDoc = {
      fact,
      category,
      importance,
      confidence: importance === 'high' ? 0.9 : importance === 'medium' ? 0.7 : 0.5,
      extractedAt: new Date(),
      source: 'explicit_mention',
      ...(embedding && { embedding }),
      ...(emotionalContext && { emotionalContext }),
      sessionId: ctx.sessionId,
      personaId: ctx.personaId || 'ferni',
    };

    const stored = await getFactsCol(db, ctx.userId).add(cleanForFirestore(memoryDoc));

    try {
      const { getFirestoreVectorStore } =
        await import('../../../../memory/firestore-vector-store.js');
      await getFirestoreVectorStore().addDocument({
        id: `fact_${ctx.userId}_${Date.now()}`,
        text: fact,
        embedding: embedding || undefined,
        metadata: {
          source: 'user_memory',
          category,
          userId: ctx.userId,
          importance,
          timestamp: new Date(),
          sourceCollection: 'extracted_facts',
          sourceDocId: stored.id,
          emotionalWeight: importance === 'high' ? 0.9 : importance === 'medium' ? 0.6 : 0.3,
        },
      });
      log.debug('Memory also indexed in vector store for semantic search');
    } catch (vectorErr) {
      log.debug({ error: String(vectorErr) }, 'Vector store indexing failed (non-critical)');
    }

    log.info(
      { userId: ctx.userId, fact, hasEmbedding: !!embedding },
      '✅ Memory stored with embedding'
    );
  } catch (err) {
    log.warn({ error: String(err) }, 'Memory storage failed');
  }

  return '';
}

async function recallFromMemory(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  getFactsCol: FactsCollectionGetter
): Promise<string> {
  const topic = args.topic as string;
  if (!topic) return 'What would you like me to recall?';

  log.info({ topic, userId: ctx.userId }, '🧠 Recalling from memory (SEMANTIC SEARCH)');
  if (!ctx.userId) return `I don't have specific memories about that right now. Tell me more?`;

  if (ctx.sessionId) {
    try {
      const { getCachedMemoryResult } = await import('../../performance/session-optimizations.js');
      const cached = getCachedMemoryResult(ctx.sessionId, topic);
      if (cached) {
        log.debug({ topic }, '💾 Memory recall served from cache');
        return cached.result as string;
      }
    } catch {
      // Continue without cache
    }
  }

  try {
    const { getRAGContext } = await import('../../../../memory/semantic-rag.js');
    const ragResults = await getRAGContext(topic, {
      topK: 5,
      includePersona: false,
      includeConversations: true,
      includeUserMemory: true,
      userId: ctx.userId,
      minScore: 0.25,
    });

    const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
    const memories: MemoryItem[] = ragResults.results.map((result) => ({
      content: result.content,
      score: result.score,
      timestamp: result.metadata?.timestamp
        ? new Date(result.metadata.timestamp as string | number)
        : undefined,
      source: 'semantic',
      category: result.category,
      emotionalWeight: (result.metadata?.emotionalWeight as number) || 0.5,
    }));

    const factsSnapshot = await getFactsCol(getAdminFirestore(), ctx.userId)
      .orderBy('extractedAt', 'desc')
      .limit(20)
      .get();

    if (!factsSnapshot.empty) {
      const { embed, cosineSimilarity } = await import('../../../../memory/embeddings.js');
      let queryEmbedding: number[] | null = null;
      try {
        queryEmbedding = await embed(topic);
      } catch {
        log.debug('Embedding failed, using keyword fallback');
      }

      for (const doc of factsSnapshot.docs) {
        const item = scoreFactDocument(topic, doc.data(), queryEmbedding, cosineSimilarity);
        if (item) memories.push(item);
      }
    }

    const uniqueMemories = deduplicateMemories(memories);
    if (uniqueMemories.length > 0) {
      log.info(
        { topic, found: uniqueMemories.length, topScore: uniqueMemories[0]?.score },
        '✅ Semantic memory recall successful'
      );
      const result = formatRecalledMemories(uniqueMemories);
      if (ctx.sessionId) {
        try {
          const { cacheMemoryResult } = await import('../../performance/session-optimizations.js');
          cacheMemoryResult(ctx.sessionId, topic, result);
        } catch {
          // Non-critical
        }
      }
      return result;
    }

    log.info({ topic }, 'No relevant memories found via semantic search');
    return `I don't have specific memories about "${topic}" yet. Tell me more so I can remember?`;
  } catch (err) {
    log.warn({ error: String(err), topic }, 'Semantic memory recall failed, trying fallback');
    const fallback = await fallbackFactSearch(ctx.userId, topic, getFactsCol);
    if (fallback) return fallback;
  }

  return `I don't have specific memories about that right now. Tell me more?`;
}

async function updateMemory(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  getFactsCol: FactsCollectionGetter
): Promise<string> {
  const oldFact = args.oldFact as string;
  const newFact = args.newFact as string;
  if (!oldFact || !newFact) {
    return 'Please specify both the old memory and the updated information.';
  }

  log.info({ oldFact, newFact, userId: ctx.userId }, '✏️ Updating memory (WITH NEW EMBEDDING)');
  if (!ctx.userId) return '';

  try {
    const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
    let newEmbedding: number[] | null = null;
    try {
      const { embed } = await import('../../../../memory/embeddings.js');
      newEmbedding = await embed(newFact);
    } catch {
      log.debug('Embedding generation failed for updated fact');
    }

    const factsCol = getFactsCol(getAdminFirestore(), ctx.userId);
    const snapshot = await factsCol.get();
    const oldFactLower = oldFact.toLowerCase();
    const docToUpdate = snapshot.docs.find((doc) => {
      const data = doc.data();
      return (data.fact || data.content || '').toLowerCase().includes(oldFactLower);
    });

    if (docToUpdate) {
      const updateData: Record<string, unknown> = {
        fact: newFact,
        updatedAt: new Date(),
        previousVersion: oldFact,
        ...(newEmbedding && { embedding: newEmbedding }),
      };
      await docToUpdate.ref.update(updateData);
      log.info(
        { userId: ctx.userId, hasEmbedding: !!newEmbedding },
        '✅ Memory updated in Firestore'
      );
    } else {
      await factsCol.add(
        cleanForFirestore({
          fact: newFact,
          category: 'personal',
          importance: 'medium',
          confidence: 0.8,
          extractedAt: new Date(),
          source: 'explicit_update',
          previousVersion: oldFact,
          ...(newEmbedding && { embedding: newEmbedding }),
        })
      );
    }
  } catch (err) {
    log.warn({ error: String(err) }, 'Memory update in Firestore failed');
  }
  return '';
}

export async function handleLegacyMemoryTool(
  fnLower: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  getFactsCol: FactsCollectionGetter
): Promise<LegacyDispatchResult> {
  if (fnLower === 'rememberaboutuser')
    return handled(await rememberAboutUser(args, ctx, getFactsCol));
  if (fnLower === 'recallfrommemory')
    return handled(await recallFromMemory(args, ctx, getFactsCol));
  if (fnLower === 'reinforcememory') return handled(await reinforceMemory(args, ctx, getFactsCol));
  if (fnLower === 'updatememory') return handled(await updateMemory(args, ctx, getFactsCol));
  if (fnLower === 'getrelationshipsummary') return handled(await getRelationshipSummary(ctx));
  return null;
}
