/**
 * Knowledge Graph Integration Layer
 *
 * Bridges the new knowledge graph with existing systems:
 * - Data capture pipeline (contacts, commitments)
 * - Existing superhuman services
 *
 * This enables gradual migration: existing systems continue to work,
 * while the knowledge graph accumulates richer data over time.
 *
 * @module memory/knowledge-graph/integration
 */

import { createLogger } from '../../utils/safe-logger.js';
import { getKnowledgeGraph } from './facade.js';
import type { Entity, MentionInput } from './types.js';

// Alias for backward compatibility
type EntityMention = MentionInput;

const log = createLogger({ module: 'KnowledgeGraphIntegration' });

// ============================================================================
// DATA CAPTURE INTEGRATION
// ============================================================================

/**
 * Process a captured contact into the knowledge graph.
 * Call this from the data capture pipeline after extracting a contact.
 */
export async function integrateContact(
  userId: string,
  contact: {
    name?: string;
    relationship?: string;
    phone?: string;
    email?: string;
  },
  context?: {
    sessionId?: string;
    turnNumber?: number;
    sourceText?: string;
  }
): Promise<Entity> {
  const kg = getKnowledgeGraph();

  // Build entity mention from contact
  const mention: EntityMention = {
    text: contact.name || contact.relationship || 'Contact',
    name: contact.name,
    relationship: contact.relationship,
    type: 'person',
    phone: contact.phone,
    email: contact.email,
  };

  // Resolve to entity (creates new or matches existing)
  const entity = await kg.resolveMention(userId, mention, {
    sessionId: context?.sessionId,
    turnNumber: context?.turnNumber,
    sourceText: context?.sourceText,
  });

  // Add facts from the contact data
  if (contact.phone) {
    await kg.addFact(userId, entity.id, `Phone number: ${contact.phone}`, {
      predicate: 'phone',
      value: contact.phone,
      sessionId: context?.sessionId,
      sourceText: context?.sourceText,
    });
  }

  if (contact.email) {
    await kg.addFact(userId, entity.id, `Email: ${contact.email}`, {
      predicate: 'email',
      value: contact.email,
      sessionId: context?.sessionId,
      sourceText: context?.sourceText,
    });
  }

  log.debug({ userId, entityId: entity.id }, 'Integrated contact into knowledge graph');

  return entity;
}
