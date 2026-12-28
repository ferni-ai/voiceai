/**
 * Session warm-start cache and priming for the voice semantic router.
 *
 * Pre-warms deep context and frequent tool preferences before the first
 * user turn so cold sessions do not degrade first-turn routing.
 *
 * @module tools/semantic-router/voice-warm-start
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getDeepContext, updateContextWithInput } from './advanced/index.js';
import type { WarmStartContext } from './voice-router-types.js';

const log = createLogger({ module: 'semantic-router:voice' });

const warmStartedSessions = new Map<string, { timestamp: number; context: WarmStartContext }>();
const WARM_START_TTL_MS = 30 * 60 * 1000; // 30 minutes

function cleanupWarmStartCache(): void {
  const now = Date.now();
  for (const [sessionId, entry] of warmStartedSessions.entries()) {
    if (now - entry.timestamp > WARM_START_TTL_MS) {
      warmStartedSessions.delete(sessionId);
    }
  }
}

export async function runWarmStartSession(
  context: WarmStartContext,
  ensureInitialized: () => Promise<void>
): Promise<{
  success: boolean;
  preloadedTools: string[];
  primedTopics: string[];
}> {
  const startTime = performance.now();

  try {
    await ensureInitialized();

    const preloadedTools: string[] = [];
    const primedTopics: string[] = [];

    if (context.recentTopics?.length) {
      const deepContext = getDeepContext(context.sessionId);
      for (const topic of context.recentTopics) {
        updateContextWithInput(
          context.sessionId,
          `Thinking about ${topic}`,
          deepContext.currentTurn
        );
        primedTopics.push(topic);
      }
      log.debug(
        { sessionId: context.sessionId, topics: primedTopics },
        '🔥 Warm-start: Primed deep context with recent topics'
      );
    }

    if (context.frequentTools?.length) {
      for (const toolId of context.frequentTools.slice(0, 5)) {
        preloadedTools.push(toolId);
      }
      log.debug(
        { sessionId: context.sessionId, tools: preloadedTools },
        '🔥 Warm-start: Pre-loaded frequent tools'
      );
    }

    if (context.lastSessionContext?.lastTool) {
      const lastTool = context.lastSessionContext.lastTool;
      if (!preloadedTools.includes(lastTool)) {
        preloadedTools.push(lastTool);
      }
    }

    warmStartedSessions.set(context.sessionId, {
      timestamp: Date.now(),
      context,
    });

    cleanupWarmStartCache();

    const duration = performance.now() - startTime;
    log.info(
      {
        sessionId: context.sessionId,
        userId: context.userId,
        preloadedToolsCount: preloadedTools.length,
        primedTopicsCount: primedTopics.length,
        durationMs: Math.round(duration),
      },
      '🔥 Session warm-started for optimal first-turn routing'
    );

    return {
      success: true,
      preloadedTools,
      primedTopics,
    };
  } catch (error) {
    log.warn(
      { ...errorFields(error), sessionId: context.sessionId },
      'Warm-start failed (non-fatal, will use cold start)'
    );
    return {
      success: false,
      preloadedTools: [],
      primedTopics: [],
    };
  }
}

export function hasWarmStartSession(sessionId: string): boolean {
  const entry = warmStartedSessions.get(sessionId);
  if (!entry) return false;

  if (Date.now() - entry.timestamp > WARM_START_TTL_MS) {
    warmStartedSessions.delete(sessionId);
    return false;
  }

  return true;
}

export function readWarmStartContext(sessionId: string): WarmStartContext | null {
  const entry = warmStartedSessions.get(sessionId);
  if (!entry || Date.now() - entry.timestamp > WARM_START_TTL_MS) {
    return null;
  }
  return entry.context;
}

export function deleteWarmStartSession(sessionId: string): void {
  warmStartedSessions.delete(sessionId);
}
