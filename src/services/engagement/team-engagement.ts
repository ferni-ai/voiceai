/**
 * Team Engagement Service
 *
 * Enables multi-persona interactions, seasonal events, and persona evolution stories.
 * Data tables and calendar matchers live under `./team-engagement/`.
 *
 * @module services/engagement/team-engagement
 */

import type { UserProfile } from '../../types/user-profile.js';
import { getLogger } from '../../utils/safe-logger.js';
import { createPersistenceStore, type PersistenceStore } from '../persistence/index.js';
import { CROSS_PERSONA_REFERENCES } from './team-engagement/cross-persona-references.js';
import { PERSONA_EVOLUTION_STORIES } from './team-engagement/evolution-stories.js';
import { TEAM_HUDDLE_SCRIPTS } from './team-engagement/huddle-scripts.js';
import { SEASONAL_EVENTS } from './team-engagement/seasonal-events.js';
import { resolveActiveSeasonalEvent } from './team-engagement/seasonal-matcher.js';
import type {
  PersonaEvolutionEvent,
  SeasonalEvent,
  TeamHuddle,
  UserAnniversary,
} from './team-engagement/types.js';

// Re-export from modular version (canonical source - DO NOT REMOVE)
export {
  ARRIVING_OPENERS,
  getArrivingBanter,
  getHandoffBanter,
  getSoftOpenBanter,
  HANDOFF_BANTER,
} from '../team-engagement/banter.js';

export {
  buildBanterContext,
  buildLLMArrivingInstructions,
  buildLLMSoftOpenInstructions,
  detectTimeOfDay,
  getIntelligentBanter,
  getLLMDrivenBanter,
  type BanterContext,
  type IntelligentBanterResult,
  type LLMBanterInstructions,
} from '../team-engagement/intelligent-banter.js';

export {
  CROSS_PERSONA_REFERENCES,
  PERSONA_EVOLUTION_STORIES,
  SEASONAL_EVENTS,
  TEAM_HUDDLE_SCRIPTS,
};
export type { PersonaEvolutionEvent, SeasonalEvent, TeamHuddle, UserAnniversary };

interface TeamEngagementData {
  huddles: TeamHuddle[];
  sharedEvolutions: string[];
  anniversaries: UserAnniversary[];
  updatedAt: string;
}

const HUDDLE_CANDIDATE_PERSONAS = [
  'alex-chen',
  'maya-santos',
  'jordan-taylor',
  'peter-john',
  'nayan-patel',
];

function pickRandom<T>(items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.floor(Math.random() * items.length)];
}

export class TeamEngagementService {
  private huddles = new Map<string, TeamHuddle[]>();
  private sharedEvolutions = new Map<string, string[]>();
  private userAnniversaries = new Map<string, UserAnniversary[]>();

  private persistenceStore: PersistenceStore<TeamEngagementData> | null = null;
  private loadedUsers = new Set<string>();
  private initialized = false;

  async initialize(): Promise<void> {
    if (this.initialized) return;

    this.persistenceStore = createPersistenceStore<TeamEngagementData>({
      collection: 'team_engagement',
      syncIntervalMs: 15000,
      maxPendingChanges: 20,
    });

    this.initialized = true;
    getLogger().info('Team engagement service initialized with persistence');
    await Promise.resolve();
  }

  private async loadUserData(userId: string): Promise<void> {
    if (this.persistenceStore === null) return;

    try {
      const data = await this.persistenceStore.load(userId, { strict: 'read' });
      this.loadedUsers.add(userId);
      if (data === null || data === undefined) return;

      if (data.huddles.length > 0) {
        this.huddles.set(
          userId,
          data.huddles.map((h) => ({ ...h, scheduledAt: new Date(h.scheduledAt) }))
        );
      }
      if (data.sharedEvolutions.length > 0) {
        this.sharedEvolutions.set(userId, data.sharedEvolutions);
      }
      if (data.anniversaries.length > 0) {
        this.userAnniversaries.set(
          userId,
          data.anniversaries.map((a) => ({ ...a, date: new Date(a.date) }))
        );
      }

      getLogger().debug({ userId }, 'Loaded team engagement data from persistence');
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to load team engagement data');
    }
  }

  private persistUserData(userId: string): void {
    if (this.persistenceStore === null) return;

    const data: TeamEngagementData = {
      huddles: this.huddles.get(userId) ?? [],
      sharedEvolutions: this.sharedEvolutions.get(userId) ?? [],
      anniversaries: this.userAnniversaries.get(userId) ?? [],
      updatedAt: new Date().toISOString(),
    };
    this.persistenceStore.set(userId, data);
  }

  async shutdown(): Promise<void> {
    if (this.persistenceStore !== null) {
      await this.persistenceStore.flush();
      getLogger().info('Team engagement service shutdown complete');
    }
  }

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
    const intro = pickRandom(scripts.weekly.intro) ?? '';
    const outro = pickRandom(scripts.weekly.outro) ?? '';
    const comments: Array<{ personaId: string; comment: string }> = [
      { personaId: 'ferni', comment: pickRandom(scripts.personaComments.ferni.progress) ?? '' },
    ];

    const selectedPersonas = this.selectPersonasForHuddle([...HUDDLE_CANDIDATE_PERSONAS], profile);
    for (const personaId of selectedPersonas) {
      const comment = this.pickPersonaHuddleComment(personaId);
      if (comment !== null) {
        comments.push({ personaId, comment });
      }
    }

    const huddle: TeamHuddle = {
      id: `huddle_${Date.now()}`,
      userId,
      scheduledAt: new Date(),
      type,
      participants: ['ferni', ...selectedPersonas],
      completed: true,
    };

    const userHuddles = this.huddles.get(userId) ?? [];
    userHuddles.push(huddle);
    this.huddles.set(userId, userHuddles);
    this.persistUserData(userId);

    getLogger().info(
      { userId, type, participants: huddle.participants.length },
      'Team huddle generated'
    );
    return { intro, comments, outro };
  }

  private pickPersonaHuddleComment(personaId: string): string | null {
    const personaComments =
      TEAM_HUDDLE_SCRIPTS.personaComments[
        personaId as keyof typeof TEAM_HUDDLE_SCRIPTS.personaComments
      ];
    if (personaComments === undefined) return null;

    const allCommentArrays = Object.values(personaComments).filter(
      (arr): arr is string[] => Array.isArray(arr) && arr.length > 0
    );
    const chosenCategory = pickRandom(allCommentArrays);
    if (chosenCategory === undefined) return null;
    return pickRandom(chosenCategory) ?? null;
  }

  private selectPersonasForHuddle(available: string[], _profile: UserProfile | null): string[] {
    const shuffled = [...available].sort(() => Math.random() - 0.5);
    const count = Math.floor(Math.random() * 2) + 2;
    return shuffled.slice(0, count);
  }

  async getUnlockedEvolutions(
    userId: string,
    profile: UserProfile | null,
    personaId?: string
  ): Promise<PersonaEvolutionEvent[]> {
    if (!this.loadedUsers.has(userId)) {
      await this.loadUserData(userId);
    }

    const sharedIds = this.sharedEvolutions.get(userId) ?? [];
    return PERSONA_EVOLUTION_STORIES.filter((event) => {
      if (sharedIds.includes(event.id)) return false;
      if (personaId !== undefined && event.personaId !== personaId) return false;
      return this.checkUnlockCondition(event, profile);
    });
  }

  private checkUnlockCondition(event: PersonaEvolutionEvent, profile: UserProfile | null): boolean {
    if (event.unlockCondition === undefined) return true;
    const { type, value } = event.unlockCondition;

    switch (type) {
      case 'relationship_stage': {
        if (profile === null) return false;
        const stageOrder = ['new_acquaintance', 'getting_to_know', 'trusted_advisor', 'old_friend'];
        return stageOrder.indexOf(profile.relationshipStage) >= stageOrder.indexOf(String(value));
      }
      case 'conversation_count':
        return profile !== null && (profile.totalConversations ?? 0) >= Number(value);
      case 'time_based':
        return Math.random() < 0.1;
      case 'topic_discussed':
        return profile !== null && (profile.preferredTopics?.includes(String(value)) ?? false);
      default:
        return false;
    }
  }

  markEvolutionShared(userId: string, eventId: string): void {
    const sharedIds = this.sharedEvolutions.get(userId) ?? [];
    if (!sharedIds.includes(eventId)) {
      sharedIds.push(eventId);
      this.sharedEvolutions.set(userId, sharedIds);
      this.persistUserData(userId);
    }
  }

  getActiveSeasonalEvent(): SeasonalEvent | null {
    return resolveActiveSeasonalEvent();
  }

  checkFerniday(profile: UserProfile | null): UserAnniversary | null {
    if (profile?.createdAt === undefined) return null;

    const created = new Date(profile.createdAt);
    const today = new Date();
    if (
      created.getMonth() === today.getMonth() &&
      created.getDate() === today.getDate() &&
      created.getFullYear() < today.getFullYear()
    ) {
      const yearsTogether = today.getFullYear() - created.getFullYear();
      return {
        type: 'ferniday',
        date: today,
        acknowledged: false,
        celebrationType: yearsTogether >= 2 ? 'big' : yearsTogether >= 1 ? 'medium' : 'small',
      };
    }
    return null;
  }

  getCrossPersonaReference(fromPersonaId: string, _context?: string): string | null {
    const references =
      CROSS_PERSONA_REFERENCES[fromPersonaId as keyof typeof CROSS_PERSONA_REFERENCES];
    if (references === undefined) return null;

    const otherPersonas = Object.keys(references) as Array<keyof typeof references>;
    const randomPersona = pickRandom(otherPersonas);
    if (randomPersona === undefined) return null;

    const comments = references[randomPersona] as string[] | undefined;
    return comments !== undefined ? (pickRandom(comments) ?? null) : null;
  }

  getSeasonalResponse(event: SeasonalEvent, personaId: string): string | null {
    const responses = event.personaResponses[personaId];
    return responses !== undefined ? (pickRandom(responses) ?? null) : null;
  }
}

let teamEngagementService: TeamEngagementService | null = null;

export function getTeamEngagementService(): TeamEngagementService {
  if (teamEngagementService === null) {
    teamEngagementService = new TeamEngagementService();
    void teamEngagementService.initialize();
  }
  return teamEngagementService;
}

export function resetTeamEngagementService(): void {
  teamEngagementService = null;
}

export async function shutdownTeamEngagementService(): Promise<void> {
  const current = teamEngagementService;
  teamEngagementService = null;
  if (current !== null) {
    await current.shutdown();
  }
}

export default TeamEngagementService;
