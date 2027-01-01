/**
 * Communication Intelligence Engine: Response Prediction, Full Analysis & Persistence.
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { cleanForFirestore, getFirestoreDb } from '../firestore-utils.js';
import { detectGottmanPatterns } from './gottman-and-nvc.js';
import {
  analyzeAssertiveness,
  analyzeWarmthCompetence,
  assessFaceThreat,
} from './tone-and-face.js';
import type {
  CommunicationIntelligenceProfile,
  CommunicationStyle,
  MessageAnalysis,
} from './types.js';

const log = createLogger({ module: 'communication-intelligence-engine' });

export function predictResponse(
  message: string,
  context?: {
    relationshipDynamic?: 'equal' | 'superior' | 'subordinate';
    currentTension?: boolean;
    recipientStyle?: CommunicationStyle;
  }
): {
  sentiment: number;
  defensiveness: number;
  cooperation: number;
  likelyMisunderstandings: string[];
} {
  const assertiveness = analyzeAssertiveness(message);
  const faceThreat = assessFaceThreat(message);
  const gottman = detectGottmanPatterns(message);
  const warmthCompetence = analyzeWarmthCompetence(message);

  let sentiment = 0.5;
  let defensiveness = 0;
  let cooperation = 0.5;
  const likelyMisunderstandings: string[] = [];

  if (assertiveness.level === 'passive') {
    cooperation -= 0.1;
    likelyMisunderstandings.push('May not understand the importance or urgency');
  } else if (assertiveness.level === 'aggressive') {
    defensiveness += 0.4;
    sentiment -= 0.3;
    cooperation -= 0.3;
    likelyMisunderstandings.push('May focus on tone rather than content');
  }

  defensiveness += faceThreat.totalThreat * 0.5;
  sentiment -= faceThreat.totalThreat * 0.3;

  if (gottman.detected.length > 0) {
    defensiveness += gottman.detected.length * 0.15;
    sentiment -= gottman.detected.length * 0.15;
    if (gottman.detected.includes('contempt')) {
      sentiment -= 0.2;
      cooperation -= 0.3;
      likelyMisunderstandings.push('Contempt signals may overshadow your message');
    }
  }

  sentiment += (warmthCompetence.warmth - 0.5) * 0.3;
  cooperation += (warmthCompetence.warmth - 0.5) * 0.2;

  if (context?.currentTension) {
    defensiveness += 0.2;
    sentiment -= 0.1;
  }
  if (context?.relationshipDynamic === 'subordinate') {
    defensiveness += 0.1;
  }

  return {
    sentiment: Math.max(-1, Math.min(1, sentiment)),
    defensiveness: Math.max(0, Math.min(1, defensiveness)),
    cooperation: Math.max(0, Math.min(1, cooperation)),
    likelyMisunderstandings,
  };
}

export function analyzeMessage(userId: string, message: string): MessageAnalysis {
  const assertiveness = analyzeAssertiveness(message);
  const warmthCompetence = analyzeWarmthCompetence(message);
  const faceThreat = assessFaceThreat(message);
  const gottman = detectGottmanPatterns(message);
  const predicted = predictResponse(message);

  const suggestions: MessageAnalysis['suggestions'] = [
    ...assertiveness.suggestions.map((improved) => ({
      original: message,
      improved,
      rationale: 'Improve assertiveness balance',
      aspect: 'assertiveness' as const,
    })),
    ...warmthCompetence.adjustments.map((improved) => ({
      original: message,
      improved,
      rationale: 'Balance warmth and competence',
      aspect: 'warmth' as const,
    })),
    ...faceThreat.mitigations.map((improved) => ({
      original: message,
      improved,
      rationale: 'Reduce face threat',
      aspect: 'face_threat' as const,
    })),
    ...gottman.details.flatMap((detail) =>
      detail.alternatives.map((improved) => ({
        original: message,
        improved,
        rationale: `Address ${detail.horseman}`,
        aspect: 'nvc' as const,
      }))
    ),
  ];

  return {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    userId,
    originalMessage: message,
    assertivenessScore: assertiveness.score,
    assertivenessLevel: assertiveness.level,
    warmth: warmthCompetence.warmth,
    competence: warmthCompetence.competence,
    faceThreat: {
      positive: faceThreat.positive,
      negative: faceThreat.negative,
      totalThreat: faceThreat.totalThreat,
      mitigations: faceThreat.mitigations,
    },
    predictedResponse: predicted,
    suggestions: suggestions.slice(0, 5),
    gottmanPatterns: gottman.detected,
    analyzedAt: Date.now(),
  };
}

export async function loadCommunicationProfile(
  userId: string
): Promise<CommunicationIntelligenceProfile | null> {
  const db = getFirestoreDb();
  if (!db) return null;

  try {
    const doc = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('superhuman')
      .doc('communication_intelligence')
      .get();

    if (!doc.exists) return null;
    return doc.data() as CommunicationIntelligenceProfile;
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to load communication profile');
    return null;
  }
}

export async function saveCommunicationProfile(
  profile: CommunicationIntelligenceProfile
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    await db
      .collection('bogle_users')
      .doc(profile.userId)
      .collection('superhuman')
      .doc('communication_intelligence')
      .set(cleanForFirestore({ ...profile, updatedAt: Date.now() }));
    log.debug({ userId: profile.userId }, 'Communication profile saved');
  } catch (error) {
    log.warn(
      { error: String(error), userId: profile.userId },
      'Failed to save communication profile'
    );
  }
}

export async function recordCommunicationOutcome(
  userId: string,
  personName: string,
  outcome: {
    context: string;
    approach: string;
    result: 'positive' | 'neutral' | 'negative';
    learning: string;
  }
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const profile = await loadCommunicationProfile(userId);
    if (!profile) return;

    const relationshipKey = personName.toLowerCase().replace(/\s+/g, '_');
    if (!(relationshipKey in profile.relationships)) {
      profile.relationships[relationshipKey] = {
        relationshipId: relationshipKey,
        userId,
        personName,
        preferredStyle: 'direct',
        responsiveness: 'moderate',
        escalationTriggers: [],
        deescalationStrategies: [],
        horsemenFrequency: { criticism: 0, contempt: 0, defensiveness: 0, stonewalling: 0 },
        repairAttemptSuccess: 0.5,
        effectivePhrases: [],
        phrasesToAvoid: [],
        communicationHistory: [],
        updatedAt: Date.now(),
      };
    }

    profile.relationships[relationshipKey].communicationHistory.push({
      date: Date.now(),
      context: outcome.context,
      approach: outcome.approach,
      outcome: outcome.result,
      learning: outcome.learning,
    });
    profile.relationships[relationshipKey].communicationHistory =
      profile.relationships[relationshipKey].communicationHistory.slice(-20);

    await saveCommunicationProfile(profile);
    log.debug({ userId, personName }, 'Communication outcome recorded');
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to record communication outcome');
  }
}

export async function buildCommunicationIntelligenceContext(userId: string): Promise<string> {
  const profile = await loadCommunicationProfile(userId);
  if (!profile) return '';

  const sections: string[] = [
    '[COMMUNICATION INTELLIGENCE - Better Than Human Precision]',
    'You analyze tone, predict responses, and optimize communication with research-backed frameworks.',
  ];

  if (profile.overApologizing) {
    sections.push(
      '\n**Pattern Alert**: This person tends to over-apologize. Watch for unnecessary "sorry"s.'
    );
  }
  if (profile.hedgingExcessively) {
    sections.push(
      '\n**Pattern Alert**: Excessive hedging detected. May undermine their own messages.'
    );
  }

  const relationshipEntries = Object.entries(profile.relationships).slice(0, 3);
  if (relationshipEntries.length > 0) {
    sections.push('\n**Key Relationship Dynamics**:');
    for (const [, rel] of relationshipEntries) {
      const recentOutcomes = rel.communicationHistory.slice(-3);
      const successRate =
        recentOutcomes.filter((o) => o.outcome === 'positive').length /
        Math.max(1, recentOutcomes.length);
      sections.push(
        `• ${rel.personName}: ${rel.preferredStyle} style, ${Math.round(successRate * 100)}% recent success`
      );
      if (rel.escalationTriggers.length > 0) sections.push(`  Avoid: ${rel.escalationTriggers[0]}`);
      if (rel.effectivePhrases.length > 0) {
        sections.push(`  Works well: "${rel.effectivePhrases[0]}"`);
      }
    }
  }

  if (profile.improvements.length > 0) {
    sections.push('\n**Recent Communication Growth**:');
    for (const imp of profile.improvements.slice(-2)) {
      sections.push(`• ${imp.aspect}: Progressed from "${imp.before}" to "${imp.after}"`);
    }
  }

  sections.push(
    '\nCoach communication naturally. "That phrasing might land better as..." not "My analysis indicates..."'
  );
  return sections.join('\n');
}
