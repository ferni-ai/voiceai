/**
 * Cross-persona STM entity bridge with fail-closed forgotten-topic and
 * spoken-credential guards.
 *
 * Extracted from stm-promotion.ts to keep promotion modules focused and
 * under the 500-line file-size ratchet while routing all forgotten checks
 * through `memory/domain/forgotten.ts`.
 *
 * @module memory/dynamic/cross-persona-bridge
 */

import { createLogger } from '../../utils/safe-logger.js';
import { credentialInText } from '../credential-shapes.js';
import { isForgottenPassage } from '../domain/forgotten.js';
import { forgottenTopicsOrNull } from '../recall/forget.js';
import type { ForgottenCheck } from '../recall/forget-every-reader.js';
import { credentialCategory } from '../spoken-credential.js';
import { getFrequentEntities, getSTMBuffer } from './stm-buffer.js';

const log = createLogger({ module: 'CrossPersonaBridge' });

type BridgePersonaId = 'ferni' | 'peter' | 'maya' | 'jordan' | 'alex' | 'nayan';

export interface BridgeCrossPersonaDeps {
  /**
   * Returns a predicate matching forgotten text, or null when unreadable.
   * Returning null or throwing fails closed: nothing is bridged.
   */
  forgottenFilter?: (userId: string) => Promise<ForgottenCheck | null>;
}

function containsSpokenCredential(text: string, key = 'context'): boolean {
  if (!text.trim()) return false;
  return credentialCategory(key, text) !== null || credentialInText(text) !== null;
}

function hasEntityCredential(name: string, contexts: readonly string[], content: string): boolean {
  return (
    containsSpokenCredential(name) ||
    contexts.some((c) => containsSpokenCredential(c, name)) ||
    containsSpokenCredential(content, name)
  );
}

/** Fail closed if a forgotten-topic predicate throws on an entity. */
function entityMatchesBlockedTopic(
  check: ForgottenCheck,
  name: string,
  contexts: readonly string[],
  content: string
): boolean {
  try {
    return check(name) || contexts.some((c) => check(c)) || check(content);
  } catch {
    return true;
  }
}

async function loadTopicCheck(
  sessionId: string,
  userId: string,
  deps?: BridgeCrossPersonaDeps
): Promise<ForgottenCheck | null> {
  let check: ForgottenCheck | null;
  try {
    if (deps?.forgottenFilter) {
      check = await deps.forgottenFilter(userId);
    } else {
      const topics = await forgottenTopicsOrNull(userId);
      check = topics === null ? null : (text: string) => isForgottenPassage(text, topics);
    }
  } catch (error) {
    log.warn(
      {
        sessionId,
        userId: userId.slice(0, 8),
        error: error instanceof Error ? error.name : 'unknown',
      },
      'Cross-persona bridge skipped: forgotten filter failed'
    );
    return null;
  }
  if (!check) {
    log.warn(
      { sessionId, userId: userId.slice(0, 8) },
      'Cross-persona bridge skipped: forgotten topics unreadable'
    );
    return null;
  }
  return check;
}

/**
 * Bridge frequent STM entities into shared cross-persona memory.
 * MUST run before cleanupSession — needs getSTMBuffer / getFrequentEntities.
 * Fails closed if forgotten topics cannot be read or the filter throws, and
 * blocks spoken credentials (SSN, cards, passwords, PINs, codes, keys).
 */
export async function bridgeCrossPersonaEntities(
  sessionId: string,
  userId: string,
  deps?: BridgeCrossPersonaDeps
): Promise<void> {
  try {
    const frequentEntities = getFrequentEntities(sessionId, 10);
    const candidates = frequentEntities.filter((e) => e.mentionCount >= 2);
    if (candidates.length === 0) return;

    const blockedTopic = await loadTopicCheck(sessionId, userId, deps);
    if (!blockedTopic) return;

    const { storeMemory, PERSONA_MEMORY_INTERESTS } =
      await import('../cross-persona/shared-memory-api.js');
    const buffer = getSTMBuffer(sessionId, userId);
    const rawPersona = buffer?.turns[0]?.personaId;
    const personaId = (rawPersona ? rawPersona : 'ferni') as BridgePersonaId;

    let droppedForgotten = 0;
    let droppedCredentials = 0;
    const writes: Array<Promise<unknown>> = [];

    for (const entity of candidates) {
      const contexts = entity.contexts.slice(0, 2);
      const content = `${entity.name} (${entity.type}): mentioned ${entity.mentionCount}x. ${contexts.join('; ')}`;
      if (entityMatchesBlockedTopic(blockedTopic, entity.name, contexts, content)) {
        droppedForgotten++;
        continue;
      }
      if (hasEntityCredential(entity.name, contexts, content)) {
        droppedCredentials++;
        continue;
      }
      const category = entity.type === 'person' ? ('entity' as const) : ('fact' as const);
      const relevantPersonas = Object.entries(PERSONA_MEMORY_INTERESTS)
        .filter(([, interests]) => interests.includes(category))
        .map(([id]) => id) as BridgePersonaId[];

      writes.push(
        storeMemory({
          userId,
          content,
          category,
          capturedBy: personaId,
          emotionalWeight: Math.min(entity.mentionCount / 10, 1),
          confidence: 0.8,
          relevantToPersonas: relevantPersonas,
        })
      );
    }

    await Promise.all(writes);

    if (droppedForgotten > 0 || droppedCredentials > 0) {
      log.info(
        { sessionId, userId: userId.slice(0, 8), droppedForgotten, droppedCredentials },
        'Cross-persona bridge filtered sensitive entities'
      );
    }
    if (writes.length > 0) {
      log.info(
        { sessionId, userId: userId.slice(0, 8), sharedCount: writes.length, personaId },
        'Bridged promoted entities to shared memory'
      );
    }
  } catch (crossPersonaErr) {
    log.warn(
      {
        sessionId,
        userId: userId.slice(0, 8),
        error: crossPersonaErr instanceof Error ? crossPersonaErr.name : 'unknown',
      },
      'Cross-persona memory bridge failed (non-critical)'
    );
  }
}
