/**
 * Enhanced FTIS user profile mutation and boost calculation operations.
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type {
  CleanForFirestoreFn,
  DomainAffinity,
  FirestoreDB,
  LearningPreferences,
  PersonaToolPreference,
} from './persistence-types.js';
import { loadUserProfileWith, saveUserProfileWith } from './user-profile-persistence.js';

const log = createLogger({ module: 'semantic-router:persistence' });

export async function recordToolOutcomeWith(
  db: FirestoreDB | null,
  clean: CleanForFirestoreFn,
  userId: string,
  outcome: {
    toolId: string;
    success: boolean;
    latencyMs: number;
    domain?: string;
  }
): Promise<void> {
  if (!db) return;

  try {
    const profile = await loadUserProfileWith(db, userId);
    if (!profile) {
      log.debug({ userId }, 'No profile found for tool outcome recording');
      return;
    }

    const toolOutcomes = profile.toolOutcomes || {};
    const existing = toolOutcomes[outcome.toolId] || {
      toolId: outcome.toolId,
      totalCalls: 0,
      successCount: 0,
      failureCount: 0,
      avgLatencyMs: 0,
      lastOutcome: 'unknown' as const,
      lastUsed: new Date(),
    };

    const newTotal = existing.totalCalls + 1;
    toolOutcomes[outcome.toolId] = {
      ...existing,
      totalCalls: newTotal,
      successCount: existing.successCount + (outcome.success ? 1 : 0),
      failureCount: existing.failureCount + (outcome.success ? 0 : 1),
      avgLatencyMs: (existing.avgLatencyMs * existing.totalCalls + outcome.latencyMs) / newTotal,
      lastOutcome: outcome.success ? 'success' : 'failure',
      lastUsed: new Date(),
    };

    let domainAffinities = profile.domainAffinities;
    if (outcome.domain) {
      domainAffinities = domainAffinities || {};
      const domainAff = domainAffinities[outcome.domain] || {
        domain: outcome.domain,
        usageCount: 0,
        successRate: 0,
        avgSatisfaction: 0.5,
        lastUsed: new Date(),
      };

      const newDomainTotal = domainAff.usageCount + 1;
      const newSuccessRate =
        (domainAff.successRate * domainAff.usageCount + (outcome.success ? 1 : 0)) / newDomainTotal;

      domainAffinities[outcome.domain] = {
        ...domainAff,
        usageCount: newDomainTotal,
        successRate: newSuccessRate,
        lastUsed: new Date(),
      };
    }

    await saveUserProfileWith(db, clean, {
      ...profile,
      toolOutcomes,
      domainAffinities,
      totalInteractions: profile.totalInteractions + 1,
      lastUpdated: new Date(),
    });

    log.debug(
      { userId, toolId: outcome.toolId, success: outcome.success },
      'Tool outcome recorded'
    );
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to record tool outcome');
  }
}

export async function updateDomainAffinityWith(
  db: FirestoreDB | null,
  clean: CleanForFirestoreFn,
  userId: string,
  domain: string,
  update: Partial<Omit<DomainAffinity, 'domain'>>
): Promise<void> {
  await updateProfileSafely(
    db,
    clean,
    userId,
    'Failed to update domain affinity',
    async (profile) => {
      const domainAffinities = profile.domainAffinities || {};
      const existing = domainAffinities[domain] || {
        domain,
        usageCount: 0,
        successRate: 0,
        avgSatisfaction: 0.5,
        lastUsed: new Date(),
      };
      domainAffinities[domain] = { ...existing, ...update, domain, lastUsed: new Date() };
      await saveUserProfileWith(db, clean, {
        ...profile,
        domainAffinities,
        lastUpdated: new Date(),
      });
    }
  );
}

async function updateProfileSafely(
  db: FirestoreDB | null,
  clean: CleanForFirestoreFn,
  userId: string,
  errorMsg: string,
  mutate: (profile: Awaited<ReturnType<typeof loadUserProfileWith>> & object) => Promise<void>
): Promise<void> {
  if (!db) return;
  try {
    const profile = await loadUserProfileWith(db, userId);
    if (!profile) return;
    await mutate(profile);
  } catch (error) {
    log.error({ error: String(error), userId }, errorMsg);
  }
}

export async function excludeToolWith(
  db: FirestoreDB | null,
  clean: CleanForFirestoreFn,
  userId: string,
  toolId: string
): Promise<void> {
  await updateProfileSafely(db, clean, userId, 'Failed to exclude tool', async (profile) => {
    const excludedTools = new Set(profile.excludedTools || []);
    excludedTools.add(toolId);
    await saveUserProfileWith(db, clean, {
      ...profile,
      excludedTools: Array.from(excludedTools),
      lastUpdated: new Date(),
    });
    log.info({ userId, toolId }, 'Tool excluded for user');
  });
}

export async function unexcludeToolWith(
  db: FirestoreDB | null,
  clean: CleanForFirestoreFn,
  userId: string,
  toolId: string
): Promise<void> {
  await updateProfileSafely(db, clean, userId, 'Failed to unexclude tool', async (profile) => {
    const excludedTools = new Set(profile.excludedTools || []);
    excludedTools.delete(toolId);
    await saveUserProfileWith(db, clean, {
      ...profile,
      excludedTools: Array.from(excludedTools),
      lastUpdated: new Date(),
    });
  });
}

export async function updatePersonaPreferenceWith(
  db: FirestoreDB | null,
  clean: CleanForFirestoreFn,
  userId: string,
  personaId: string,
  update: Partial<Omit<PersonaToolPreference, 'personaId'>>
): Promise<void> {
  await updateProfileSafely(
    db,
    clean,
    userId,
    'Failed to update persona preference',
    async (profile) => {
      const personaPreferences = profile.personaPreferences || {};
      const existing = personaPreferences[personaId] || {
        personaId,
        favoriteTools: [],
        avoidedTools: [],
        customBoosts: {},
        lastInteraction: new Date(),
      };
      personaPreferences[personaId] = {
        ...existing,
        ...update,
        personaId,
        lastInteraction: new Date(),
      };
      await saveUserProfileWith(db, clean, {
        ...profile,
        personaPreferences,
        lastUpdated: new Date(),
      });
    }
  );
}

export async function updateLearningPreferencesWith(
  db: FirestoreDB | null,
  clean: CleanForFirestoreFn,
  userId: string,
  preferences: Partial<LearningPreferences>
): Promise<void> {
  await updateProfileSafely(
    db,
    clean,
    userId,
    'Failed to update learning preferences',
    async (profile) => {
      const existing = profile.learningPreferences || {
        adaptationRate: 0.5,
        experimentalToolsEnabled: false,
        preferredComplexity: 'standard' as const,
        allowMultiToolPlans: true,
      };
      await saveUserProfileWith(db, clean, {
        ...profile,
        learningPreferences: { ...existing, ...preferences },
        lastUpdated: new Date(),
      });
    }
  );
}

export async function getEffectiveToolBoostsWith(
  db: FirestoreDB | null,
  userId: string,
  context?: { personaId?: string; domain?: string }
): Promise<Record<string, number>> {
  const profile = await loadUserProfileWith(db, userId);
  if (!profile) return {};

  const boosts = { ...profile.toolBoosts };

  if (context?.domain && profile.domainAffinities?.[context.domain]) {
    const affinity = profile.domainAffinities[context.domain];
    // Higher usage + success = higher boost (awaits tool-to-domain mapping)
    void ((affinity.usageCount / 100) * affinity.successRate * 0.2);
  }

  if (context?.personaId && profile.personaPreferences?.[context.personaId]) {
    const prefs = profile.personaPreferences[context.personaId];
    for (const toolId of prefs.favoriteTools) {
      boosts[toolId] = (boosts[toolId] || 0) + 0.15;
    }
    for (const toolId of prefs.avoidedTools) {
      boosts[toolId] = (boosts[toolId] || 0) - 0.3;
    }
    for (const [toolId, boost] of Object.entries(prefs.customBoosts)) {
      boosts[toolId] = (boosts[toolId] || 0) + boost;
    }
  }

  if (profile.excludedTools) {
    for (const toolId of profile.excludedTools) {
      boosts[toolId] = -1;
    }
  }

  if (profile.toolOutcomes) {
    for (const [toolId, outcome] of Object.entries(profile.toolOutcomes)) {
      if (outcome.totalCalls >= 3) {
        const successRate = outcome.successCount / outcome.totalCalls;
        const adjustment = (successRate - 0.5) * 0.1;
        boosts[toolId] = (boosts[toolId] || 0) + adjustment;
      }
    }
  }

  return boosts;
}
