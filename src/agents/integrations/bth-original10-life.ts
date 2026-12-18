/**
 * Original 10 Better-Than-Human Life & Orchestrator Turn Detectors:
 * Life Narrative, Relationship Network, Seasonal Awareness, and combined turn runner.
 *
 * Extracted from better-than-human-integration.ts; accesses L3:growth strictly via
 * the `services/superhuman/index.ts` bounded-context barrel.
 *
 * @module agents/integrations/bth-original10-life
 */

import { createLogger } from '../../utils/safe-logger.js';
import { diag } from '../../services/diagnostic-logger.js';
import {
  detectChapterMoment,
  detectSeasonalPattern,
  extractPerson,
  findConnectionOpportunities,
  findUpcomingDates,
  getCurrentSeason,
  recordIdentityShift,
  recordMention as recordPersonMention,
  recordSeasonalObservation,
  type EnergyLevel,
  type Season,
} from '../../services/superhuman/index.js';
import {
  processCommitmentDetection,
  processDreamDetection,
  processEnergyDetection,
  processValuesDetection,
} from './bth-original10-core.js';

const log = createLogger({ module: 'BetterThanHumanIntegration' });

/** Process transcript for life chapter/identity moments. */
export async function processNarrativeMoment(
  userId: string,
  transcript: string,
  _emotion?: string
): Promise<{ chapterMoment?: { type: string; significance: number } } | null> {
  if (!userId || !transcript) return null;
  try {
    const result: { chapterMoment?: { type: string; significance: number } } = {};
    const chapterResult = detectChapterMoment(transcript);
    if (chapterResult) {
      result.chapterMoment = {
        type: chapterResult.type,
        significance: chapterResult.significance,
      };
      if (chapterResult.significance > 0.7) {
        await recordIdentityShift(userId, {
          from: 'unknown',
          to: chapterResult.type,
          evidence: transcript,
        });
        diag.state('📖 Life chapter moment', {
          type: chapterResult.type,
          significance: chapterResult.significance,
        });
      }
    }
    return result;
  } catch (error) {
    log.debug({ error }, 'Narrative moment detection failed');
    return null;
  }
}

/** Process transcript for relationship mentions and connection opportunities. */
export async function processRelationshipMention(
  userId: string,
  transcript: string,
  _emotion?: string
): Promise<{
  personMentioned?: { name: string; relationship: string };
  connectionOpportunities?: Array<{ personName: string; reason: string }>;
} | null> {
  if (!userId || !transcript) return null;
  try {
    const result: {
      personMentioned?: { name: string; relationship: string };
      connectionOpportunities?: Array<{ personName: string; reason: string }>;
    } = {};
    const personResult = extractPerson(transcript);
    if (personResult) {
      result.personMentioned = { name: personResult.name, relationship: personResult.type };
      await recordPersonMention(userId, personResult);
      diag.state('👥 Person mentioned', {
        hasName: Boolean(personResult.name),
        relationship: personResult.type,
      });
    }
    const opportunities = await findConnectionOpportunities(userId);
    result.connectionOpportunities = opportunities.map((o) => ({
      personName: o.personName,
      reason: o.reason,
    }));
    return result;
  } catch (error) {
    log.debug({ error }, 'Relationship mention detection failed');
    return null;
  }
}

/** Process for seasonal patterns and upcoming personal dates. */
export async function processSeasonalAwareness(
  userId: string,
  transcript?: string
): Promise<{
  currentSeason: Season;
  seasonalPattern?: { type: string };
  upcomingDates?: Array<{ name: string; daysUntil: number }>;
} | null> {
  if (!userId) return null;
  try {
    const result: {
      currentSeason: Season;
      seasonalPattern?: { type: string };
      upcomingDates?: Array<{ name: string; daysUntil: number }>;
    } = { currentSeason: getCurrentSeason() };

    if (transcript) {
      const patternResult = detectSeasonalPattern(transcript);
      if (patternResult) {
        result.seasonalPattern = { type: patternResult.type };
        await recordSeasonalObservation(userId, patternResult);
      }
    }

    const upcoming = await findUpcomingDates(userId, 14);
    result.upcomingDates = upcoming.map((u) => ({
      name: u.date.name,
      daysUntil: u.daysUntil,
    }));
    if (result.upcomingDates.length > 0) {
      diag.state('📅 Upcoming personal dates', {
        count: result.upcomingDates.length,
        next: result.upcomingDates[0]?.name,
      });
    }
    return result;
  } catch (error) {
    log.debug({ error }, 'Seasonal awareness processing failed');
    return null;
  }
}

/** Process transcript through ALL Original 10 services in parallel. */
export async function processOriginal10ForTurn(
  userId: string,
  sessionId: string,
  transcript: string,
  options?: {
    topic?: string;
    emotion?: string;
    voiceSignals?: { emotion?: string; arousal?: number; speechRate?: number };
  }
): Promise<{
  commitment?: Awaited<ReturnType<typeof processCommitmentDetection>>;
  energy?: { level: EnergyLevel; score: number } | null;
  value?: { category: string; statement: string } | null;
  dream?: { type: string; summary: string } | null;
  chapter?: { type: string; significance: number } | null;
  person?: { name: string; relationship: string } | null;
  season?: Season;
}> {
  if (!userId || !transcript) return {};

  const result: {
    commitment?: Awaited<ReturnType<typeof processCommitmentDetection>>;
    energy?: { level: EnergyLevel; score: number } | null;
    value?: { category: string; statement: string } | null;
    dream?: { type: string; summary: string } | null;
    chapter?: { type: string; significance: number } | null;
    person?: { name: string; relationship: string } | null;
    season?: Season;
  } = {};

  try {
    const [
      commitmentRes,
      energyRes,
      valuesRes,
      dreamRes,
      narrativeRes,
      relationshipRes,
      seasonalRes,
    ] = await Promise.allSettled([
      processCommitmentDetection(userId, transcript, options?.topic, sessionId),
      processEnergyDetection(userId, sessionId, transcript, options?.voiceSignals),
      processValuesDetection(userId, transcript, options?.topic),
      processDreamDetection(userId, transcript),
      processNarrativeMoment(userId, transcript, options?.emotion),
      processRelationshipMention(userId, transcript, options?.emotion),
      processSeasonalAwareness(userId, transcript),
    ]);

    if (commitmentRes.status === 'fulfilled' && commitmentRes.value) {
      result.commitment = commitmentRes.value;
    }
    if (energyRes.status === 'fulfilled' && energyRes.value?.energy) {
      result.energy = energyRes.value.energy;
    }
    if (valuesRes.status === 'fulfilled' && valuesRes.value?.valueDetected) {
      result.value = valuesRes.value.valueDetected;
    }
    if (dreamRes.status === 'fulfilled' && dreamRes.value?.dreamDetected) {
      result.dream = dreamRes.value.dreamDetected;
    }
    if (narrativeRes.status === 'fulfilled' && narrativeRes.value?.chapterMoment) {
      result.chapter = narrativeRes.value.chapterMoment;
    }
    if (relationshipRes.status === 'fulfilled' && relationshipRes.value?.personMentioned) {
      result.person = relationshipRes.value.personMentioned;
    }
    if (seasonalRes.status === 'fulfilled' && seasonalRes.value) {
      result.season = seasonalRes.value.currentSeason;
    }
    return result;
  } catch (error) {
    log.debug({ error }, 'Original 10 processing failed');
    return result;
  }
}
