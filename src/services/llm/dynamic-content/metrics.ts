/**
 * Request, cache-hit, fallback, and latency metrics for the LLM Dynamic Content Generator.
 *
 * @module services/llm/dynamic-content/metrics
 */

import type { ContentMetrics, ContentType } from './types.js';

const metrics: ContentMetrics = {
  totalRequests: 0,
  llmHits: 0,
  cacheHits: 0,
  templateFallbacks: 0,
  llmFailures: 0,
  avgLatencyMs: 0,
  byType: {},
  lastReset: Date.now(),
};

let totalLatencyMs = 0;
let latencyCount = 0;

export function recordContentMetric(
  contentType: ContentType,
  outcome: 'cache_hit' | 'llm_hit' | 'fallback' | 'failure',
  latencyMs?: number
): void {
  metrics.totalRequests++;

  if (!(contentType in metrics.byType)) {
    metrics.byType[contentType] = {
      requests: 0,
      llmHits: 0,
      cacheHits: 0,
      fallbacks: 0,
      avgLatencyMs: 0,
    };
  }
  const typeMetrics = metrics.byType[contentType];
  typeMetrics.requests++;

  switch (outcome) {
    case 'cache_hit':
      metrics.cacheHits++;
      typeMetrics.cacheHits++;
      break;
    case 'llm_hit':
      metrics.llmHits++;
      typeMetrics.llmHits++;
      if (latencyMs !== undefined) {
        totalLatencyMs += latencyMs;
        latencyCount++;
        metrics.avgLatencyMs = Math.round(totalLatencyMs / latencyCount);

        const typeLatencyCount = typeMetrics.llmHits;
        const prevTotal = typeMetrics.avgLatencyMs * (typeLatencyCount - 1);
        typeMetrics.avgLatencyMs = Math.round((prevTotal + latencyMs) / typeLatencyCount);
      }
      break;
    case 'fallback':
      metrics.templateFallbacks++;
      typeMetrics.fallbacks++;
      break;
    case 'failure':
      metrics.llmFailures++;
      break;
  }
}

export function getContentMetrics(): ContentMetrics {
  return { ...metrics, byType: { ...metrics.byType } };
}

export function resetContentMetrics(): void {
  metrics.totalRequests = 0;
  metrics.llmHits = 0;
  metrics.cacheHits = 0;
  metrics.templateFallbacks = 0;
  metrics.llmFailures = 0;
  metrics.avgLatencyMs = 0;
  metrics.byType = {};
  metrics.lastReset = Date.now();
  totalLatencyMs = 0;
  latencyCount = 0;
}

export function getMetricsSummary(): string {
  const hitRate =
    metrics.totalRequests > 0
      ? (((metrics.llmHits + metrics.cacheHits) / metrics.totalRequests) * 100).toFixed(1)
      : '0.0';
  const cacheRate =
    metrics.totalRequests > 0
      ? ((metrics.cacheHits / metrics.totalRequests) * 100).toFixed(1)
      : '0.0';

  return `LLM Content: ${metrics.totalRequests} req, ${hitRate}% success (${cacheRate}% cache), ${metrics.avgLatencyMs}ms avg latency`;
}
