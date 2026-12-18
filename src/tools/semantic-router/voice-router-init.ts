/**
 * Initialization and Firestore embedding cache loading for the voice semantic router.
 *
 * @module tools/semantic-router/voice-router-init
 */

import { flagOn } from '../../config/env-flag.js';
import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { initializeNER, initializeStreamingRouter } from './advanced/index.js';
import { createEmbeddingProvider } from './embedding-providers.js';
import {
  initializeWorkerIntegration,
  warmupEmbeddingsInBackground,
} from './embedding-worker-integration.js';
import { mergeLocaleIntoTools, preloadLocales } from './i18n/index.js';
import { getToolRegistry } from './registry.js';
import { createSemanticRouter, type SemanticRouter } from './router.js';
import {
  allToolDefinitions,
  getAvailableToolDefinitions,
  getToolStats,
} from './tool-definitions/index.js';
import type { EmbeddingProvider, SemanticToolDefinition } from './types.js';

const log = createLogger({ module: 'semantic-router:voice' });

/**
 * Load pre-computed embeddings from Firestore cache in the background (non-blocking).
 */
async function loadCachedEmbeddingsAsync(_embeddingProvider: EmbeddingProvider): Promise<void> {
  try {
    const { getToolEmbeddingIndex, initializeToolEmbeddingIndex } =
      await import('./persistence/index.js');
    await initializeToolEmbeddingIndex();
    const indexService = getToolEmbeddingIndex();

    await indexService.batchGetToolEmbeddings(allToolDefinitions as SemanticToolDefinition[]);
    const stats = indexService.getStats();
    log.info(
      {
        total: stats.totalTools,
        cacheHits: stats.cacheHits,
        firestoreLoads: stats.firestoreLoads,
        computedFresh: stats.computedFresh,
      },
      '☁️ Tool embeddings loaded from Firestore cache'
    );
    if (stats.computedFresh > 0) {
      log.info(
        { computedFresh: stats.computedFresh },
        '📝 New embeddings computed and cached to Firestore'
      );
    }
  } catch (error) {
    log.warn(
      errorFields(error),
      'Failed to load cached embeddings - falling back to pattern/keyword routing'
    );
  }
}

/**
 * Build, register, and initialize a voice SemanticRouter instance.
 */
export async function createAndInitializeVoiceRouter(): Promise<SemanticRouter> {
  const isDev = process.env.NODE_ENV === 'development';
  const startTime = performance.now();
  log.info({ isDev }, 'Initializing voice semantic router...');

  const registry = getToolRegistry();
  const availableTools = getAvailableToolDefinitions();
  log.info(
    {
      totalDefined: allToolDefinitions.length,
      available: availableTools.length,
      excluded: allToolDefinitions.length - availableTools.length,
    },
    '🔧 Tools filtered by capability availability'
  );

  const localizedTools = await mergeLocaleIntoTools(availableTools);
  log.info({ localeToolCount: localizedTools.length }, '🌐 Locale merged into tool definitions');

  registry.registerMany(localizedTools);
  log.info(
    { totalTools: registry.size, byCategory: getToolStats() },
    '✅ Semantic tools registered'
  );

  const router = createSemanticRouter({
    debug: isDev,
    thresholds: {
      autoExecute: 0.85,
      confirm: 0.75,
      hint: 0.55,
      minimum: 0.35,
    },
  });

  const vertexEmbeddingsOn = flagOn('ROUTER_EMBEDDINGS_VERTEX');
  if (vertexEmbeddingsOn) {
    log.info({ isDev }, 'Using Google embeddings (gemini-embedding-001)');
    const embeddingProvider = createEmbeddingProvider('google');
    await router.initialize(embeddingProvider);
    if (!isDev) void loadCachedEmbeddingsAsync(embeddingProvider);
  } else {
    log.debug(
      { isDev },
      'ROUTER_EMBEDDINGS_VERTEX off — initializing router without remote embeddings'
    );
    await router.initialize();
  }

  initializeWorkerIntegration();
  const toolTextsForWarmup = availableTools.map((t) => t.description).filter(Boolean);
  warmupEmbeddingsInBackground(toolTextsForWarmup);
  log.debug({ count: toolTextsForWarmup.length }, '🔥 Embedding warmup queued');

  preloadLocales(['en']).catch(() => undefined);
  initializeNER()
    .then(() => log.info('🔍 NER engine initialized'))
    .catch(() => undefined);

  try {
    initializeStreamingRouter(availableTools as SemanticToolDefinition[]);
    log.info('⚡ Streaming router initialized');
  } catch {
    // Non-fatal
  }

  log.info(
    { durationMs: Math.round(performance.now() - startTime), isDev },
    '✅ Voice router initialized'
  );

  return router;
}
