/**
 * STM → Firestore Promotion Service
 *
 * Promotes important entities from L1 (STM Buffer) to L2 (Firestore)
 * at session end or when entities reach importance threshold.
 *
 * This ensures:
 * - Frequently mentioned entities persist beyond session
 * - Important emotional moments are captured
 * - Conversation patterns inform future context
 *
 * @module memory/dynamic/stm-promotion
 */

import { deepRemoveUndefined, getFirestoreDb } from '../../utils/firestore-utils.js';
import { emitInfraEvent } from '../../utils/infra-events.js';
import { createLogger } from '../../utils/safe-logger.js';
import { credentialInText } from '../credential-shapes.js';
import { isForgottenPassage } from '../domain/forgotten.js';
import { extractHumanSignals } from '../human-signal-extractor.js';
import { persistHumanSignals } from '../human-signal-persistence.js';
import { forgottenTopicsOrNull } from '../recall/forget.js';
import { endProactiveCall } from '../recall/proactive-budget.js';
import { credentialCategory } from '../spoken-credential.js';
import {
  cleanupSession,
  getEmotionalTrajectory,
  getFrequentEntities,
  getRecentTopics,
  getSTMBuffer,
  getVoiceEmotionTrajectory,
  type EntityFrequency,
  type TurnMemory,
  type VoiceEmotionSnapshot,
} from './stm-buffer.js';

const log = createLogger({ module: 'STMPromotion' });

interface PromotionConfig {
  /** Minimum mention count to promote an entity */
  minMentionCount: number;
  /** Minimum importance to promote (based on emotional intensity) */
  minImportanceScore: number;
  /** Maximum entities to promote per session */
  maxEntitiesPerSession: number;
  /** Whether to promote emotional trajectory */
  promoteEmotionalTrajectory: boolean;
  /** Whether to promote topic patterns */
  promoteTopicPatterns: boolean;
}

const DEFAULT_CONFIG: PromotionConfig = {
  minMentionCount: 1,
  minImportanceScore: 0.3,
  maxEntitiesPerSession: 15,
  promoteEmotionalTrajectory: true,
  promoteTopicPatterns: true,
};

let config = { ...DEFAULT_CONFIG };
const promotionInProgress = new Map<string, Promise<PromotionResult>>();

export function configurePromotion(newConfig: Partial<PromotionConfig>): void {
  config = { ...config, ...newConfig };
}

interface PromotedEntity {
  name: string;
  type: string;
  mentionCount: number;
  importance: number;
  lastContext: string;
  sessionId: string;
  promotedAt: string;
}

interface PromotedEmotionalArc {
  sessionId: string;
  trajectory: Array<{
    turnNumber: number;
    dominantEmotion: string;
    intensity: string;
    voiceEmotion?: VoiceEmotionSnapshot;
  }>;
  overallShift: 'positive' | 'negative' | 'neutral' | 'volatile';
  voiceTrajectory?: 'positive' | 'negative' | 'neutral' | 'volatile';
  promotedAt: string;
}

interface PromotedTopicPattern {
  sessionId: string;
  topics: string[];
  transitions: string[];
  dominantTopic: string;
  promotedAt: string;
}

interface PromotionResult {
  entitiesPromoted: number;
  emotionalArcPromoted: boolean;
  topicPatternPromoted: boolean;
  sessionCleaned: boolean;
}

function calculateEntityImportance(entity: EntityFrequency, turns: TurnMemory[]): number {
  let importance = 0;

  // Base importance from mention count
  importance += Math.min(entity.mentionCount / 5, 0.4); // Max 0.4 from mentions

  // Check if mentioned with high emotions
  for (const turn of turns) {
    const mentionedInTurn = turn.entities.some(
      (e) => e.name.toLowerCase() === entity.name.toLowerCase()
    );
    if (mentionedInTurn) {
      const hasHighEmotion = turn.emotions.some((e) => e.intensity === 'high');
      if (hasHighEmotion) {
        importance += 0.2;
        break; // Only add once
      }
    }
  }

  // Check if mentioned in recent turns (recency bonus)
  const recentTurns = turns.slice(-3);
  const mentionedRecently = recentTurns.some((turn) =>
    turn.entities.some((e) => e.name.toLowerCase() === entity.name.toLowerCase())
  );
  if (mentionedRecently) {
    importance += 0.2;
  }

  return Math.min(importance, 1.0);
}

type Valence = 'positive' | 'negative' | 'neutral';

function summarizeValences(valences: readonly Valence[]): 'positive' | 'negative' | 'neutral' | 'volatile' {
  let positiveCount = 0;
  let negativeCount = 0;
  let shifts = 0;
  let lastValence: Valence = 'neutral';
  for (const current of valences) {
    if (current === 'positive') positiveCount++;
    else if (current === 'negative') negativeCount++;
    if (lastValence !== 'neutral' && current !== 'neutral' && lastValence !== current) shifts++;
    if (current !== 'neutral') lastValence = current;
  }
  if (shifts >= 3) return 'volatile';
  if (positiveCount + negativeCount === 0) return 'neutral';
  if (positiveCount > negativeCount * 1.5) return 'positive';
  if (negativeCount > positiveCount * 1.5) return 'negative';
  return 'neutral';
}

const POSITIVE_EMOTIONS = new Set(['happy', 'excited', 'grateful', 'relieved', 'hopeful', 'positive']);
const NEGATIVE_EMOTIONS = new Set(['sad', 'angry', 'anxious', 'stressed', 'frustrated', 'negative', 'fear']);

function calculateOverallEmotionalShift(
  trajectory: Array<Array<{ emotion: string; intensity: string }>>
): 'positive' | 'negative' | 'neutral' | 'volatile' {
  if (trajectory.length < 2) return 'neutral';
  const valences: Valence[] = [];
  for (const turnEmotions of trajectory) {
    const dominant = turnEmotions[0];
    if (!dominant) continue;
    valences.push(
      POSITIVE_EMOTIONS.has(dominant.emotion)
        ? 'positive'
        : NEGATIVE_EMOTIONS.has(dominant.emotion)
          ? 'negative'
          : 'neutral'
    );
  }
  return summarizeValences(valences);
}

function calculateVoiceTrajectoryShift(
  voiceTrajectory: Array<VoiceEmotionSnapshot & { turnNumber: number }>
): 'positive' | 'negative' | 'neutral' | 'volatile' {
  if (voiceTrajectory.length < 2) return 'neutral';
  return summarizeValences(
    voiceTrajectory.map((s) => (s.valence > 0.2 ? 'positive' : s.valence < -0.2 ? 'negative' : 'neutral'))
  );
}

/**
 * Promote important data from STM to Firestore at session end
 *
 * @param sessionId - The session to promote
 * @param userId - User ID for storage
 * @param options - Optional overrides for promotion behavior
 */
export async function promoteSessionToFirestore(
  sessionId: string,
  userId: string,
  options?: Partial<PromotionConfig>
): Promise<PromotionResult> {
  // Check if promotion is already in progress for this session
  const existing = promotionInProgress.get(sessionId);
  if (existing) {
    log.debug(
      { sessionId, userId },
      '🧠 [MEMORY-AUDIT] Promotion already in progress, awaiting existing'
    );
    return existing;
  }

  // Start promotion and track it
  const promotionPromise = doPromoteSessionToFirestore(sessionId, userId, options);
  promotionInProgress.set(sessionId, promotionPromise);

  try {
    return await promotionPromise;
  } finally {
    // Clean up tracking after completion
    promotionInProgress.delete(sessionId);
  }
}

/**
 * Internal promotion logic - separated to allow proper lock tracking
 */
async function doPromoteSessionToFirestore(
  sessionId: string,
  userId: string,
  options?: Partial<PromotionConfig>
): Promise<PromotionResult> {
  // 🧠 MEMORY AUDIT: Log promotion attempt
  log.info({ sessionId, userId }, '🧠 [MEMORY-AUDIT] promoteSessionToFirestore START');

  const activeConfig = { ...config, ...options };
  const result: PromotionResult = {
    entitiesPromoted: 0,
    emotionalArcPromoted: false,
    topicPatternPromoted: false,
    sessionCleaned: false,
  };

  const db = getFirestoreDb();
  if (!db) {
    log.warn(
      { sessionId, userId, fallbackReason: 'Firestore unavailable' },
      '🧠 [MEMORY-AUDIT] Firestore not available, skipping promotion'
    );
    // Emit event for observability (services layer can subscribe)
    emitInfraEvent('firestore:fallback', {
      service: 'stm-promotion',
      reason: 'Firestore unavailable',
    });
    return result;
  }

  const buffer = getSTMBuffer(sessionId, userId);
  if (!buffer || buffer.turns.length === 0) {
    log.info(
      { sessionId, userId, bufferExists: !!buffer },
      '🧠 [MEMORY-AUDIT] No STM data to promote (empty buffer)'
    );
    return result;
  }

  // 🧠 MEMORY AUDIT: Log buffer state before promotion
  log.info(
    {
      sessionId,
      userId,
      turnCount: buffer.turns.length,
      entityCount: buffer.entityFrequency.size,
      topicCount: buffer.topicHistory.length,
    },
    '🧠 [MEMORY-AUDIT] STM buffer state before promotion'
  );

  const timestamp = new Date().toISOString();
  const batch = db.batch();

  try {
    // 1. Promote frequent entities
    const frequentEntities = getFrequentEntities(sessionId);

    // 🧠 MEMORY AUDIT: Log all entities found in STM
    log.info(
      {
        sessionId,
        userId,
        frequentEntitiesCount: frequentEntities.length,
        entities: frequentEntities.map((e) => ({ name: e.name, count: e.mentionCount })),
        config: {
          minMentionCount: activeConfig.minMentionCount,
          minImportanceScore: activeConfig.minImportanceScore,
        },
      },
      '🧠 [MEMORY-AUDIT] Checking entities for promotion'
    );

    const entitiesToPromote: PromotedEntity[] = [];

    for (const entity of frequentEntities) {
      if (entitiesToPromote.length >= activeConfig.maxEntitiesPerSession) break;

      const importance = calculateEntityImportance(entity, buffer.turns);

      // 🧠 MEMORY AUDIT: Log each entity evaluation
      log.debug(
        {
          entity: entity.name,
          mentionCount: entity.mentionCount,
          importance,
          minCount: activeConfig.minMentionCount,
          minImportance: activeConfig.minImportanceScore,
        },
        '🧠 [MEMORY-AUDIT] Evaluating entity for promotion'
      );

      if (
        entity.mentionCount >= activeConfig.minMentionCount ||
        importance >= activeConfig.minImportanceScore
      ) {
        // Find last context for this entity
        let lastContext = '';
        for (let i = buffer.turns.length - 1; i >= 0; i--) {
          const turn = buffer.turns[i];
          const entityMention = turn.entities.find(
            (e) => e.name.toLowerCase() === entity.name.toLowerCase()
          );
          if (entityMention && entityMention.context) {
            lastContext = entityMention.context;
            break;
          }
        }

        entitiesToPromote.push({
          name: entity.name,
          type: entity.type || 'person',
          mentionCount: entity.mentionCount,
          importance,
          lastContext,
          sessionId,
          promotedAt: timestamp,
        });
      }
    }

    // Every write strips undefined: one undefined field (e.g. voiceTrajectory) fails the batch.
    for (const entity of entitiesToPromote) {
      const ref = db.collection('bogle_users').doc(userId).collection('promoted_entities').doc();
      batch.set(ref, deepRemoveUndefined(entity));
    }
    result.entitiesPromoted = entitiesToPromote.length;

    // 2. Promote emotional trajectory (text + voice)
    if (activeConfig.promoteEmotionalTrajectory) {
      const trajectory = getEmotionalTrajectory(sessionId);
      const voiceTrajectory = getVoiceEmotionTrajectory(sessionId);
      if (trajectory.length >= 3) {
        const voiceByTurn = new Map(voiceTrajectory.map((v) => [v.turnNumber, v]));
        const emotionalArc: PromotedEmotionalArc = {
          sessionId,
          trajectory: trajectory.map((emotions, i) => {
            const turnNum = i + 1;
            const voice = voiceByTurn.get(turnNum);
            return {
              turnNumber: turnNum,
              dominantEmotion: emotions[0]?.emotion || 'neutral',
              intensity: emotions[0]?.intensity || 'low',
              ...(voice && {
                voiceEmotion: {
                  primary: voice.primary,
                  confidence: voice.confidence,
                  stressLevel: voice.stressLevel,
                  valence: voice.valence,
                  arousal: voice.arousal,
                },
              }),
            };
          }),
          overallShift: calculateOverallEmotionalShift(trajectory),
          voiceTrajectory:
            voiceTrajectory.length >= 2
              ? calculateVoiceTrajectoryShift(voiceTrajectory)
              : undefined,
          promotedAt: timestamp,
        };

        const arcRef = db
          .collection('bogle_users')
          .doc(userId)
          .collection('emotional_arcs')
          .doc(sessionId);
        batch.set(arcRef, deepRemoveUndefined(emotionalArc));
        result.emotionalArcPromoted = true;
      }
    }

    // 3. Promote topic patterns
    if (activeConfig.promoteTopicPatterns) {
      const topics = getRecentTopics(sessionId);
      if (topics.length >= 2) {
        // Calculate topic transitions
        const transitions: string[] = [];
        for (let i = 1; i < topics.length && i < 5; i++) {
          transitions.push(`${topics[i]} → ${topics[i - 1]}`);
        }

        const topicPattern: PromotedTopicPattern = {
          sessionId,
          topics: topics.slice(0, 10),
          transitions,
          dominantTopic: topics[0] || 'general',
          promotedAt: timestamp,
        };

        const topicRef = db
          .collection('bogle_users')
          .doc(userId)
          .collection('topic_patterns')
          .doc(sessionId);
        batch.set(topicRef, deepRemoveUndefined(topicPattern));
        result.topicPatternPromoted = true;
      }
    }

    // Commit all writes
    await batch.commit();

    log.info(
      {
        sessionId,
        userId,
        entitiesPromoted: result.entitiesPromoted,
        emotionalArcPromoted: result.emotionalArcPromoted,
        topicPatternPromoted: result.topicPatternPromoted,
      },
      '📤 Promoted STM to Firestore'
    );

    // Emit success event for observability
    emitInfraEvent('memory:promotion', {
      userId,
      entitiesPromoted: result.entitiesPromoted,
      sessionId,
    });
    emitInfraEvent('firestore:success', { service: 'stm-promotion' });

    // 4. Cleanup STM after successful promotion
    cleanupSession(sessionId);
    result.sessionCleaned = true;

    return result;
  } catch (error) {
    log.error({ error: String(error), sessionId, userId }, 'Failed to promote STM to Firestore');
    return result;
  }
}

/**
 * Extract and persist human signals while STM buffer still has turns.
 * MUST run before cleanupSession — otherwise getSTMBuffer returns empty.
 */
async function extractAndPersistHumanSignals(sessionId: string, userId: string): Promise<void> {
  try {
    const buffer = getSTMBuffer(sessionId, userId);
    if (!buffer || buffer.turns.length === 0) {
      return;
    }

    const turns = buffer.turns.map((turn) => ({
      role: 'user' as const,
      content: turn.transcript || '',
      timestamp: new Date(turn.timestamp),
    }));

    const personaId = buffer.turns[0]?.personaId || 'ferni';
    const signals = extractHumanSignals(turns, {
      userId,
      personaId,
    });

    const signalCount = [
      signals.importantDates,
      signals.values,
      signals.dreams,
      signals.fears,
      signals.growthMarkers,
      signals.challenges,
      signals.comfortPatterns,
      signals.stressTriggers,
      signals.avoidances,
      signals.insideJokes,
    ].reduce((sum, arr) => sum + arr.length, 0);

    if (signalCount > 0) {
      const persistResult = await persistHumanSignals(userId, signals, { sessionId });
      log.info(
        { sessionId, userId, signalCount, persisted: persistResult.persisted, success: persistResult.success },
        '💾 [BTH] Human signals extracted and persisted'
      );
    } else {
      log.debug({ sessionId, userId }, '🧠 [BTH] No human signals detected in session');
    }
  } catch (humanSignalErr) {
    log.error(
      { sessionId, userId, error: String(humanSignalErr) },
      '❌ [BTH] Failed to extract/persist human signals'
    );
  }
}

export type ForgottenFilter = (text: string) => boolean;

export interface BridgeCrossPersonaDeps {
  /**
   * Returns a predicate matching forgotten text, or null when unreadable.
   * Returning null or throwing fails closed: nothing is bridged.
   */
  forgottenFilter?: (userId: string) => Promise<ForgottenFilter | null>;
}

/**
 * True when free text contains a spoken credential (SSN, card number,
 * password, PIN, access code, API key, security answer, etc.).
 */
export function containsSpokenCredential(text: string, key = 'context'): boolean {
  if (!text.trim()) return false;
  return credentialCategory(key, text) !== null || credentialInText(text) !== null;
}

async function defaultForgottenFilter(userId: string): Promise<ForgottenFilter | null> {
  const topics = await forgottenTopicsOrNull(userId);
  return topics === null ? null : (text: string) => isForgottenPassage(text, topics);
}

/** Fail closed if a forgotten-topic predicate throws on an entity. */
function matchesForgottenSafe(
  check: ForgottenFilter,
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

    let isForgottenText: ForgottenFilter | null;
    try {
      const loadFilter = deps?.forgottenFilter ?? defaultForgottenFilter;
      isForgottenText = await loadFilter(userId);
    } catch (error) {
      log.warn(
        { sessionId, userId: userId.slice(0, 8), error: error instanceof Error ? error.name : 'unknown' },
        'Cross-persona bridge skipped: forgotten filter failed'
      );
      return;
    }
    if (!isForgottenText) {
      log.warn(
        { sessionId, userId: userId.slice(0, 8) },
        'Cross-persona bridge skipped: forgotten topics unreadable'
      );
      return;
    }

    const { storeMemory, PERSONA_MEMORY_INTERESTS } =
      await import('../cross-persona/shared-memory-api.js');
    const buffer = getSTMBuffer(sessionId, userId);
    const personaId = (buffer?.turns[0]?.personaId || 'ferni') as
      | 'ferni'
      | 'peter'
      | 'maya'
      | 'jordan'
      | 'alex'
      | 'nayan';

    let sharedCount = 0;
    let droppedForgotten = 0;
    let droppedCredentials = 0;
    for (const entity of candidates) {
      const contexts = entity.contexts.slice(0, 2);
      const content = `${entity.name} (${entity.type}): mentioned ${entity.mentionCount}x. ${contexts.join('; ')}`;
      if (matchesForgottenSafe(isForgottenText, entity.name, contexts, content)) {
        droppedForgotten++;
        continue;
      }
      if (
        containsSpokenCredential(entity.name) ||
        contexts.some((c) => containsSpokenCredential(c, entity.name)) ||
        containsSpokenCredential(content, entity.name)
      ) {
        droppedCredentials++;
        continue;
      }
      const category = entity.type === 'person' ? ('entity' as const) : ('fact' as const);
      const relevantPersonas = Object.entries(PERSONA_MEMORY_INTERESTS)
        .filter(([, interests]) => interests.includes(category))
        .map(([id]) => id) as (typeof personaId)[];

      await storeMemory({
        userId,
        content,
        category,
        capturedBy: personaId,
        emotionalWeight: Math.min(entity.mentionCount / 10, 1),
        confidence: 0.8,
        relevantToPersonas: relevantPersonas,
      });
      sharedCount++;
    }

    if (droppedForgotten > 0 || droppedCredentials > 0) {
      log.info(
        { sessionId, userId: userId.slice(0, 8), droppedForgotten, droppedCredentials },
        'Cross-persona bridge filtered sensitive entities'
      );
    }
    if (sharedCount > 0) {
      log.info(
        { sessionId, userId: userId.slice(0, 8), sharedCount, personaId },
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

/**
 * Session end, from the cleanup handlers. Order is critical: buffer-dependent work BEFORE
 * promoteSessionToFirestore (which calls cleanupSession and wipes STM).
 */
export async function onSessionEnd(
  sessionId: string,
  userId: string,
  deps?: BridgeCrossPersonaDeps
): Promise<void> {
  endProactiveCall(sessionId); // PROACTIVE_BUDGET: the call's proactive slot ends with it
  log.info({ sessionId, userId: userId.slice(0, 8) }, 'onSessionEnd called');
  await extractAndPersistHumanSignals(sessionId, userId);
  await bridgeCrossPersonaEntities(sessionId, userId, deps);
  const result = await promoteSessionToFirestore(sessionId, userId);
  log.info({ sessionId, userId: userId.slice(0, 8), ...result }, 'onSessionEnd COMPLETE');
}

export type { PromotedEmotionalArc, PromotedEntity, PromotedTopicPattern, PromotionConfig, PromotionResult };
