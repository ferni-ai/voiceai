/**
 * Prosody analysis, emotion/trajectory score boosts, and routing explanation
 * builders for the voice semantic router.
 *
 * @module tools/semantic-router/voice-routing-boosts
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  generateRoutingExplanation,
  performBetterThanHumanAnalysis,
  recordEmotionalDataPoint,
  type BetterThanHumanAnalysis,
  type RoutingExplanation,
  type VoiceProsodySignals,
} from './advanced/index.js';
import { applyEmotionBoosts, type EmotionContext } from './emotion-routing-boost.js';
import { applyTrajectoryBoosts, type EmotionalArc } from './trajectory-routing-boost.js';
import type { SemanticRouterResult } from './types.js';
import type { VoiceRouterContext, VoiceRouterResult } from './voice-router-types.js';

const log = createLogger({ module: 'semantic-router:voice' });

export interface ProsodyRoutingSignals {
  prosodyBoost?: VoiceRouterResult['prosodyBoost'];
  paceAnalysis?: VoiceRouterResult['paceAnalysis'];
  emotionalArc?: VoiceRouterResult['emotionalArc'];
  suggestedIntervention?: VoiceRouterResult['suggestedIntervention'];
}

/**
 * Analyze voice prosody, speaking pace, and emotional arc signals, and record
 * any detected emotional data point without logging or storing raw caller words.
 */
export function analyzeVoiceProsodySignals(context: VoiceRouterContext): ProsodyRoutingSignals {
  let prosodyBoost: VoiceRouterResult['prosodyBoost'];
  let paceAnalysis: VoiceRouterResult['paceAnalysis'];
  let emotionalArc: VoiceRouterResult['emotionalArc'];
  let suggestedIntervention: VoiceRouterResult['suggestedIntervention'];

  if (context.voiceProsody || context.wordsPerMinute) {
    const prosodySignals: VoiceProsodySignals = {
      stressLevel: context.voiceProsody?.stressLevel ?? 0,
      arousal: context.voiceProsody?.arousal ?? 0.5,
      valence: context.voiceProsody?.valence ?? 0,
      wordsPerMinute: context.wordsPerMinute,
      anxietyMarkers: context.voiceProsody?.anxietyMarkers,
      voiceTremor: context.voiceProsody?.voiceTremor,
      breathingPattern: context.voiceProsody?.breathingPattern,
    };

    const analysis: BetterThanHumanAnalysis = performBetterThanHumanAnalysis(
      context.userId,
      prosodySignals,
      context.wordsPerMinute
    );

    prosodyBoost = {
      boostedTools: analysis.toolBoost.boostedTools,
      suppressedTools: analysis.toolBoost.suppressedTools,
      reason: analysis.toolBoost.reason,
      confidence: analysis.toolBoost.confidence,
    };

    paceAnalysis = analysis.paceAnalysis;

    if (analysis.recentEmotionalState) {
      emotionalArc = {
        dominantEmotion: analysis.recentEmotionalState.dominantEmotion,
        trend: analysis.recentEmotionalState.trend as 'improving' | 'declining' | 'stable',
        needsAttention: analysis.recentEmotionalState.needsAttention,
      };
    }

    if (analysis.suggestedIntervention) {
      suggestedIntervention = analysis.suggestedIntervention;
    }

    log.debug(
      {
        boostedTools: prosodyBoost.boostedTools.slice(0, 3),
        pace: paceAnalysis?.pace,
        emotionalTrend: emotionalArc?.trend,
        hasIntervention: !!suggestedIntervention,
      },
      '🧠 Better Than Human analysis complete'
    );
  }

  if (context.detectedEmotion) {
    recordEmotionalDataPoint(
      context.userId,
      context.detectedEmotion.emotion,
      context.detectedEmotion.intensity,
      context.detectedEmotion.valence,
      context.detectedEmotion.source // no snippet of the words: this history goes to Firestore
    );
  }

  return { prosodyBoost, paceAnalysis, emotionalArc, suggestedIntervention };
}

/**
 * Apply emotion and emotional-trajectory boosts to routing match confidences in place.
 */
export function applyEmotionAndTrajectoryBoosts(
  routingResult: SemanticRouterResult,
  context: VoiceRouterContext,
  emotionalArc?: VoiceRouterResult['emotionalArc']
): void {
  if (routingResult.matches.length > 0 && context.detectedEmotion) {
    const emotionContext: EmotionContext = {
      primary: context.detectedEmotion.emotion,
      intensity: context.detectedEmotion.intensity,
    };
    const scoredMatches = routingResult.matches.map((m) => ({
      toolId: m.toolId,
      score: m.confidence,
      domain: m.metadata?.domain as string | undefined,
      category: m.metadata?.category as string | undefined,
    }));
    const boostedMatches = applyEmotionBoosts(scoredMatches, emotionContext);
    for (const match of routingResult.matches) {
      const boosted = boostedMatches.find((b) => b.toolId === match.toolId);
      if (boosted) match.confidence = boosted.score;
    }
    routingResult.matches.sort((a, b) => b.confidence - a.confidence);
    log.debug(
      { emotion: emotionContext.primary, matchCount: routingResult.matches.length },
      '🎭 Applied emotion-based tool boosts'
    );
  }

  if (routingResult.matches.length > 0 && emotionalArc) {
    const trajectoryArc: EmotionalArc = {
      id: `${context.sessionId}_arc`,
      type: 'mood',
      direction:
        emotionalArc.trend === 'improving'
          ? 'rising'
          : emotionalArc.trend === 'declining'
            ? 'falling'
            : 'stable',
      intensity: emotionalArc.needsAttention ? 'high' : 'medium',
      durationDays: 1,
      startedAt: new Date().toISOString(),
    };
    const scoredMatches = routingResult.matches.map((m) => ({
      toolId: m.toolId,
      score: m.confidence,
      domain: m.metadata?.domain as string | undefined,
      category: m.metadata?.category as string | undefined,
    }));
    const boostedMatches = applyTrajectoryBoosts(scoredMatches, [trajectoryArc]);
    for (const match of routingResult.matches) {
      const boosted = boostedMatches.find((b) => b.toolId === match.toolId);
      if (boosted) match.confidence = boosted.score;
    }
    routingResult.matches.sort((a, b) => b.confidence - a.confidence);
    log.debug(
      { trajectory: trajectoryArc.direction, needsAttention: emotionalArc.needsAttention },
      '📈 Applied trajectory-based tool boosts'
    );
  }
}

/**
 * Build a transparent routing explanation from the top routing match and factors.
 */
export function buildExecuteRoutingExplanation(
  toolId: string,
  confidence: number,
  routingResult: SemanticRouterResult,
  contextEnhancements: VoiceRouterResult['contextEnhancements'],
  prosodyBoost: VoiceRouterResult['prosodyBoost']
): RoutingExplanation {
  const matchReason = routingResult.matches[0]?.matchReason || '';
  const matchedPhrases = matchReason.includes('Pattern:')
    ? [matchReason.split('Pattern: ')[1]?.split(';')[0]?.replace(/"/g, '')]
    : undefined;
  const matchedKeywords = matchReason.includes('Keywords:')
    ? matchReason.split('Keywords: ')[1]?.split(';')[0]?.split(', ')
    : undefined;

  return generateRoutingExplanation(
    toolId,
    confidence,
    {
      matchedPhrases: matchedPhrases?.filter(Boolean),
      matchedKeywords: matchedKeywords?.filter(Boolean),
      entityMatches: contextEnhancements
        ? Object.entries(contextEnhancements.resolvedPronouns).map(([k, v]) => ({
            type: k,
            value: v,
          }))
        : undefined,
      userVocabulary: false,
      emotionBoost: prosodyBoost && prosodyBoost.boostedTools.includes(toolId),
    },
    routingResult.matches.slice(1).map((m) => ({ toolId: m.toolId, confidence: m.confidence }))
  );
}
