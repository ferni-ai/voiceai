/**
 * Team Engagement Service
 *
 * Enables multi-persona interactions, seasonal events, and persona evolution stories.
 * Persists huddles, shared evolutions, and anniversaries via unified persistence.
 *
 * @module services/engagement/team-engagement
 */

import { getLogger } from '../../utils/safe-logger.js';
import type { UserProfile } from '../../types/user-profile.js';
import { createPersistenceStore, type PersistenceStore } from '../persistence/index.js';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { PERSONA_EVOLUTION_STORIES } from './team-engagement/evolution-stories.js';
import {
  CROSS_PERSONA_REFERENCES,
  TEAM_HUDDLE_SCRIPTS,
} from './team-engagement/huddle-and-banter-data.js';
import { SEASONAL_EVENTS } from './team-engagement/seasonal-events.js';
import { resolveSeasonalEventForDate } from './team-engagement/seasonal-matcher.js';

export {
  HANDOFF_BANTER,
  getHandoffBanter,
  getSoftOpenBanter,
  ARRIVING_OPENERS,
  getArrivingBanter,
} from '../team-engagement/banter.js';

export {
  getIntelligentBanter,
  buildBanterContext,
  detectTimeOfDay,
  type BanterContext,
  type IntelligentBanterResult,
  getLLMDrivenBanter,
  buildLLMSoftOpenInstructions,
  buildLLMArrivingInstructions,
  type LLMBanterInstructions,
} from '../team-engagement/intelligent-banter.js';

export {
  PERSONA_EVOLUTION_STORIES,
  TEAM_HUDDLE_SCRIPTS,
  SEASONAL_EVENTS,
  CROSS_PERSONA_REFERENCES,
};

export interface TeamHuddle {
  id: string;
  userId: string;
  scheduledAt: Date;
  type: 'weekly' | 'monthly' | 'milestone' | 'special';
  participants: string[]; // persona IDs
  topic?: string;
  completed: boolean;
  summary?: string;
}

export interface PersonaEvolutionEvent {
  id: string;
  personaId: string;
  eventType: 'life_event' | 'growth' | 'story_unlock' | 'mood_shift';
  title: string;
  description: string;
  occurredAt: Date;
  sharedWithUser: boolean;
  unlockCondition?: {
    type: 'relationship_stage' | 'conversation_count' | 'time_based' | 'topic_discussed';
    value: string | number;
  };
}

export interface SeasonalEvent {
  id: string;
  name: string;
  type: 'holiday' | 'anniversary' | 'seasonal' | 'special_day';
  startDate: Date;
  endDate: Date;
  personaResponses: Record<string, string[]>; // personaId -> responses
  userCelebrated: boolean;
}

export interface UserAnniversary {
  type: 'ferniday' | 'milestone' | 'birthday';
  date: Date;
  acknowledged: boolean;
  celebrationType?: 'small' | 'medium' | 'big';
}

interface TeamEngagementData {
  huddles: TeamHuddle[];
  sharedEvolutions: string[];
  anniversaries: UserAnniversary[];
  updatedAt: string;
}

export class TeamEngagementService {
  private huddles = new Map<string, TeamHuddle[]>();
  private sharedEvolutions = new Map<string, string[]>(); // userId -> eventIds shared
  private userAnniversaries = new Map<string, UserAnniversary[]>();

  // Persistence store
  private persistenceStore: PersistenceStore<TeamEngagementData> | null = null;
  private loadedUsers = new Set<string>(); // stored data read (a failed read doesn't count)
  private initialized = false;

  /**
   * Initialize persistence
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    this.persistenceStore = createPersistenceStore<TeamEngagementData>({
      collection: 'team_engagement',
      syncIntervalMs: 15000, // Sync every 15 seconds
      maxPendingChanges: 20,
    });

    this.initialized = true;
    getLogger().info('Team engagement service initialized with persistence');
  }

  /**
   * Load user data from persistence
   */
  private async loadUserData(userId: string): Promise<void> {
    if (!this.persistenceStore) return;

    try {
      const data = await this.persistenceStore.load(userId, { strict: 'read' });
      this.loadedUsers.add(userId);
      if (!data) return;

      // Rehydrate huddles
      if (data.huddles?.length > 0) {
        this.huddles.set(
          userId,
          data.huddles.map((h) => ({
            ...h,
            scheduledAt: new Date(h.scheduledAt),
          }))
        );
      }

      // Rehydrate shared evolutions
      if (data.sharedEvolutions?.length > 0) {
        this.sharedEvolutions.set(userId, data.sharedEvolutions);
      }

      // Rehydrate anniversaries
      if (data.anniversaries?.length > 0) {
        this.userAnniversaries.set(
          userId,
          data.anniversaries.map((a) => ({
            ...a,
            date: new Date(a.date),
          }))
        );
      }

      getLogger().debug({ userId }, 'Loaded team engagement data from persistence');
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to load team engagement data');
    }
  }

  /**
   * Persist user data to Firestore
   */
  private persistUserData(userId: string): void {
    if (!this.persistenceStore) return;

    const data: TeamEngagementData = {
      huddles: this.huddles.get(userId) || [],
      sharedEvolutions: this.sharedEvolutions.get(userId) || [],
      anniversaries: this.userAnniversaries.get(userId) || [],
      updatedAt: new Date().toISOString(),
    };

    this.persistenceStore.set(userId, data);
  }

  /**
   * Shutdown (flush all pending data)
   */
  async shutdown(): Promise<void> {
    if (this.persistenceStore) {
      await this.persistenceStore.flush();
      getLogger().info('Team engagement service shutdown complete');
    }
  }

  /**
   * Generate a team huddle for a user
   */
  async generateTeamHuddle(
    userId: string,
    profile: UserProfile | null,
    type: TeamHuddle['type'] = 'weekly'
  ): Promise<{
    intro: string;
    comments: Array<{ personaId: string; comment: string }>;
    outro: string;
  }> {
    if (!this.loadedUsers.has(userId)) {
      await this.loadUserData(userId);
    }

    const scripts = TEAM_HUDDLE_SCRIPTS;
    const intro = scripts.weekly.intro[Math.floor(Math.random() * scripts.weekly.intro.length)];
    const outro = scripts.weekly.outro[Math.floor(Math.random() * scripts.weekly.outro.length)];

    const comments: Array<{ personaId: string; comment: string }> = [];

    // Ferni always participates
    const ferniComments = scripts.personaComments.ferni.progress;
    comments.push({
      personaId: 'ferni',
      comment: ferniComments[Math.floor(Math.random() * ferniComments.length)],
    });

    // Add 2-3 other personas based on context
    const availablePersonas = [
      'alex-chen',
      'maya-santos',
      'jordan-taylor',
      'peter-john',
      'nayan-patel',
    ];
    const selectedPersonas = this.selectPersonasForHuddle(availablePersonas, profile);

    for (const personaId of selectedPersonas) {
      const personaComments =
        scripts.personaComments[personaId as keyof typeof scripts.personaComments];
      if (personaComments) {
        // Get all comment arrays for this persona
        const allCommentArrays = Object.values(personaComments).filter(
          (arr): arr is string[] => Array.isArray(arr) && arr.length > 0
        );

        if (allCommentArrays.length > 0) {
          // Pick a random category
          const randomCategoryComments =
            allCommentArrays[Math.floor(Math.random() * allCommentArrays.length)];
          comments.push({
            personaId,
            comment:
              randomCategoryComments[Math.floor(Math.random() * randomCategoryComments.length)],
          });
        }
      }
    }

    // Record the huddle
    const huddle: TeamHuddle = {
      id: `huddle_${Date.now()}`,
      userId,
      scheduledAt: new Date(),
      type,
      participants: ['ferni', ...selectedPersonas],
      completed: true,
    };

    const userHuddles = this.huddles.get(userId) || [];
    userHuddles.push(huddle);
    this.huddles.set(userId, userHuddles);

    // Persist to Firestore
    this.persistUserData(userId);

    getLogger().info(
      { userId, type, participants: huddle.participants.length },
      '👥 Team huddle generated'
    );

    return { intro, comments, outro };
  }

  /**
   * Select which personas should comment in a huddle
   */
  private selectPersonasForHuddle(available: string[], profile: UserProfile | null): string[] {
    // Shuffle and take 2-3
    const shuffled = available.sort(() => Math.random() - 0.5);
    const count = Math.floor(Math.random() * 2) + 2; // 2-3 personas
    return shuffled.slice(0, count);
  }

  /**
   * Get unlocked evolution events for a user
   */
  async getUnlockedEvolutions(
    userId: string,
    profile: UserProfile | null,
    personaId?: string
  ): Promise<PersonaEvolutionEvent[]> {
    if (!this.loadedUsers.has(userId)) {
      await this.loadUserData(userId);
    }

    const sharedIds = this.sharedEvolutions.get(userId) || [];
    const eligible: PersonaEvolutionEvent[] = [];

    for (const event of PERSONA_EVOLUTION_STORIES) {
      if (sharedIds.includes(event.id)) continue;
      if (personaId && event.personaId !== personaId) continue;

      // Check unlock condition
      if (this.checkUnlockCondition(event, profile)) {
        eligible.push(event);
      }
    }

    return eligible;
  }

  /**
   * Check if an evolution event should be unlocked
   */
  private checkUnlockCondition(event: PersonaEvolutionEvent, profile: UserProfile | null): boolean {
    if (!event.unlockCondition) return true;

    const { type, value } = event.unlockCondition;

    switch (type) {
      case 'relationship_stage': {
        if (!profile) return false;
        const stageOrder = ['new_acquaintance', 'getting_to_know', 'trusted_advisor', 'old_friend'];
        const requiredIndex = stageOrder.indexOf(value as string);
        const currentIndex = stageOrder.indexOf(profile.relationshipStage);
        return currentIndex >= requiredIndex;
      }
      case 'conversation_count': {
        if (!profile) return false;
        return (profile.totalConversations || 0) >= (value as number);
      }
      case 'time_based': {
        // Random chance based on time
        return Math.random() < 0.1;
      }
      case 'topic_discussed': {
        if (!profile) return false;
        return profile.preferredTopics?.includes(value as string) || false;
      }
      default:
        return false;
    }
  }

  /**
   * Mark an evolution event as shared
   */
  markEvolutionShared(userId: string, eventId: string): void {
    const sharedIds = this.sharedEvolutions.get(userId) || [];
    if (!sharedIds.includes(eventId)) {
      sharedIds.push(eventId);
      this.sharedEvolutions.set(userId, sharedIds);

      // Persist to Firestore
      this.persistUserData(userId);
    }
  }

  /**
   * Get seasonal event for today
   */
  getActiveSeasonalEvent(): SeasonalEvent | null {
    return resolveSeasonalEventForDate(new Date());
  }

  /**
   * Check for user anniversary (Ferniday)
   */
  checkFerniday(profile: UserProfile | null): UserAnniversary | null {
    if (!profile?.createdAt) return null;

    const created = new Date(profile.createdAt);
    const today = new Date();

    // Check if today is the anniversary
    if (
      created.getMonth() === today.getMonth() &&
      created.getDate() === today.getDate() &&
      created.getFullYear() < today.getFullYear()
    ) {
      const yearsTogetherValue = today.getFullYear() - created.getFullYear();
      return {
        type: 'ferniday',
        date: today,
        acknowledged: false,
        celebrationType:
          yearsTogetherValue >= 2 ? 'big' : yearsTogetherValue >= 1 ? 'medium' : 'small',
      };
    }

    return null;
  }

  /**
   * Get cross-persona reference for natural banter
   */
  getCrossPersonaReference(fromPersonaId: string, context?: string): string | null {
    const references =
      CROSS_PERSONA_REFERENCES[fromPersonaId as keyof typeof CROSS_PERSONA_REFERENCES];
    if (!references) return null;

    // Pick a random reference about another persona
    const otherPersonas = Object.keys(references) as Array<keyof typeof references>;
    const randomPersona = otherPersonas[Math.floor(Math.random() * otherPersonas.length)];
    const comments = references[randomPersona] as string[] | undefined;

    if (comments && comments.length > 0) {
      return comments[Math.floor(Math.random() * comments.length)];
    }

    return null;
  }

  /**
   * Format seasonal response for a persona
   */
  getSeasonalResponse(event: SeasonalEvent, personaId: string): string | null {
    const responses = event.personaResponses[personaId];
    if (!responses || responses.length === 0) return null;
    return responses[Math.floor(Math.random() * responses.length)];
  }
}

// ============================================================================
// SINGLETON
// ============================================================================

let teamEngagementService: TeamEngagementService | null = null;

export function getTeamEngagementService(): TeamEngagementService {
  if (!teamEngagementService) {
    teamEngagementService = new TeamEngagementService();
    // Initialize persistence in background
    void teamEngagementService.initialize();
  }
  return teamEngagementService;
}

export function resetTeamEngagementService(): void {
  teamEngagementService = null;
}

/**
 * Shutdown team engagement service (call on app shutdown)
 */
export async function shutdownTeamEngagementService(): Promise<void> {
  if (teamEngagementService) {
    await teamEngagementService.shutdown();
    teamEngagementService = null;
  }
}

export default TeamEngagementService;
