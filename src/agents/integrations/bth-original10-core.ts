/**
 * Original 10 Better-Than-Human Core Turn Detectors:
 * Commitment Keeper, Capacity Guardian, Values Alignment, and Dream Keeper.
 *
 * Extracted from better-than-human-integration.ts; accesses L3:growth strictly via
 * the `services/superhuman/index.ts` bounded-context barrel.
 *
 * @module agents/integrations/bth-original10-core
 */

import { createLogger } from '../../utils/safe-logger.js';
import { diag } from '../../services/diagnostic-logger.js';
import { instrumentCommitmentDetection } from '../../services/better-than-human-validation/index.js';
import {
  assessBurnoutRisk,
  detectCommitment,
  detectDream,
  detectEnergyLevel,
  detectOvercommitment,
  detectValue,
  findDormantDreams,
  getFollowUpsForUser,
  recordDreamMention,
  recordEnergyReading,
  recordValueMention,
  saveCommitment,
  type BurnoutAssessment,
  type Commitment,
  type CommitmentFollowUp,
  type DreamReminder,
  type EnergyLevel,
} from '../../services/superhuman/index.js';

const log = createLogger({ module: 'BetterThanHumanIntegration' });

type CommitmentDetectionResult = ReturnType<typeof detectCommitment>;

/** Process transcript for commitment detection (promises, intentions, goals, decisions). */
export async function processCommitmentDetection(
  userId: string,
  transcript: string,
  topic?: string,
  sessionId?: string
): Promise<CommitmentDetectionResult | null> {
  if (!userId || !transcript) return null;
  try {
    const result = detectCommitment(transcript, userId, { topic });
    if (result.detected && result.commitment) {
      const now = Date.now();
      const fullCommitment: Omit<Commitment, 'id'> = {
        ...result.commitment,
        createdAt: now,
        lastMentioned: now,
        followUpAfter: now + 24 * 60 * 60 * 1000,
        status: 'active',
        followUpCount: 0,
      };
      await saveCommitment(fullCommitment);
      if (sessionId) {
        instrumentCommitmentDetection(userId, sessionId, transcript, result);
      }
      diag.state('📝 Commitment detected', {
        type: result.commitment.type,
        summaryChars: result.commitment.summary?.length ?? 0,
        confidence: result.confidence,
      });
    }
    return result;
  } catch (error) {
    log.debug({ error }, 'Commitment detection failed');
    return null;
  }
}

/** Get commitment follow-ups that should be surfaced this session. */
export async function getCommitmentFollowUps(userId: string): Promise<CommitmentFollowUp[]> {
  try {
    return await getFollowUpsForUser(userId);
  } catch (error) {
    log.debug({ error }, 'Getting commitment follow-ups failed');
    return [];
  }
}

/** Process voice/transcript for energy level detection and burnout risk. */
export async function processEnergyDetection(
  userId: string,
  _sessionId: string,
  transcript: string,
  voiceSignals?: { emotion?: string; arousal?: number; speechRate?: number }
): Promise<{
  energy?: { level: EnergyLevel; score: number };
  overcommitted?: boolean;
  burnoutRisk?: BurnoutAssessment;
} | null> {
  if (!userId) return null;
  try {
    const result: {
      energy?: { level: EnergyLevel; score: number };
      overcommitted?: boolean;
      burnoutRisk?: BurnoutAssessment;
    } = {};

    const energyResult = detectEnergyLevel(transcript, voiceSignals);
    result.energy = { level: energyResult.level, score: energyResult.score };
    result.overcommitted = detectOvercommitment(transcript);

    await recordEnergyReading(userId, {
      energyLevel: energyResult.level,
      energyScore: energyResult.score,
      detectedFrom: voiceSignals ? ['voice', 'text'] : ['text'],
      indicators: energyResult.indicators,
    });

    if (energyResult.level === 'low' || energyResult.level === 'depleted' || result.overcommitted) {
      result.burnoutRisk = await assessBurnoutRisk(userId);
      if (result.burnoutRisk.risk === 'high' || result.burnoutRisk.risk === 'critical') {
        diag.state('🔋 Burnout risk detected', {
          risk: result.burnoutRisk.risk,
          riskScore: result.burnoutRisk.riskScore,
        });
      }
    }
    return result;
  } catch (error) {
    log.debug({ error }, 'Energy detection failed');
    return null;
  }
}

/** Process transcript for stated values detection. */
export async function processValuesDetection(
  userId: string,
  transcript: string,
  _topic?: string
): Promise<{
  valueDetected?: { category: string; statement: string };
  conflictDetected?: { statedValue: string; conflictingAction: string };
} | null> {
  if (!userId || !transcript) return null;
  try {
    const result: {
      valueDetected?: { category: string; statement: string };
      conflictDetected?: { statedValue: string; conflictingAction: string };
    } = {};
    const valueResult = detectValue(transcript);
    if (valueResult) {
      result.valueDetected = {
        category: valueResult.category,
        statement: valueResult.statement,
      };
      await recordValueMention(userId, valueResult);
      diag.state('💎 Value detected', { category: valueResult.category });
    }
    return result;
  } catch (error) {
    log.debug({ error }, 'Values detection failed');
    return null;
  }
}

/** Process transcript for dream/aspiration detection and dormant dream surfacing. */
export async function processDreamDetection(
  userId: string,
  transcript: string
): Promise<{
  dreamDetected?: { type: string; summary: string };
  dormantDreams?: DreamReminder[];
} | null> {
  if (!userId || !transcript) return null;
  try {
    const result: {
      dreamDetected?: { type: string; summary: string };
      dormantDreams?: DreamReminder[];
    } = {};
    const dreamResult = detectDream(transcript);
    if (dreamResult) {
      result.dreamDetected = { type: dreamResult.type, summary: dreamResult.statement };
      await recordDreamMention(userId, dreamResult);
      diag.state('✨ Dream detected', { type: dreamResult.type });
    }
    result.dormantDreams = await findDormantDreams(userId);
    return result;
  } catch (error) {
    log.debug({ error }, 'Dream detection failed');
    return null;
  }
}
