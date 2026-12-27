/**
 * Tool execution feedback loop and router metrics for the voice semantic router.
 *
 * Tracks per-tool success/failure/correction rates, rolling latency/confidence
 * averages, and historical performance confidence adjustments.
 *
 * @module tools/semantic-router/voice-feedback-loop
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { handleExplicitCorrection } from './advanced/index.js';
import type {
  RouterMetrics,
  ToolExecutionOutcome,
  ToolFeedbackStats,
} from './voice-router-types.js';

const log = createLogger({ module: 'semantic-router:voice' });

const metrics: RouterMetrics = {
  totalRoutes: 0,
  autoExecuted: 0,
  hinted: 0,
  conversations: 0,
  avgLatencyMs: 0,
  toolUsage: {},
};

const feedbackStats = new Map<string, ToolFeedbackStats>();
const feedbackHistory: Array<ToolExecutionOutcome & { timestamp: number; sessionId: string }> = [];
const MAX_FEEDBACK_HISTORY = 500;

export function readRouterMetrics(): RouterMetrics {
  return { ...metrics };
}

export function clearRouterMetrics(): void {
  metrics.totalRoutes = 0;
  metrics.autoExecuted = 0;
  metrics.hinted = 0;
  metrics.conversations = 0;
  metrics.avgLatencyMs = 0;
  metrics.toolUsage = {};
}

export async function recordFeedbackOutcome(
  sessionId: string,
  outcome: ToolExecutionOutcome
): Promise<void> {
  const { toolId, success, wasCorrection, intendedToolId, executionTimeMs, routingConfidence } =
    outcome;

  let stats = feedbackStats.get(toolId);
  if (!stats) {
    stats = {
      totalExecutions: 0,
      successCount: 0,
      failureCount: 0,
      correctionCount: 0,
      avgExecutionTimeMs: 0,
      avgRoutingConfidence: 0,
      confusionMatrix: {},
      lastUpdated: Date.now(),
    };
    feedbackStats.set(toolId, stats);
  }

  stats.totalExecutions++;
  if (success) {
    stats.successCount++;
  } else {
    stats.failureCount++;
  }
  if (wasCorrection) {
    stats.correctionCount++;
    if (intendedToolId) {
      stats.confusionMatrix[intendedToolId] = (stats.confusionMatrix[intendedToolId] || 0) + 1;
    }
  }

  const alpha = 0.1;
  stats.avgExecutionTimeMs =
    stats.avgExecutionTimeMs * (1 - alpha) + executionTimeMs * alpha || executionTimeMs;
  stats.avgRoutingConfidence =
    stats.avgRoutingConfidence * (1 - alpha) + routingConfidence * alpha || routingConfidence;
  stats.lastUpdated = Date.now();

  feedbackHistory.push({
    ...outcome,
    timestamp: Date.now(),
    sessionId,
  });

  while (feedbackHistory.length > MAX_FEEDBACK_HISTORY) {
    feedbackHistory.shift();
  }

  if (wasCorrection) {
    log.warn(
      {
        sessionId,
        toolId,
        intendedToolId,
        routingConfidence,
        correctionRate: ((stats.correctionCount / stats.totalExecutions) * 100).toFixed(1) + '%',
      },
      '⚠️ Tool routing correction recorded - user wanted different tool'
    );

    if (intendedToolId) {
      try {
        await handleExplicitCorrection('anonymous', '', toolId, intendedToolId);
      } catch (error) {
        log.debug(errorFields(error), 'Failed to record correction for learning');
      }
    }
  } else if (!success) {
    log.warn(
      {
        sessionId,
        toolId,
        errorMessageLength: outcome.errorMessage?.length,
        failureRate: ((stats.failureCount / stats.totalExecutions) * 100).toFixed(1) + '%',
      },
      '❌ Tool execution failed'
    );
  } else {
    log.debug(
      {
        toolId,
        executionTimeMs,
        successRate: ((stats.successCount / stats.totalExecutions) * 100).toFixed(1) + '%',
      },
      '✅ Tool execution recorded'
    );
  }
}

export function readToolFeedbackStats(toolId: string): ToolFeedbackStats | null {
  return feedbackStats.get(toolId) || null;
}

export function readAllToolFeedbackStats(): Record<string, ToolFeedbackStats> {
  const result: Record<string, ToolFeedbackStats> = {};
  for (const [toolId, stats] of feedbackStats.entries()) {
    result[toolId] = { ...stats };
  }
  return result;
}

export function computeFeedbackSummary(): {
  totalExecutions: number;
  overallSuccessRate: number;
  overallCorrectionRate: number;
  avgExecutionTimeMs: number;
  toolsWithHighCorrectionRate: Array<{ toolId: string; correctionRate: number }>;
  recentFeedbackCount: number;
} {
  let totalExecutions = 0;
  let totalSuccess = 0;
  let totalCorrections = 0;
  let totalExecutionTime = 0;
  const toolsWithHighCorrectionRate: Array<{ toolId: string; correctionRate: number }> = [];

  for (const [toolId, stats] of feedbackStats.entries()) {
    totalExecutions += stats.totalExecutions;
    totalSuccess += stats.successCount;
    totalCorrections += stats.correctionCount;
    totalExecutionTime += stats.avgExecutionTimeMs * stats.totalExecutions;

    const correctionRate =
      stats.totalExecutions > 10 ? stats.correctionCount / stats.totalExecutions : 0;
    if (correctionRate > 0.1) {
      toolsWithHighCorrectionRate.push({ toolId, correctionRate });
    }
  }

  return {
    totalExecutions,
    overallSuccessRate: totalExecutions > 0 ? totalSuccess / totalExecutions : 0,
    overallCorrectionRate: totalExecutions > 0 ? totalCorrections / totalExecutions : 0,
    avgExecutionTimeMs: totalExecutions > 0 ? totalExecutionTime / totalExecutions : 0,
    toolsWithHighCorrectionRate: toolsWithHighCorrectionRate.sort(
      (a, b) => b.correctionRate - a.correctionRate
    ),
    recentFeedbackCount: feedbackHistory.length,
  };
}

export function computeToolConfidenceAdjustment(toolId: string): number {
  const stats = feedbackStats.get(toolId);
  if (!stats || stats.totalExecutions < 5) {
    return 1.0;
  }

  const successRate = stats.successCount / stats.totalExecutions;
  const correctionRate = stats.correctionCount / stats.totalExecutions;

  if (successRate > 0.95 && correctionRate < 0.02) return 1.1;
  if (successRate > 0.9 && correctionRate < 0.05) return 1.05;
  if (correctionRate > 0.2) return 0.85;
  if (correctionRate > 0.1 || successRate < 0.7) return 0.9;
  return 1.0;
}

export function clearFeedbackStats(): void {
  feedbackStats.clear();
  feedbackHistory.length = 0;
}
