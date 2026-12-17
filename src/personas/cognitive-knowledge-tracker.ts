/**
 * Per-user topic knowledge state tracker with debounced persistence.
 */

import { getLogger } from '../utils/safe-logger.js';

const log = getLogger();

interface UserKnowledgeState {
  userId: string;
  topicsExplained: Map<
    string,
    {
      firstExplained: Date;
      timesRevisited: number;
      understandingLevel: 'introduced' | 'learning' | 'comfortable' | 'expert';
      lastAssessedConfidence: number;
      personaWhoExplained: string;
    }
  >;
  skipExplanationFor: string[];
  confusionTopics: string[];
}

class KnowledgeStateTracker {
  private states = new Map<string, UserKnowledgeState>();
  private loadedUsers = new Set<string>();
  private pendingSaves = new Set<string>();
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;

  async ensureLoaded(userId: string): Promise<void> {
    if (this.loadedUsers.has(userId)) return;

    try {
      const { loadKnowledgeState, fromPersistedKnowledge } =
        await import('./cognitive-persistence.js');
      const persisted = await loadKnowledgeState(userId);

      if (persisted) {
        const state = fromPersistedKnowledge(persisted);
        this.states.set(userId, state);
        log.info(
          { userId, topicsCount: state.topicsExplained.size },
          '✅ Loaded knowledge state from persistence'
        );
      }

      this.loadedUsers.add(userId);
    } catch (error) {
      log.warn({ error, userId }, 'Failed to load knowledge state, starting fresh');
      this.loadedUsers.add(userId);
    }
  }

  private scheduleSave(userId: string): void {
    this.pendingSaves.add(userId);

    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }

    this.saveTimeout = setTimeout(() => {
      void this.flushPendingSaves();
    }, 5000);
  }

  async flushPendingSaves(): Promise<void> {
    if (this.pendingSaves.size === 0) return;

    const { saveKnowledgeState, toPersistableKnowledge } =
      await import('./cognitive-persistence.js');

    for (const userId of this.pendingSaves) {
      const state = this.states.get(userId);
      if (state) {
        try {
          const persistable = toPersistableKnowledge(userId, state);
          await saveKnowledgeState(persistable);
          log.debug({ userId }, 'Saved knowledge state to persistence');
        } catch (error) {
          log.error({ error, userId }, 'Failed to save knowledge state');
        }
      }
    }

    this.pendingSaves.clear();
  }

  recordExplanation(
    userId: string,
    topic: string,
    personaId: string,
    userResponse: 'understood' | 'confused' | 'already_knew' | 'asked_more'
  ): void {
    let state = this.states.get(userId);
    if (!state) {
      state = {
        userId,
        topicsExplained: new Map(),
        skipExplanationFor: [],
        confusionTopics: [],
      };
      this.states.set(userId, state);
    }

    const existing = state.topicsExplained.get(topic);

    if (userResponse === 'already_knew') {
      if (!state.skipExplanationFor.includes(topic)) {
        state.skipExplanationFor.push(topic);
      }
      if (!existing) {
        state.topicsExplained.set(topic, {
          firstExplained: new Date(),
          timesRevisited: 0,
          understandingLevel: 'expert',
          lastAssessedConfidence: 1.0,
          personaWhoExplained: personaId,
        });
      }
      this.scheduleSave(userId);
      return;
    }

    if (existing) {
      existing.timesRevisited++;

      if (userResponse === 'understood') {
        if (existing.understandingLevel === 'introduced') {
          existing.understandingLevel = 'learning';
        } else if (existing.understandingLevel === 'learning' && existing.timesRevisited >= 2) {
          existing.understandingLevel = 'comfortable';
        }
        existing.lastAssessedConfidence = Math.min(1.0, existing.lastAssessedConfidence + 0.2);
      } else if (userResponse === 'confused') {
        if (!state.confusionTopics.includes(topic)) {
          state.confusionTopics.push(topic);
        }
        existing.lastAssessedConfidence = Math.max(0, existing.lastAssessedConfidence - 0.3);
      } else if (userResponse === 'asked_more') {
        existing.lastAssessedConfidence = Math.min(1.0, existing.lastAssessedConfidence + 0.1);
      }
    } else {
      state.topicsExplained.set(topic, {
        firstExplained: new Date(),
        timesRevisited: 0,
        understandingLevel: 'introduced',
        lastAssessedConfidence: userResponse === 'understood' ? 0.6 : 0.3,
        personaWhoExplained: personaId,
      });

      if (userResponse === 'confused') {
        state.confusionTopics.push(topic);
      }
    }

    this.scheduleSave(userId);
  }

  getExplanationGuidance(
    userId: string,
    topic: string
  ): {
    shouldExplain: boolean;
    depth: 'skip' | 'brief_reminder' | 'moderate' | 'full';
    note: string;
  } {
    const state = this.states.get(userId);

    if (!state) {
      return {
        shouldExplain: true,
        depth: 'moderate',
        note: 'First time discussing with this user.',
      };
    }

    if (state.skipExplanationFor.includes(topic)) {
      return {
        shouldExplain: false,
        depth: 'skip',
        note: `User already knows about ${topic} - skip the basics.`,
      };
    }

    const topicState = state.topicsExplained.get(topic);
    if (!topicState) {
      return { shouldExplain: true, depth: 'moderate', note: `New topic for this user.` };
    }

    switch (topicState.understandingLevel) {
      case 'expert':
        return { shouldExplain: false, depth: 'skip', note: `User is comfortable with ${topic}.` };
      case 'comfortable':
        return {
          shouldExplain: true,
          depth: 'brief_reminder',
          note: `User knows ${topic} - just a quick reference.`,
        };
      case 'learning':
        return {
          shouldExplain: true,
          depth: 'moderate',
          note: `User is learning ${topic} - reinforce key points.`,
        };
      case 'introduced':
        if (state.confusionTopics.includes(topic)) {
          return {
            shouldExplain: true,
            depth: 'full',
            note: `User has struggled with ${topic} - try a different approach.`,
          };
        }
        return {
          shouldExplain: true,
          depth: 'full',
          note: `User is new to ${topic} - explain thoroughly.`,
        };
    }
  }

  async getExplanationGuidanceAsync(
    userId: string,
    topic: string
  ): Promise<{
    shouldExplain: boolean;
    depth: 'skip' | 'brief_reminder' | 'moderate' | 'full';
    note: string;
  }> {
    await this.ensureLoaded(userId);
    return this.getExplanationGuidance(userId, topic);
  }

  getState(userId: string): UserKnowledgeState | null {
    return this.states.get(userId) || null;
  }

  loadState(
    userId: string,
    data: Omit<UserKnowledgeState, 'topicsExplained'> & {
      topicsExplained: Record<
        string,
        UserKnowledgeState['topicsExplained'] extends Map<string, infer V> ? V : never
      >;
    }
  ): void {
    this.states.set(userId, {
      ...data,
      topicsExplained: new Map(
        Object.entries(data.topicsExplained).map(([k, v]) => [
          k,
          { ...v, firstExplained: new Date(v.firstExplained) },
        ])
      ),
    });
  }
}

let knowledgeStateTracker: KnowledgeStateTracker | null = null;

export function getKnowledgeStateTracker(): KnowledgeStateTracker {
  if (!knowledgeStateTracker) {
    knowledgeStateTracker = new KnowledgeStateTracker();
  }
  return knowledgeStateTracker;
}

export async function initializeKnowledgeState(userId: string): Promise<void> {
  await getKnowledgeStateTracker().ensureLoaded(userId);
}

export async function flushKnowledgeState(): Promise<void> {
  await getKnowledgeStateTracker().flushPendingSaves();
}
