/**
 * Better Than Human (BTH) signal detection helpers.
 *
 * Detects user delight/achievement, Ferni vulnerability expressions,
 * meta-relationship commentary, and temporal memory insights.
 *
 * @module BthSignalDetectors
 */

import { STRESS_NEEDS_SPACE } from '../../config/emotion-thresholds.js';

const DELIGHT_PATTERNS = [
  /i got (the|a) (job|promotion|raise|offer)/i,
  /i (passed|aced|nailed|crushed) (the|my)/i,
  /we('re| are) (pregnant|having a baby|engaged|getting married)/i,
  /i('m| am) so (happy|excited|thrilled|proud)/i,
  /guess what[!?]/i,
  /great news/i,
  /can('t| not) believe it/i,
];

const SARCASM_PATTERNS = [
  /great,? (another|more|just what)/i,
  /oh (great|wonderful|perfect),? (so|now)/i,
  /just (great|wonderful|perfect)/i,
  /(yeah|sure),? (that's )?(great|wonderful)/i,
  /how (great|wonderful|fantastic)\.{3}/i,
];

const THIRD_PERSON_PATTERNS = [
  /\b(he|she|they|my (friend|sister|brother|mom|dad|boss|coworker))\b.*(got|got a|passed|aced)/i,
  /\b(his|her|their)\b.*(promotion|job|raise|offer)/i,
  /\bdid you (hear|know) (about|that)\b/i,
];

const VULNERABILITY_PATTERNS = [
  /i('m| am) not (sure|certain)/i,
  /i (might|may|could) be wrong/i,
  /i (don't|do not) (know|have all the answers)/i,
  /i('m| am) still (learning|figuring)/i,
  /honestly,? i('m| am) (not sure|uncertain)/i,
  /i realize i/i,
  /that('s| is) a good question.* i/i,
];

const META_RELATIONSHIP_PATTERNS = [
  /i (really )?(appreciate|value|love) (how|that|when)/i,
  /our (conversations?|relationship|friendship|time together)/i,
  /i('ve| have) (noticed|seen) (how|that) you('ve| have)/i,
  /you('ve| have) (come|grown|changed) (so|a long) (far|way|much)/i,
  /i feel (close|connected|honored) to/i,
];

const TEMPORAL_PATTERNS = [
  /remember (when|that time|how)/i,
  /(last|a few) (week|month|year)s?( ago| back)?( you)?/i,
  /the (first|last) time (we|you)/i,
  /back (when|in)/i,
  /you (mentioned|said|told me) (earlier|before|last time)/i,
];

const TECHNICAL_CONTEXT_PATTERNS = [
  /i('m| am) not sure (how|what) (the|this|that) (api|code|function|method|syntax)/i,
  /i don't (know|have) (the|that) (api|code|documentation|spec)/i,
  /technically|implementation|configuration|syntax|parameter/i,
  /let me (check|look that up|find out)/i,
  /i('ll| will) need to (look|check|verify)/i,
];

const EMOTIONAL_VULNERABILITY_PATTERNS = [
  /i('m| am) not sure (what|how) (you|to help you|to support|the best way)/i,
  /i don't (have|know) all the answers (when it comes to|about|for) (life|feelings|emotions|relationships)/i,
  /this (is|feels) (hard|difficult) (to|for) (me|even) (to )?know/i,
  /honestly,? (i'm|i am) (unsure|uncertain) (how|what) (you|to)/i,
  /i (might|may) be wrong (about|on) this,? but/i,
  /i realize (i|that i) (don't|may not) (fully )?understand/i,
];

/**
 * Detect if user message contains delight/achievement (simple version).
 * @deprecated Use detectUserDelightWithContext for better accuracy
 */
export function detectUserDelight(userMessage: string): boolean {
  return DELIGHT_PATTERNS.some((pattern) => pattern.test(userMessage));
}

/** Context-aware delight detection result. */
export interface DelightDetectionResult {
  detected: boolean;
  confidence: number;
  rejectionReason?: 'sarcasm' | 'third_person' | 'negative_context' | 'no_match';
  trigger?: string;
}

/**
 * Context-aware delight detection filtering sarcasm, third-person references,
 * and negative emotional context.
 */
export function detectUserDelightWithContext(
  userMessage: string,
  emotionalContext?: { sentiment?: 'positive' | 'negative' | 'neutral'; intensity?: number }
): DelightDetectionResult {
  if (SARCASM_PATTERNS.some((pattern) => pattern.test(userMessage))) {
    return { detected: false, confidence: 0, rejectionReason: 'sarcasm' };
  }

  if (THIRD_PERSON_PATTERNS.some((pattern) => pattern.test(userMessage))) {
    return { detected: false, confidence: 0, rejectionReason: 'third_person' };
  }

  if (
    emotionalContext?.sentiment === 'negative' &&
    (emotionalContext.intensity ?? 0) > STRESS_NEEDS_SPACE
  ) {
    return { detected: false, confidence: 0, rejectionReason: 'negative_context' };
  }

  for (const pattern of DELIGHT_PATTERNS) {
    if (pattern.test(userMessage)) {
      let confidence = 0.8;
      if (/\bi\b/i.test(userMessage)) {
        confidence += 0.1;
      }
      if (userMessage.includes('!')) {
        confidence += 0.05;
      }
      if (emotionalContext?.sentiment === 'positive') {
        confidence += 0.05;
      }
      return {
        detected: true,
        confidence: Math.min(confidence, 1.0),
        trigger: pattern.source,
      };
    }
  }

  return { detected: false, confidence: 0, rejectionReason: 'no_match' };
}

function categorizeVulnerabilityType(
  response: string
): 'uncertainty' | 'admission' | 'reflection' | 'growth' {
  if (/not (sure|certain)|might be wrong/i.test(response)) {
    return 'uncertainty';
  }
  if (/don't (know|have)/i.test(response)) {
    return 'admission';
  }
  if (/realize|still (learning|figuring)/i.test(response)) {
    return 'reflection';
  }
  return 'growth';
}

/**
 * Detect if Ferni's response contains vulnerability expression.
 * @deprecated Use detectVulnerabilityWithContext for topic-aware detection
 */
export function detectVulnerabilityInResponse(ferniResponse: string): {
  detected: boolean;
  type: 'uncertainty' | 'admission' | 'reflection' | 'growth';
} {
  for (const pattern of VULNERABILITY_PATTERNS) {
    if (pattern.test(ferniResponse)) {
      return { detected: true, type: categorizeVulnerabilityType(ferniResponse) };
    }
  }
  return { detected: false, type: 'uncertainty' };
}

/** Context-aware vulnerability detection result. */
export interface VulnerabilityDetectionResult {
  detected: boolean;
  type: 'uncertainty' | 'admission' | 'reflection' | 'growth';
  confidence: number;
  isEmotional: boolean;
  rejectionReason?: 'technical_context' | 'no_match';
}

/**
 * Context-aware vulnerability detection distinguishing technical uncertainty
 * from genuine emotional vulnerability.
 */
export function detectVulnerabilityWithContext(
  ferniResponse: string,
  userTopic?: string
): VulnerabilityDetectionResult {
  const isTechnicalContext =
    TECHNICAL_CONTEXT_PATTERNS.some((p) => p.test(ferniResponse)) ||
    Boolean(userTopic && /(api|code|bug|error|config|setup|install|deploy)/i.test(userTopic));

  if (isTechnicalContext) {
    const hasEmotionalVulnerability = EMOTIONAL_VULNERABILITY_PATTERNS.some((p) =>
      p.test(ferniResponse)
    );
    if (!hasEmotionalVulnerability) {
      return {
        detected: false,
        type: 'uncertainty',
        confidence: 0,
        isEmotional: false,
        rejectionReason: 'technical_context',
      };
    }
  }

  if (EMOTIONAL_VULNERABILITY_PATTERNS.some((p) => p.test(ferniResponse))) {
    return {
      detected: true,
      type: categorizeVulnerabilityType(ferniResponse),
      confidence: 0.9,
      isEmotional: true,
    };
  }

  for (const pattern of VULNERABILITY_PATTERNS) {
    if (pattern.test(ferniResponse)) {
      return {
        detected: true,
        type: categorizeVulnerabilityType(ferniResponse),
        confidence: 0.7,
        isEmotional: !isTechnicalContext,
      };
    }
  }

  return {
    detected: false,
    type: 'uncertainty',
    confidence: 0,
    isEmotional: false,
    rejectionReason: 'no_match',
  };
}

/** Detect if Ferni's response contains meta-relationship commentary. */
export function detectMetaRelationship(ferniResponse: string): boolean {
  return META_RELATIONSHIP_PATTERNS.some((pattern) => pattern.test(ferniResponse));
}

/** Detect if Ferni's response contains temporal insight. */
export function detectTemporalInsight(ferniResponse: string): boolean {
  return TEMPORAL_PATTERNS.some((pattern) => pattern.test(ferniResponse));
}
