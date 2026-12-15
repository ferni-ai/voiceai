/**
 * Knowledge Graph Facade Singleton
 *
 * Split from knowledge-graph/index.ts so integration.ts can access
 * getKnowledgeGraph() without importing the parent barrel.
 *
 * @module memory/knowledge-graph/facade
 */

import { captureTurn, isKnowledgeCaptureReady, executeNaturalQuery } from './services/index.js';
import type { EntityResolver } from '../entity-store/entity-resolver.js';
import type { UnifiedQueryEngine } from './services/natural-language-query.js';
import type { Entity } from './types.js';

/**
 * Knowledge Graph - unified facade for the knowledge graph system
 */
export interface KnowledgeGraph {
  /** Entity resolver for person mentions */
  entityResolver: EntityResolver;
  /** Query engine for natural language queries */
  queryEngine: UnifiedQueryEngine;
  /** Capture knowledge from conversation turns */
  captureTurn: typeof captureTurn;
  /** Execute natural language queries */
  executeQuery: typeof executeNaturalQuery;
  /** Check if knowledge graph is ready */
  isReady: () => boolean;
  /** Resolve a mention to an entity */
  resolveMention: (userId: string, mention: unknown, context?: unknown) => Promise<Entity>;
  /** Add a fact about an entity */
  addFact: (userId: string, entityId: string, fact: unknown, context?: unknown) => Promise<void>;
  /** Record a mention of an entity */
  recordMention: (
    userId: string,
    entityId: string,
    mention: unknown,
    context?: unknown
  ) => Promise<void>;
}

let knowledgeGraphInstance: KnowledgeGraph | null = null;

/**
 * Get the knowledge graph singleton
 */
export function getKnowledgeGraph(): KnowledgeGraph {
  if (!knowledgeGraphInstance) {
    // Lazy import to avoid circular dependencies
    const { getEntityResolver: getResolver } = require('../entity-store/entity-resolver.js');
    const { getUnifiedQueryEngine: getEngine } = require('./services/natural-language-query.js');

    const resolver = getResolver();

    knowledgeGraphInstance = {
      entityResolver: resolver,
      queryEngine: getEngine(),
      captureTurn,
      executeQuery: executeNaturalQuery,
      isReady: () => isKnowledgeCaptureReady(),

      resolveMention: async (
        userId: string,
        mention: unknown,
        context?: unknown
      ): Promise<Entity> => {
        if (resolver && typeof resolver.resolveMention === 'function') {
          const resolved = await resolver.resolveMention(userId, mention);
          if (resolved) {
            return resolved as Entity;
          }
        }

        const input = mention as { name?: string; text?: string; relationship?: string };
        const result = await resolver.resolvePerson(userId, {
          name: input.name || input.text,
          relationship: input.relationship,
          context:
            typeof context === 'object' && context !== null ? JSON.stringify(context) : undefined,
        });

        return result.entity as Entity;
      },

      addFact: async (userId: string, entityId: string, fact: unknown, context?: unknown) => {
        const { createMention } = await import('../entity-store/storage.js');

        const factObj = fact as {
          type?: string;
          key?: string;
          value?: string;
          content?: string;
          confidence?: number;
        };

        await createMention(userId, {
          entityId,
          userId,
          timestamp: new Date(),
          sessionId: (context as { sessionId?: string })?.sessionId || 'unknown',
          personaId: (context as { personaId?: string })?.personaId || 'ferni',
          transcript: factObj.content || factObj.value || '',
          topics: [],
          sentiment: 0,
          emotionalIntensity: 0,
          mentionType: 'reference',
          facts: [
            {
              type:
                (factObj.type as 'attribute' | 'event' | 'relationship' | 'state') || 'attribute',
              key: factObj.key || 'fact',
              value: factObj.value || factObj.content || '',
              confidence: factObj.confidence ?? 0.8,
            },
          ],
        });

        const { updateEntity } = await import('../entity-store/storage.js');
        await updateEntity(userId, entityId, {
          lastSeen: new Date(),
          updatedAt: new Date(),
        });
      },

      recordMention: async (
        userId: string,
        entityId: string,
        mention: unknown,
        context?: unknown
      ) => {
        const { createMention, updateEntity } = await import('../entity-store/storage.js');

        const mentionObj = mention as {
          text?: string;
          snippet?: string;
          context?: string;
          sessionId?: string;
          personaId?: string;
          emotionalWeight?: number;
          sentiment?: number;
        };

        const contextObj = context as
          | {
              sessionId?: string;
              personaId?: string;
              turnNumber?: number;
              topics?: string[];
            }
          | undefined;

        await createMention(userId, {
          entityId,
          userId,
          timestamp: new Date(),
          sessionId: mentionObj.sessionId || contextObj?.sessionId || 'unknown',
          personaId: mentionObj.personaId || contextObj?.personaId || 'ferni',
          transcript: mentionObj.text || mentionObj.snippet || mentionObj.context || '',
          topics: contextObj?.topics || [],
          sentiment: mentionObj.sentiment ?? 0,
          emotionalIntensity: Math.abs(mentionObj.sentiment ?? 0),
          mentionType: 'reference',
          facts: [],
        });

        const { getEntity } = await import('../entity-store/storage.js');
        const entity = await getEntity(userId, entityId);
        if (entity) {
          await updateEntity(userId, entityId, {
            lastSeen: new Date(),
            mentionCount: (entity.mentionCount || 0) + 1,
            updatedAt: new Date(),
          });
        }
      },
    };
  }
  return knowledgeGraphInstance;
}
