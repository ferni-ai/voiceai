/**
 * Pure ranking, deduplication, formatting, and non-embedding Firestore helpers for legacy memory tools.
 *
 * @module agents/shared/tool-executors/legacy/memory-helpers
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { cleanForFirestore, toSafeDate } from '../../../../utils/firestore-utils.js';
import type { ToolExecutionContext } from '../types.js';
import type { FactsCollectionGetter } from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

export interface MemoryItem {
  content: string;
  score: number;
  timestamp?: Date;
  source: 'semantic' | 'fact' | 'summary';
  category?: string;
  emotionalWeight?: number;
}

function keywordScore(topic: string, factText: string): number {
  const topicLower = topic.toLowerCase();
  const factLower = factText.toLowerCase();
  if (factLower.includes(topicLower)) return 0.6;
  const topicWords = topicLower.split(/\s+/);
  const factWords = factLower.split(/\s+/);
  const overlap = topicWords.filter((w) => factWords.includes(w)).length;
  return overlap > 0 ? 0.3 + overlap * 0.1 : 0;
}

export function scoreFactDocument(
  topic: string,
  data: Record<string, unknown>,
  queryEmbedding: number[] | null,
  cosineSimilarity: (a: number[], b: number[]) => number
): MemoryItem | null {
  const factText = (data.fact || data.content || '') as string;
  const factEmbedding = data.embedding as number[] | undefined;
  const score =
    queryEmbedding && factEmbedding
      ? cosineSimilarity(queryEmbedding, factEmbedding)
      : keywordScore(topic, factText);

  if (score <= 0.2) return null;

  const daysSince = data.extractedAt
    ? (Date.now() - toSafeDate(data.extractedAt).getTime()) / (1000 * 60 * 60 * 24)
    : 30;
  const recencyBoost = daysSince < 7 ? 0.15 : daysSince < 30 ? 0.05 : 0;
  const emotionalBoost = data.importance === 'high' ? 0.1 : data.importance === 'medium' ? 0.05 : 0;

  return {
    content: factText,
    score: score + recencyBoost + emotionalBoost,
    timestamp: toSafeDate(data.extractedAt),
    source: 'fact',
    category: data.category as string,
    emotionalWeight: emotionalBoost,
  };
}

export function deduplicateMemories(memories: MemoryItem[]): MemoryItem[] {
  const sorted = [...memories].sort((a, b) => b.score - a.score);
  const unique: MemoryItem[] = [];
  for (const mem of sorted) {
    const isDuplicate = unique.some(
      (existing) =>
        existing.content.toLowerCase().includes(mem.content.toLowerCase().slice(0, 30)) ||
        mem.content.toLowerCase().includes(existing.content.toLowerCase().slice(0, 30))
    );
    if (!isDuplicate) unique.push(mem);
  }
  return unique;
}

function formatTimeAgo(timestamp?: Date): string {
  if (!timestamp) return '';
  const days = Math.floor((Date.now() - timestamp.getTime()) / (1000 * 60 * 60 * 24));
  if (days === 0) return ' (today)';
  if (days === 1) return ' (yesterday)';
  if (days < 7) return ` (${days} days ago)`;
  if (days < 30) return ` (${Math.floor(days / 7)} weeks ago)`;
  if (days < 365) return ` (${Math.floor(days / 30)} months ago)`;
  return ` (over a year ago)`;
}

export function formatRecalledMemories(uniqueMemories: MemoryItem[]): string {
  const topMemories = uniqueMemories.slice(0, 3);
  const formattedMemories = topMemories.map((m) => `${m.content}${formatTimeAgo(m.timestamp)}`);
  if (topMemories[0].score > 0.7) return `I clearly remember: ${formattedMemories[0]}`;
  if (topMemories.length === 1) return `I recall: ${formattedMemories[0]}`;
  return `Here's what I remember: ${formattedMemories.join('; ')}`;
}

export async function fallbackFactSearch(
  userId: string,
  topic: string,
  getFactsCol: FactsCollectionGetter
): Promise<string | null> {
  try {
    const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
    const factsSnapshot = await getFactsCol(getAdminFirestore(), userId)
      .orderBy('extractedAt', 'desc')
      .limit(10)
      .get();
    if (!factsSnapshot.empty) {
      const topicLower = topic.toLowerCase();
      const relevant = factsSnapshot.docs
        .map((doc) => doc.data())
        .filter((f) => ((f.fact || f.content) as string).toLowerCase().includes(topicLower));
      if (relevant.length > 0) {
        return `I remember: ${relevant
          .slice(0, 2)
          .map((f) => f.fact || f.content)
          .join('; ')}`;
      }
    }
  } catch {
    // Silent fallback failure
  }
  return null;
}

export async function reinforceMemory(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  getFactsCol: FactsCollectionGetter
): Promise<string> {
  const memory = args.memory as string;
  const confirmationType = (args.confirmationType as string) || 'confirmed';
  if (!memory || !ctx.userId) return '';

  log.info({ memory, confirmationType, userId: ctx.userId }, '💪 Reinforcing memory');
  try {
    const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
    const snapshot = await getFactsCol(getAdminFirestore(), ctx.userId).get();
    const memoryLower = memory.toLowerCase();
    const docToReinforce = snapshot.docs.find((doc) => {
      const data = doc.data();
      const factText = (((data.fact || data.content) as string) || '').toLowerCase();
      return factText.includes(memoryLower) || memoryLower.includes(factText.slice(0, 30));
    });

    if (docToReinforce) {
      const currentData = docToReinforce.data();
      const currentConfidence = (currentData.confidence as number) || 0.5;
      const reinforceCount = (currentData.reinforceCount as number) || 0;
      const newConfidence = Math.min(0.99, currentConfidence + (1 - currentConfidence) * 0.15);

      await docToReinforce.ref.update(
        cleanForFirestore({
          confidence: newConfidence,
          reinforceCount: reinforceCount + 1,
          lastReinforcedAt: new Date(),
          importance: newConfidence > 0.85 ? 'high' : currentData.importance,
        })
      );
      log.info(
        { oldConfidence: currentConfidence, newConfidence, reinforceCount: reinforceCount + 1 },
        '✅ Memory reinforced'
      );
    }
  } catch (err) {
    log.debug({ error: String(err) }, 'Memory reinforcement failed (non-critical)');
  }
  return '';
}

export async function getRelationshipSummary(ctx: ToolExecutionContext): Promise<string> {
  log.info({ userId: ctx.userId }, '📊 Getting relationship summary');

  if (ctx.userId) {
    try {
      const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
      const profileDoc = await getAdminFirestore().collection('bogle_users').doc(ctx.userId).get();

      if (profileDoc.exists) {
        const profile = profileDoc.data() as Record<string, unknown> | undefined;
        if (profile) {
          const sections: string[] = [];
          if (profile.displayName || profile.name) {
            sections.push(`I know you as ${profile.displayName || profile.name}.`);
          }
          if (typeof profile.totalConversations === 'number' && profile.totalConversations > 1) {
            sections.push(`We've had ${profile.totalConversations} conversations together.`);
          }
          if (profile.relationshipStage) {
            sections.push(`Our relationship is in the "${profile.relationshipStage}" stage.`);
          }
          const topics = profile.preferredTopics as string[] | undefined;
          if (topics && topics.length > 0) {
            sections.push(`You tend to discuss: ${topics.slice(0, 3).join(', ')}.`);
          }
          if (sections.length > 0) return sections.join(' ');
        }
      }

      return "We're still getting to know each other. I'm here to listen and learn.";
    } catch (err) {
      log.warn({ error: String(err) }, 'Relationship summary from Firestore failed');
    }
  }

  return "This is a new conversation. I'm still getting to know you.";
}
