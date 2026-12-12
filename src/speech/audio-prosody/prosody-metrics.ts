/**
 * Prosody Metrics for Audio Prosody
 *
 * Session-scoped metrics for prosody analysis: record, read and clear.
 * Kept apart from session-management.ts so the analyzer can record metrics
 * without importing the module that constructs analyzers.
 */

import type { MetricsState, ProsodyMetrics, VoiceEmotion, VoiceEmotionResult } from './types.js';

// ============================================================================
// PROSODY METRICS TRACKING
// ============================================================================

/**
 * Session-scoped metrics storage
 */
const sessionMetrics = new Map<string, MetricsState>();

/**
 * Get metrics for a specific session's prosody analysis
 */
export function getProsodyMetrics(sessionId: string): ProsodyMetrics {
  const metrics = sessionMetrics.get(sessionId);

  if (!metrics || metrics.totalAnalyses === 0) {
    return {
      totalAnalyses: 0,
      successfulDetections: 0,
      detectionRate: 0,
      averageConfidence: 0,
      dominantEmotion: null,
    };
  }

  // Find dominant emotion
  let dominantEmotion: VoiceEmotion | null = null;
  let maxCount = 0;
  metrics.emotionCounts.forEach((count, emotion) => {
    if (count > maxCount) {
      maxCount = count;
      dominantEmotion = emotion;
    }
  });

  return {
    totalAnalyses: metrics.totalAnalyses,
    successfulDetections: metrics.successfulDetections,
    detectionRate: metrics.successfulDetections / metrics.totalAnalyses,
    averageConfidence:
      metrics.successfulDetections > 0 ? metrics.confidenceSum / metrics.successfulDetections : 0,
    dominantEmotion,
  };
}

/**
 * Internal function to record prosody analysis
 */
export function recordProsodyAnalysisInternal(
  sessionId: string,
  result: VoiceEmotionResult | null
): void {
  let metrics = sessionMetrics.get(sessionId);

  if (!metrics) {
    metrics = {
      totalAnalyses: 0,
      successfulDetections: 0,
      confidenceSum: 0,
      emotionCounts: new Map(),
    };
    sessionMetrics.set(sessionId, metrics);
  }

  metrics.totalAnalyses++;

  if (result && result.confidence > 0.3) {
    metrics.successfulDetections++;
    metrics.confidenceSum += result.confidence;

    const count = metrics.emotionCounts.get(result.primary) || 0;
    metrics.emotionCounts.set(result.primary, count + 1);
  }
}

/**
 * Record a prosody analysis result for metrics (public API)
 */
export function recordProsodyAnalysis(sessionId: string, result: VoiceEmotionResult | null): void {
  recordProsodyAnalysisInternal(sessionId, result);
}

/**
 * Clear metrics for a specific session
 */
export function clearProsodyMetrics(sessionId: string): void {
  sessionMetrics.delete(sessionId);
}
