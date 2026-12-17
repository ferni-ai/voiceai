/**
 * V2 Better-Than-Human Wellbeing, Relationship, and Recovery integrations.
 *
 * Extracted from better-than-human-integration.ts; accesses L3:growth strictly via
 * the `services/superhuman/index.ts` bounded-context barrel.
 *
 * @module agents/integrations/bth-v2-wellbeing
 */

import { createLogger } from '../../utils/safe-logger.js';
import { diag } from '../../services/diagnostic-logger.js';
import {
  instrumentEmotionalVocabulary,
  instrumentVoiceBiomarkers,
} from '../../services/better-than-human-validation/index.js';
import {
  analyzeVoiceBiomarkers,
  detectPotentialMoment,
  getActiveRecoveryEvents,
  getConflictRecommendations,
  getMoodCalendarSummary,
  getPrepRecommendations,
  getSocialBatteryState,
  inferBoundaryFromReaction,
  recordBoundary,
  recordConflictHistory,
  recordMoodEntry,
  recordSocialEvent,
  startRecoveryTracking,
  storeBiomarkerReading,
  type BoundaryCategory,
  type CalendarEvent,
  type ConflictType,
  type RecoveryEventType,
  type SocialEventType,
  type VoiceAnalysisInput as BiomarkerInput,
  type VoiceBiomarkers,
} from '../../services/superhuman/index.js';

const log = createLogger({ module: 'BetterThanHumanIntegration' });

/** Process voice for biomarkers (wellness detection). */
export async function processVoiceBiomarkers(
  userId: string,
  sessionId: string,
  input: BiomarkerInput
): Promise<VoiceBiomarkers | null> {
  if (!userId || !input) return null;
  try {
    const biomarkers = analyzeVoiceBiomarkers(input);
    await storeBiomarkerReading(userId, sessionId, biomarkers, input);

    const concernLevel = Math.max(biomarkers.fatigueLevel, biomarkers.illnessRisk);
    if (concernLevel > 0.4) {
      instrumentVoiceBiomarkers(userId, sessionId, {
        strain: biomarkers.fatigueLevel,
        speechRate: input.speechRate,
        pauseFrequency: biomarkers.fatigueLevel > 0.7 ? 0.8 : 0.3,
        overallConcern: concernLevel,
      });
    }
    if (biomarkers.stressTrajectory === 'rising' || biomarkers.fatigueLevel > 0.7) {
      diag.state('🩺 Voice biomarkers indicate concern', {
        stressTrajectory: biomarkers.stressTrajectory,
        fatigueLevel: biomarkers.fatigueLevel,
      });
    }
    return biomarkers;
  } catch (error) {
    log.debug({ error }, 'Voice biomarker processing failed');
    return null;
  }
}

/** Record mood from conversation when mood signals are detected. */
export async function recordConversationMood(
  userId: string,
  mood:
    | 'joyful'
    | 'content'
    | 'calm'
    | 'neutral'
    | 'anxious'
    | 'sad'
    | 'frustrated'
    | 'overwhelmed'
    | 'exhausted'
    | 'hopeful',
  intensity: number,
  context?: string,
  sessionId?: string
): Promise<void> {
  try {
    await recordMoodEntry(userId, mood, intensity, context);
    if (sessionId) {
      const suggestedVocabulary = intensity > 0.7 ? ['nuanced_emotion', mood] : [mood];
      instrumentEmotionalVocabulary(userId, sessionId, context || mood, suggestedVocabulary);
    }
    diag.state('😊 Mood recorded', { mood, intensity });
  } catch (error) {
    log.debug({ error }, 'Mood recording failed');
  }
}

/** Get mood prediction for user. */
export async function getMoodPrediction(
  userId: string
): Promise<{ predictedMood?: string; confidence?: number } | null> {
  try {
    const summary = await getMoodCalendarSummary(userId);
    if (summary?.predictions && summary.predictions.length > 0) {
      const firstPrediction = summary.predictions[0];
      return {
        predictedMood: firstPrediction.predictedMood,
        confidence: firstPrediction.confidence,
      };
    }
    return null;
  } catch (error) {
    log.debug({ error }, 'Mood prediction failed');
    return null;
  }
}

/** Record social interaction for battery tracking. */
export async function recordSocialInteraction(
  userId: string,
  eventType: SocialEventType,
  durationMinutes: number,
  context?: string
): Promise<void> {
  try {
    await recordSocialEvent(userId, eventType, durationMinutes, context);
    diag.state('🔋 Social event recorded', { eventType, duration: durationMinutes });
  } catch (error) {
    log.debug({ error }, 'Social event recording failed');
  }
}

/** Get social battery status. */
export async function getSocialBatteryStatus(
  userId: string
): Promise<{ level: number; fullRechargeHours?: number } | null> {
  try {
    const state = await getSocialBatteryState(userId);
    return { level: state.currentLevel, fullRechargeHours: state.fullRechargeHours };
  } catch (error) {
    log.debug({ error }, 'Social battery status failed');
    return null;
  }
}

/** Record conflict for resolution memory. */
export async function recordConflictEvent(
  userId: string,
  withPerson: string,
  relationship: string,
  conflictType: string,
  triggers: string[]
): Promise<void> {
  try {
    await recordConflictHistory(userId, {
      withPerson,
      relationship,
      conflictType: conflictType as ConflictType,
      triggers,
      approachesTried: [],
      effectiveApproaches: [],
      ineffectiveApproaches: [],
      outcome: 'ongoing',
      cooldownNeeded: 0,
    });
    diag.state('⚔️ Conflict recorded', { withPerson, type: conflictType });
  } catch (error) {
    log.debug({ error }, 'Conflict recording failed');
  }
}

/** Get conflict resolution recommendations. */
export async function getConflictResolution(
  userId: string,
  withPerson: string
): Promise<{ approaches: string[]; warnings: string[] } | null> {
  try {
    const recommendations = await getConflictRecommendations(userId, withPerson);
    if (recommendations) {
      return { approaches: recommendations.effective, warnings: recommendations.avoid };
    }
    return null;
  } catch (error) {
    log.debug({ error }, 'Conflict recommendations failed');
    return null;
  }
}

/** Record boundary for protective silence. */
export async function recordProtectiveBoundary(
  userId: string,
  topic: string,
  severity: 'never' | 'only_if_they_bring_up' | 'gentle_only' | 'time_sensitive',
  category: string,
  reason?: string
): Promise<void> {
  try {
    await recordBoundary(userId, {
      topic,
      severity,
      category: category as BoundaryCategory,
      reason,
      triggerKeywords: [],
      source: 'user_stated',
    });
    diag.state('🛡️ Protective boundary recorded', { topic, severity });
  } catch (error) {
    log.debug({ error }, 'Boundary recording failed');
  }
}

/** Infer boundary from user reaction (withdrawal, deflection). */
export async function inferBoundaryFromUserReaction(
  userId: string,
  topic: string,
  reaction: 'deflected' | 'went_silent' | 'changed_subject' | 'showed_distress'
): Promise<void> {
  try {
    await inferBoundaryFromReaction(userId, topic, reaction);
    diag.state('🤫 Boundary inferred from reaction', { topic, reaction });
  } catch (error) {
    log.debug({ error }, 'Boundary inference failed');
  }
}

/** Get prep coaching for upcoming calendar event. */
export async function getEventPrepCoaching(
  userId: string,
  event: CalendarEvent
): Promise<{ recommendations: string[] } | null> {
  try {
    const prep = await getPrepRecommendations(userId, event);
    return prep ? { recommendations: prep.suggestions } : null;
  } catch (error) {
    log.debug({ error }, 'Calendar prep coaching failed');
    return null;
  }
}

/** Start recovery tracking for an event. */
export async function startEventRecoveryTracking(
  userId: string,
  eventType: RecoveryEventType,
  intensity: number,
  description?: string
): Promise<void> {
  try {
    await startRecoveryTracking(userId, eventType, intensity, description);
    diag.state('🩹 Recovery tracking started', { eventType, intensity });
  } catch (error) {
    log.debug({ error }, 'Recovery tracking failed');
  }
}

/** Get active recovery events for user. */
export async function getActiveRecoveries(
  userId: string
): Promise<Array<{ type: string; daysSince: number }>> {
  try {
    const events = await getActiveRecoveryEvents(userId);
    return events.map((e) => ({
      type: e.eventType,
      daysSince: Math.floor((Date.now() - e.eventTimestamp) / (1000 * 60 * 60 * 24)),
    }));
  } catch (error) {
    log.debug({ error }, 'Active recoveries fetch failed');
    return [];
  }
}

/** Detect potential shared moment for inside joke memory. */
export function detectSharedMoment(
  transcript: string,
  speaker: 'user' | 'ferni' = 'user'
): { detected: boolean; type?: string; essence?: string } {
  try {
    const moment = detectPotentialMoment(transcript, speaker);
    if (moment && moment.isPotential) {
      return { detected: true, type: moment.type, essence: moment.essence };
    }
    return { detected: false };
  } catch (error) {
    log.debug({ error }, 'Shared moment detection failed');
    return { detected: false };
  }
}
