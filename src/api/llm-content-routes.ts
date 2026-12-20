/**
 * LLM Dynamic Content API Routes
 *
 * Exposes metrics and stats for the LLM dynamic content generation system.
 * Useful for monitoring hit rates, cache performance, and debugging.
 *
 * @module api/llm-content-routes
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  getContentMetrics,
  getContentCacheStats,
  getMetricsSummary,
  resetContentMetrics,
} from '../services/llm-dynamic-content.js';
import { getLogger } from '../utils/safe-logger.js';
import { requireAdmin } from './auth-middleware.js';
import { verifySchedulerRequest } from './scheduled-jobs/scheduler-auth.js';

const log = getLogger();

// ============================================================================
// ROUTE HANDLER
// ============================================================================

async function dispatchEvalFlywheelGate(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (!(await requireAdmin(req, res))) return true;
  const { handleFrontierEvalFlywheelRoute } =
    await import('../servers/api/routes/frontier-eval-flywheel.js');
  return handleFrontierEvalFlywheelRoute(req, res);
}

/**
 * Handle LLM content metrics routes
 */
export async function handleLLMContentRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  // Only handle our routes
  if (!pathname.startsWith('/api/llm-content')) {
    return false;
  }

  // Set JSON content type
  res.setHeader('Content-Type', 'application/json');

  try {
    if (pathname === '/api/llm-content/eval-flywheel-gate' && req.method === 'POST') {
      return await dispatchEvalFlywheelGate(req, res);
    }

    if (req.method === 'GET' && !(await requireAdmin(req, res))) return true;

    // GET /api/llm-content/metrics - Detailed metrics (admin only)
    if (pathname === '/api/llm-content/metrics' && req.method === 'GET') {
      const metrics = getContentMetrics();
      const cacheStats = getContentCacheStats();

      const response = {
        success: true,
        metrics: {
          ...metrics,
          hitRate:
            metrics.totalRequests > 0
              ? `${(((metrics.llmHits + metrics.cacheHits) / metrics.totalRequests) * 100).toFixed(
                  1
                )}%`
              : '0%',
          cacheHitRate:
            metrics.totalRequests > 0
              ? `${((metrics.cacheHits / metrics.totalRequests) * 100).toFixed(1)}%`
              : '0%',
          llmHitRate:
            metrics.totalRequests > 0
              ? `${((metrics.llmHits / metrics.totalRequests) * 100).toFixed(1)}%`
              : '0%',
          templateFallbackRate:
            metrics.totalRequests > 0
              ? `${((metrics.templateFallbacks / metrics.totalRequests) * 100).toFixed(1)}%`
              : '0%',
        },
        cache: cacheStats,
        timestamp: Date.now(),
      };

      res.statusCode = 200;
      res.end(JSON.stringify(response, null, 2));
      return true;
    }

    // GET /api/llm-content/summary - Quick summary string (admin only)
    if (pathname === '/api/llm-content/summary' && req.method === 'GET') {
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, summary: getMetricsSummary() }));
      return true;
    }

    // GET /api/llm-content/stats - Cache stats only (admin only)
    if (pathname === '/api/llm-content/stats' && req.method === 'GET') {
      res.statusCode = 200;
      res.end(
        JSON.stringify({ success: true, cache: getContentCacheStats(), timestamp: Date.now() })
      );
      return true;
    }

    // Scheduler-only endpoints: reset changes state and prewarm spends LLM
    // tokens, and both were open to any caller.
    if (
      (pathname === '/api/llm-content/reset' || pathname === '/api/llm-content/prewarm') &&
      req.method === 'POST'
    ) {
      const auth = await verifySchedulerRequest(req, pathname);
      if (!auth.ok) {
        log.warn({ pathname, reason: auth.reason }, 'LLM content job request refused');
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return true;
      }
    }

    // POST /api/llm-content/reset - Reset metrics (Cloud Scheduler)
    if (pathname === '/api/llm-content/reset' && req.method === 'POST') {
      resetContentMetrics();
      log.info('LLM content metrics reset via API');

      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, message: 'Metrics reset' }));
      return true;
    }

    // POST /api/llm-content/prewarm - Background cache warming (Cloud Scheduler)
    if (pathname === '/api/llm-content/prewarm' && req.method === 'POST') {
      try {
        const { prewarmContent } = await import('../services/llm-dynamic-content.js');

        // All personas to pre-warm
        const personas = ['ferni', 'peter', 'maya', 'alex', 'jordan', 'nayan'];

        // High-priority content types used frequently in conversations
        const contentTypes = [
          'thinking_phrase',
          'greeting',
          'closing',
          'empathetic_reflection',
          'active_listening',
          'encouragement',
          'celebration',
          'proactive_starter',
          'transition',
        ] as const;

        const contexts = personas.flatMap((personaId) =>
          contentTypes.map((contentType) => ({
            contentType,
            personaId,
            metadata: { prewarmSource: 'scheduled' },
          }))
        );

        await prewarmContent(contexts);

        log.info(
          { personas: personas.length, types: contentTypes.length, total: contexts.length },
          '🔥 Scheduled cache pre-warm complete'
        );

        res.statusCode = 200;
        res.end(
          JSON.stringify({
            success: true,
            message: 'Cache pre-warmed',
            prewarmed: contexts.length,
          })
        );
        return true;
      } catch (error) {
        log.error({ error: String(error) }, 'Scheduled prewarm failed');
        res.statusCode = 500;
        res.end(JSON.stringify({ success: false, error: 'Prewarm failed' }));
        return true;
      }
    }

    // 404 for unknown sub-routes
    res.statusCode = 404;
    res.end(JSON.stringify({ success: false, error: 'Not found' }));
    return true;
  } catch (error) {
    log.error({ error: String(error) }, 'LLM content routes error');
    res.statusCode = 500;
    res.end(JSON.stringify({ success: false, error: 'Internal server error' }));
    return true;
  }
}

export default handleLLMContentRoutes;
