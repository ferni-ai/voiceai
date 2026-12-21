/**
 * Per-user cognitive approach effectiveness tracker with debounced persistence.
 */

import { getLogger } from '../utils/safe-logger.js';
import type { ReasoningStyle } from './cognitive-types.js';
import type { UserCognitiveStyle } from './cognitive-style.js';

const log = getLogger();

interface CognitiveEffectiveness {
  approach: ReasoningStyle;
  context: string;
  userResponse: 'engaged' | 'neutral' | 'disengaged' | 'breakthrough';
  userCognitiveStyle: UserCognitiveStyle;
  timestamp: Date;
}

export interface CognitiveLearning {
  userId: string;
  personaId: string;
  effectiveApproaches: Map<ReasoningStyle, number>;
  userPreferredStyle: UserCognitiveStyle;
  breakthroughApproaches: ReasoningStyle[];
  ineffectiveApproaches: ReasoningStyle[];
  expertiseTopics: string[];
  noviceTopics: string[];
  totalInteractions: number;
}

class CognitiveLearningTracker {
  private learnings = new Map<string, CognitiveLearning>();
  private recentEffectiveness: CognitiveEffectiveness[] = [];
  private loadedUsers = new Set<string>();
  private pendingSaves = new Set<string>();
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;

  async ensureLoaded(userId: string, personaId: string): Promise<void> {
    const key = `${userId}_${personaId}`;
    if (this.loadedUsers.has(key)) return;

    try {
      const { loadCognitiveLearning, fromPersistedLearning } =
        await import('./cognitive-persistence.js');
      const persisted = await loadCognitiveLearning(userId, personaId);

      if (persisted) {
        const learning = fromPersistedLearning(persisted);
        this.learnings.set(key, { userId, personaId, ...learning });
        log.info(
          { userId, personaId, totalInteractions: learning.totalInteractions },
          '✅ Loaded cognitive learning from persistence'
        );
      }

      this.loadedUsers.add(key);
    } catch (error) {
      log.warn({ error, userId, personaId }, 'Failed to load cognitive learning, starting fresh');
      this.loadedUsers.add(key);
    }
  }

  private scheduleSave(userId: string, personaId: string): void {
    const key = `${userId}_${personaId}`;
    this.pendingSaves.add(key);

    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }

    this.saveTimeout = setTimeout(() => {
      void this.flushPendingSaves();
    }, 5000);
  }

  async flushPendingSaves(): Promise<void> {
    if (this.pendingSaves.size === 0) return;

    const { saveCognitiveLearning, toPersistableLearning } =
      await import('./cognitive-persistence.js');

    for (const key of this.pendingSaves) {
      const learning = this.learnings.get(key);
      if (learning) {
        try {
          const persistable = toPersistableLearning(learning.userId, learning.personaId, learning);
          await saveCognitiveLearning(persistable);
          log.debug({ key }, 'Saved cognitive learning to persistence');
        } catch (error) {
          log.error({ error, key }, 'Failed to save cognitive learning');
        }
      }
    }

    this.pendingSaves.clear();
  }

  recordApproachEffectiveness(
    userId: string,
    personaId: string,
    approach: ReasoningStyle,
    context: string,
    userResponse: CognitiveEffectiveness['userResponse'],
    userCognitiveStyle: UserCognitiveStyle
  ): void {
    this.recentEffectiveness.push({
      approach,
      context,
      userResponse,
      userCognitiveStyle,
      timestamp: new Date(),
    });
    if (this.recentEffectiveness.length > 100) {
      this.recentEffectiveness.shift();
    }

    const key = `${userId}_${personaId}`;
    let learning = this.learnings.get(key);

    if (!learning) {
      learning = {
        userId,
        personaId,
        effectiveApproaches: new Map(),
        userPreferredStyle: 'unknown',
        breakthroughApproaches: [],
        ineffectiveApproaches: [],
        expertiseTopics: [],
        noviceTopics: [],
        totalInteractions: 0,
      };
      this.learnings.set(key, learning);
    }

    learning.totalInteractions++;

    const currentScore = learning.effectiveApproaches.get(approach) || 0.5;
    const adjustment =
      userResponse === 'breakthrough'
        ? 0.3
        : userResponse === 'engaged'
          ? 0.1
          : userResponse === 'disengaged'
            ? -0.15
            : 0;

    learning.effectiveApproaches.set(approach, Math.max(0, Math.min(1, currentScore + adjustment)));

    if (userResponse === 'breakthrough' && !learning.breakthroughApproaches.includes(approach)) {
      learning.breakthroughApproaches.push(approach);
    }

    if (userResponse === 'disengaged') {
      const score = learning.effectiveApproaches.get(approach) || 0.5;
      if (score < 0.3 && !learning.ineffectiveApproaches.includes(approach)) {
        learning.ineffectiveApproaches.push(approach);
      }
    }

    if (userCognitiveStyle !== 'unknown') {
      learning.userPreferredStyle = userCognitiveStyle;
    }

    log.debug(
      {
        userId,
        personaId,
        approach,
        userResponse,
        newScore: learning.effectiveApproaches.get(approach),
      },
      'Cognitive approach effectiveness recorded'
    );

    this.scheduleSave(userId, personaId);
  }

  recordTopicExpertise(
    userId: string,
    personaId: string,
    topic: string,
    level: 'expert' | 'novice'
  ): void {
    const key = `${userId}_${personaId}`;
    const learning = this.learnings.get(key);
    if (!learning) return;

    if (level === 'expert' && !learning.expertiseTopics.includes(topic)) {
      learning.expertiseTopics.push(topic);
      learning.noviceTopics = learning.noviceTopics.filter((t) => t !== topic);
      this.scheduleSave(userId, personaId);
    } else if (level === 'novice' && !learning.noviceTopics.includes(topic)) {
      learning.noviceTopics.push(topic);
      this.scheduleSave(userId, personaId);
    }
  }

  getLearning(userId: string, personaId: string): CognitiveLearning | null {
    return this.learnings.get(`${userId}_${personaId}`) || null;
  }

  async getLearningAsync(userId: string, personaId: string): Promise<CognitiveLearning | null> {
    await this.ensureLoaded(userId, personaId);
    return this.learnings.get(`${userId}_${personaId}`) || null;
  }

  getRecommendedApproach(
    userId: string,
    personaId: string,
    defaultApproach: ReasoningStyle
  ): { approach: ReasoningStyle; confidence: number; reason: string } {
    const learning = this.learnings.get(`${userId}_${personaId}`);

    if (!learning || learning.totalInteractions < 3) {
      return {
        approach: defaultApproach,
        confidence: 0.5,
        reason: 'Using default - not enough data',
      };
    }

    let bestApproach = defaultApproach;
    let bestScore = learning.effectiveApproaches.get(defaultApproach) || 0.5;

    for (const [approach, score] of learning.effectiveApproaches) {
      if (score > bestScore) {
        bestApproach = approach;
        bestScore = score;
      }
    }

    if (learning.breakthroughApproaches.length > 0) {
      const recentBreakthrough =
        learning.breakthroughApproaches[learning.breakthroughApproaches.length - 1];
      const breakthroughScore = learning.effectiveApproaches.get(recentBreakthrough) || 0.5;
      if (breakthroughScore >= bestScore) {
        bestApproach = recentBreakthrough;
        bestScore = breakthroughScore;
      }
    }

    if (learning.ineffectiveApproaches.includes(bestApproach)) {
      bestApproach = defaultApproach;
      bestScore = 0.5;
    }

    const confidence = Math.min(1.0, 0.5 + learning.totalInteractions * 0.02);
    const reason =
      bestApproach === defaultApproach
        ? 'Using default approach'
        : `${bestApproach} has worked well with this user (score: ${bestScore.toFixed(2)})`;

    return { approach: bestApproach, confidence, reason };
  }

  exportLearnings(): Record<string, CognitiveLearning> {
    const result: Record<string, CognitiveLearning> = {};
    for (const [key, learning] of this.learnings) {
      result[key] = { ...learning, effectiveApproaches: new Map(learning.effectiveApproaches) };
    }
    return result;
  }

  importLearnings(
    data: Record<
      string,
      Omit<CognitiveLearning, 'effectiveApproaches'> & {
        effectiveApproaches: Record<string, number>;
      }
    >
  ): void {
    for (const [key, learning] of Object.entries(data)) {
      this.learnings.set(key, {
        ...learning,
        effectiveApproaches: new Map(Object.entries(learning.effectiveApproaches)) as Map<
          ReasoningStyle,
          number
        >,
      });
    }
  }
}

let cognitiveLearningTracker: CognitiveLearningTracker | null = null;

export function getCognitiveLearningTracker(): CognitiveLearningTracker {
  cognitiveLearningTracker ??= new CognitiveLearningTracker();
  return cognitiveLearningTracker;
}

export async function initializeCognitiveLearning(
  userId: string,
  personaId: string
): Promise<void> {
  await getCognitiveLearningTracker().ensureLoaded(userId, personaId);
}

export async function flushCognitiveLearning(): Promise<void> {
  await getCognitiveLearningTracker().flushPendingSaves();
}
