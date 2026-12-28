/**
 * Voice-agent turn & dashboard handlers for Performance API Routes,
 * backed by BigQuery `call_events` + `turn_metrics` when local RAM has 0 events.
 *
 * @module api/performance-voice-handlers
 */
import type { ServerResponse } from 'http';
import { getTriggerAnalytics } from '../intelligence/context-builders/dynamic-trigger-utils.js';
import { getSemanticAnalytics } from '../intelligence/triggers/index.js';
import { readVoiceDashboardFromBq } from '../services/analytics/bq-admin-call-readers.js';
import {
  getGlobalPerformanceSummary,
  getReliabilityDashboard,
  getSpeculativeTTSMetrics,
  getToolCacheMetrics,
  PERFORMANCE_THRESHOLDS,
} from '../services/performance-metrics.js';
import { sendJSON } from './helpers.js';

export async function handlePerformanceTurns(res: ServerResponse): Promise<boolean> {
  const turnMetrics = getGlobalPerformanceSummary();
  if (turnMetrics.totalTurns > 0) {
    sendJSON(res, {
      ...turnMetrics,
      thresholds: PERFORMANCE_THRESHOLDS,
      hasRealData: true,
      dataSource: 'memory',
    });
    return true;
  }

  const bq = await readVoiceDashboardFromBq(24);
  if (bq) {
    sendJSON(res, {
      ...turnMetrics,
      totalTurns: bq.totalTurns,
      avgTurnMs: bq.avgTurnMs,
      slowTurnPercentage: bq.slowTurnPercentage,
      p50TurnMs: bq.p50TurnMs,
      p90TurnMs: bq.p90TurnMs,
      thresholds: PERFORMANCE_THRESHOLDS,
      hasRealData: true,
      dataSource: 'bigquery',
    });
    return true;
  }

  sendJSON(res, {
    ...turnMetrics,
    avgTurnMs: null,
    slowTurnPercentage: null,
    thresholds: PERFORMANCE_THRESHOLDS,
    hasRealData: false,
    dataSource: 'unavailable',
  });
  return true;
}

const emptySemanticSummary = {
  hybridMatches: 0,
  semanticOnly: 0,
  patternOnly: 0,
  avgSemanticScore: '0.000',
  avgPatternScore: '0.000',
  avgProcessingMs: '0.00',
};

export async function handlePerformanceVoiceDashboard(res: ServerResponse): Promise<boolean> {
  const turnMetrics = getGlobalPerformanceSummary();
  const toolCache = getToolCacheMetrics();
  const tts = getSpeculativeTTSMetrics();
  const reliability = getReliabilityDashboard();
  const triggers = getTriggerAnalytics();
  const semanticTriggers = getSemanticAnalytics();
  const hasLocalActivity =
    turnMetrics.totalTurns > 0 || toolCache.hits + toolCache.misses > 0 || tts.totalRequests > 0;

  if (hasLocalActivity) {
    sendJSON(res, {
      hasRealData: true,
      dataSource: 'memory',
      summary: {
        avgTurnMs: turnMetrics.avgTurnMs,
        slowTurnPercentage: turnMetrics.slowTurnPercentage,
        toolCacheHitRate:
          toolCache.hits + toolCache.misses > 0
            ? `${((toolCache.hits / (toolCache.hits + toolCache.misses)) * 100).toFixed(1)}%`
            : 'N/A',
        ttsCacheHitRate:
          tts.totalRequests > 0
            ? `${(((tts.cacheHits + tts.speculativeHits) / tts.totalRequests) * 100).toFixed(1)}%`
            : 'N/A',
        totalEstimatedSavingsMs: toolCache.totalSavedMs + tts.savedLatencyMs,
        toolSuccessRate: reliability.summary.overallSuccessRate,
        openCircuits: reliability.summary.openCircuits,
        triggersChecked: triggers.summary.totalChecked,
        triggersMatched: triggers.summary.totalMatched,
        triggersFired: triggers.summary.totalFired,
        triggerMatchRate: `${(triggers.summary.matchRate * 100).toFixed(1)}%`,
        triggerFireRate: `${(triggers.summary.fireRate * 100).toFixed(1)}%`,
        semanticHybridMatches: semanticTriggers.totalHybridMatches,
        semanticAvgScore: semanticTriggers.averageSemanticScore.toFixed(3),
        semanticAvgProcessingMs: semanticTriggers.averageProcessingMs.toFixed(2),
      },
      turns: turnMetrics,
      toolCache,
      speculativeTts: tts,
      reliability: reliability.summary,
      triggers: {
        summary: triggers.summary,
        topTriggers: triggers.byTrigger.slice(0, 5),
        topBuilders: triggers.byBuilder.slice(0, 5),
        semantic: {
          hybridMatches: semanticTriggers.totalHybridMatches,
          semanticOnly: semanticTriggers.totalSemanticOnly,
          patternOnly: semanticTriggers.totalPatternOnly,
          avgSemanticScore: semanticTriggers.averageSemanticScore.toFixed(3),
          avgPatternScore: semanticTriggers.averagePatternScore.toFixed(3),
          avgProcessingMs: semanticTriggers.averageProcessingMs.toFixed(2),
        },
      },
      thresholds: PERFORMANCE_THRESHOLDS,
    });
    return true;
  }

  const bq = await readVoiceDashboardFromBq(24);
  if (bq) {
    sendJSON(res, {
      hasRealData: true,
      dataSource: 'bigquery',
      summary: {
        avgTurnMs: bq.avgTurnMs,
        slowTurnPercentage: bq.slowTurnPercentage,
        toolCacheHitRate: 'N/A',
        ttsCacheHitRate: 'N/A',
        totalEstimatedSavingsMs: 0,
        toolSuccessRate: null,
        toolCallsTotal: bq.toolCallsTotal,
        turnsWithTools: bq.turnsWithTools,
        openCircuits: 0,
        triggersChecked: 0,
        triggersMatched: 0,
        triggersFired: 0,
        triggerMatchRate: 'N/A',
        triggerFireRate: 'N/A',
        semanticHybridMatches: 0,
        semanticAvgScore: '0.000',
        semanticAvgProcessingMs: '0.00',
      },
      turns: {
        ...turnMetrics,
        totalTurns: bq.totalTurns,
        avgTurnMs: bq.avgTurnMs,
        slowTurnPercentage: bq.slowTurnPercentage,
        p50TurnMs: bq.p50TurnMs,
        p90TurnMs: bq.p90TurnMs,
        avgSttMs: bq.avgSttMs,
        avgLlmFirstTokenMs: bq.avgLlmFirstTokenMs,
        avgTtsFirstAudioMs: bq.avgTtsFirstAudioMs,
      },
      toolCache,
      speculativeTts: tts,
      reliability: reliability.summary,
      bigquery: bq,
      triggers: {
        summary: triggers.summary,
        topTriggers: [],
        topBuilders: [],
        semantic: emptySemanticSummary,
      },
      thresholds: PERFORMANCE_THRESHOLDS,
    });
    return true;
  }

  sendJSON(res, {
    hasRealData: false,
    dataSource: 'unavailable',
    summary: {
      avgTurnMs: null,
      slowTurnPercentage: null,
      toolCacheHitRate: 'N/A',
      ttsCacheHitRate: 'N/A',
      totalEstimatedSavingsMs: 0,
      toolSuccessRate: null,
      openCircuits: null,
      triggersChecked: 0,
      triggersMatched: 0,
      triggersFired: 0,
      triggerMatchRate: 'N/A',
      triggerFireRate: 'N/A',
      semanticHybridMatches: 0,
      semanticAvgScore: '0.000',
      semanticAvgProcessingMs: '0.00',
    },
    turns: turnMetrics,
    toolCache,
    speculativeTts: tts,
    reliability: reliability.summary,
    triggers: {
      summary: triggers.summary,
      topTriggers: [],
      topBuilders: [],
      semantic: emptySemanticSummary,
    },
    thresholds: PERFORMANCE_THRESHOLDS,
  });
  return true;
}
