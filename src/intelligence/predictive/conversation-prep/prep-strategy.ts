/**
 * Conversation Preparation Strategy Helpers
 *
 * Pure helpers for generating conversation openings, proactive/warmup/avoid
 * topic lists, relevant history context, and optimal pacing.
 *
 * @module intelligence/predictive/conversation-prep/prep-strategy
 */

import type {
  ConversationPreparation,
  PredictedTopic,
  UserPreparationProfile,
} from '../conversation-preparation.js';

function formatTimeAgo(timestamp: number): string {
  const days = Math.floor((Date.now() - timestamp) / (1000 * 60 * 60 * 24));
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'last week';
  return `${Math.floor(days / 7)} weeks ago`;
}

export function generateOpening(
  emotionalState: ConversationPreparation['predictedEmotionalState'],
  needs: ConversationPreparation['predictedNeeds'],
  context: { knownTopic?: string }
): ConversationPreparation['suggestedOpening'] {
  const primaryNeed = needs[0]?.need;
  const emotion = emotionalState.primaryEmotion;

  let phrase: string;
  let rationale: string;
  const alternatives: string[] = [];

  if (context.knownTopic) {
    phrase = `So, ${context.knownTopic}... tell me what's on your mind.`;
    rationale = 'Direct opening for known topic';
    alternatives.push(`I've been thinking about you and ${context.knownTopic}. How are you?`);
  } else if (primaryNeed === 'validation') {
    phrase = `How are you really doing?`;
    rationale = 'Open-ended to allow for sharing';
    alternatives.push(`What's going on with you?`);
  } else if (primaryNeed === 'celebration') {
    phrase = `Something feels different! Tell me what's happening.`;
    rationale = 'Invites sharing of good news';
    alternatives.push(`I sense something good - what's up?`);
  } else if (primaryNeed === 'processing') {
    phrase = `Take your time... what's been on your mind?`;
    rationale = 'Creates space for working through thoughts';
    alternatives.push(`I'm here to think through things with you.`);
  } else if (primaryNeed === 'reassurance' || emotion === 'anxious') {
    phrase = `Hey. I'm here. How are you?`;
    rationale = 'Grounding, calm presence';
    alternatives.push(`Take a breath. I'm listening.`);
  } else if (primaryNeed === 'venting') {
    phrase = `What do you need to get off your chest?`;
    rationale = 'Direct permission to release';
    alternatives.push(`I'm all ears. Let it out.`);
  } else {
    phrase = `What's on your mind today?`;
    rationale = 'Neutral, open invitation';
    alternatives.push(`How's your world?`, `What's brewing for you?`);
  }

  return { phrase, rationale, alternatives };
}

export function identifyProactiveTopics(
  profile: UserPreparationProfile,
  predictedTopics: PredictedTopic[],
  context: { externalEvents?: string[] }
): ConversationPreparation['topicsToProactivelyRaise'] {
  const proactive: ConversationPreparation['topicsToProactivelyRaise'] = [];

  for (const [topic, pattern] of profile.recurringTopics) {
    if (pattern.avgIntensity > 0.6 && pattern.resolutionRate < 0.3) {
      const lastOccurrence = profile.topicHistory
        .filter((t) => t.topic === topic)
        .sort((a, b) => b.timestamp - a.timestamp)[0];
      if (!lastOccurrence) continue;

      const daysSince = (Date.now() - lastOccurrence.timestamp) / (1000 * 60 * 60 * 24);
      if (daysSince > 7 && !lastOccurrence.userInitiated) {
        proactive.push({
          topic,
          why: `High emotional importance (${Math.round(pattern.avgIntensity * 100)}%) but rarely resolved`,
          approach: 'Gently create space without forcing',
          timing: 'when_ready',
          sensitivity: 'high',
        });
      }
    }
  }

  const unresolvedFollowUps = profile.topicHistory
    .filter((t) => t.followUpNeeded && !t.resolved)
    .filter((t) => !predictedTopics.some((p) => p.topic === t.topic));

  for (const followUp of unresolvedFollowUps.slice(0, 2)) {
    proactive.push({
      topic: followUp.topic,
      why: 'Follow-up needed from previous conversation',
      approach: `How did ${followUp.topic} go?`,
      timing: 'middle',
      sensitivity: 'moderate',
    });
  }

  if (context.externalEvents) {
    for (const event of context.externalEvents) {
      proactive.push({
        topic: event,
        why: 'External event may be affecting them',
        approach: 'Check in about impact',
        timing: 'when_ready',
        sensitivity: 'moderate',
      });
    }
  }

  return proactive.slice(0, 3);
}

export function identifyWarmupTopics(profile: UserPreparationProfile): string[] {
  const warmup: string[] = [];
  const lightTopics = profile.topicHistory
    .filter((t) => t.emotionalIntensity < 0.4)
    .map((t) => t.topic);

  const topicCounts = new Map<string, number>();
  for (const topic of lightTopics) {
    topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1);
  }

  const sortedLight = Array.from(topicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([topic]) => topic);

  warmup.push(...sortedLight);
  if (warmup.length < 2) {
    warmup.push('how their day has been', 'recent small wins');
  }

  return warmup;
}

export function identifyTopicsToAvoid(
  profile: UserPreparationProfile
): ConversationPreparation['topicsToAvoid'] {
  const avoid: ConversationPreparation['topicsToAvoid'] = [];
  const recentNegatives = profile.outcomes
    .filter((o) => o.satisfactionLevel < 0.3)
    .flatMap((o) => o.topicsDiscussed);

  const negativeCounts = new Map<string, number>();
  for (const topic of recentNegatives) {
    negativeCounts.set(topic, (negativeCounts.get(topic) || 0) + 1);
  }

  for (const [topic, count] of negativeCounts) {
    if (count >= 2) {
      avoid.push({
        topic,
        reason: 'Has led to negative outcomes recently',
      });
    }
  }

  return avoid;
}

export function gatherRelevantContext(
  profile: UserPreparationProfile,
  predictedTopics: PredictedTopic[]
): ConversationPreparation['relevantContext'] {
  const context: ConversationPreparation['relevantContext'] = [];

  for (const topic of predictedTopics) {
    const history = profile.topicHistory
      .filter((t) => t.topic === topic.topic)
      .sort((a, b) => b.timestamp - a.timestamp)[0];

    if (history) {
      context.push({
        fact: `Last discussed "${topic.topic}" ${formatTimeAgo(history.timestamp)}`,
        importance: 0.7,
        shouldMention: false,
      });

      if (history.unresolvedAspects.length > 0) {
        context.push({
          fact: `Unresolved: ${history.unresolvedAspects.join(', ')}`,
          importance: 0.8,
          shouldMention: true,
        });
      }
    }
  }

  return context.slice(0, 5);
}

export function determinePacing(
  emotionalState: ConversationPreparation['predictedEmotionalState'],
  needs: ConversationPreparation['predictedNeeds']
): ConversationPreparation['pacing'] {
  const primaryNeed = needs[0]?.need;
  const emotion = emotionalState.primaryEmotion;

  let recommendedLength: 'brief' | 'normal' | 'extended' = 'normal';
  let energyLevel: 'calm' | 'moderate' | 'energetic' = 'moderate';
  let depthLevel: 'surface' | 'moderate' | 'deep' = 'moderate';

  if (primaryNeed === 'processing' || primaryNeed === 'reflection') {
    recommendedLength = 'extended';
    depthLevel = 'deep';
    energyLevel = 'calm';
  } else if (primaryNeed === 'venting') {
    recommendedLength = 'extended';
    energyLevel = 'moderate';
    depthLevel = 'moderate';
  } else if (primaryNeed === 'celebration') {
    energyLevel = 'energetic';
    depthLevel = 'surface';
  } else if (primaryNeed === 'reassurance' || emotion === 'anxious') {
    energyLevel = 'calm';
    depthLevel = 'moderate';
  }

  return { recommendedLength, energyLevel, depthLevel };
}
