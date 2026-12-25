/**
 * First-Turn & Predictive Context Injections
 *
 * Runs predictive intelligence (every turn) alongside first-turn-only context
 * sources (team huddle, outreach bridge, cross-channel context, pending
 * background results) in parallel with per-source timeouts.
 *
 * @module agents/processors/context-injection/first-turn-context
 */

import { diag } from '../../../services/diagnostic-logger.js';
import { getPredictiveIntelligenceContext } from '../../../intelligence/predictive/index.js';
import type { ContextInjection } from '../types.js';

const FIRST_TURN_TIMEOUT_MS = 150;

export interface FirstTurnContextInput {
  userId: string | undefined;
  isFirstTurn: boolean;
  currentEmotion: string;
  currentTopic: string | undefined;
  loadTeamHuddleContent: (userId: string) => Promise<string | null>;
}

function contextSourceFailed(source: string, error: unknown): null {
  diag.warn('Context source failed', { source, error: String(error) });
  return null;
}

function withinBudget<T>(source: string, ms: number, work: Promise<T | null>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      diag.info('Context source missed its first-turn budget', { source, budgetMs: ms });
      resolve(null);
    }, ms);
  });
  return Promise.race([work, budget]).finally(() => clearTimeout(timer));
}

async function fetchTeamHuddleInjection(
  userId: string,
  loadTeamHuddleContent: (userId: string) => Promise<string | null>
): Promise<ContextInjection | null> {
  const content = await loadTeamHuddleContent(userId);
  if (content) {
    return { category: 'team_huddle', content, priority: 78 };
  }
  return null;
}

async function fetchOutreachBridgeInjection(userId: string): Promise<ContextInjection | null> {
  const { buildOutreachBridgeInjection } =
    await import('../../../services/outreach/conversation-context-bridge.js');
  const bridgeInjection = await buildOutreachBridgeInjection(userId);
  if (bridgeInjection) {
    return {
      category: 'outreach_bridge',
      content: bridgeInjection.content,
      priority: bridgeInjection.priority,
    };
  }
  return null;
}

async function fetchCrossChannelInjection(userId: string): Promise<ContextInjection | null> {
  const { getActiveUserContext, formatContextForVoiceCall } =
    await import('../../../services/session/session-summary.js');
  const activeContext = await getActiveUserContext(userId);
  if (activeContext) {
    const crossChannelContext = formatContextForVoiceCall(activeContext);
    if (crossChannelContext && crossChannelContext.length > 50) {
      return { category: 'cross_channel', content: crossChannelContext, priority: 75 };
    }
  }
  return null;
}

async function fetchPendingResultsInjection(userId: string): Promise<ContextInjection | null> {
  const { buildAllPendingResultsContext } =
    await import('../../../intelligence/context-builders/external/pending-call-results.js');
  const pendingResultsContext = await buildAllPendingResultsContext(userId);
  if (pendingResultsContext) {
    return {
      category: 'pending_background_results',
      content: pendingResultsContext,
      priority: 90,
    };
  }
  return null;
}

/** Run predictive intelligence + first-turn parallel context builders with budgets. */
export async function buildFirstTurnAndPredictiveInjections(
  input: FirstTurnContextInput
): Promise<ContextInjection[]> {
  const { userId, isFirstTurn, currentEmotion, currentTopic, loadTeamHuddleContent } = input;
  const injections: ContextInjection[] = [];

  const firstTurnResults = await Promise.allSettled([
    userId
      ? getPredictiveIntelligenceContext(userId, { currentEmotion, currentTopic }).catch(
          (error: unknown) => contextSourceFailed('predictive', error)
        )
      : Promise.resolve(null),
    userId && isFirstTurn
      ? withinBudget(
          'team_huddle',
          FIRST_TURN_TIMEOUT_MS,
          fetchTeamHuddleInjection(userId, loadTeamHuddleContent)
        ).catch((error: unknown) => contextSourceFailed('team_huddle', error))
      : Promise.resolve(null),
    userId && isFirstTurn
      ? withinBudget(
          'outreach_bridge',
          FIRST_TURN_TIMEOUT_MS,
          fetchOutreachBridgeInjection(userId)
        ).catch((error: unknown) => contextSourceFailed('outreach_bridge', error))
      : Promise.resolve(null),
    userId && isFirstTurn
      ? withinBudget(
          'cross_channel',
          FIRST_TURN_TIMEOUT_MS,
          fetchCrossChannelInjection(userId)
        ).catch((error: unknown) => contextSourceFailed('cross_channel', error))
      : Promise.resolve(null),
    userId && isFirstTurn
      ? withinBudget(
          'pending_background_results',
          FIRST_TURN_TIMEOUT_MS,
          fetchPendingResultsInjection(userId)
        ).catch((error: unknown) => contextSourceFailed('pending_background_results', error))
      : Promise.resolve(null),
  ]);

  const [predictiveResult, ...firstTurnOnlyResults] = firstTurnResults;

  if (predictiveResult.status === 'fulfilled' && predictiveResult.value) {
    injections.push({ category: 'predictive', content: predictiveResult.value, priority: 80 });
  }

  for (const result of firstTurnOnlyResults) {
    if (result.status === 'fulfilled' && result.value) {
      injections.push(result.value);
    }
  }

  if (isFirstTurn) {
    const settled = firstTurnOnlyResults.filter((r) => r.status === 'fulfilled' && r.value).length;
    const timedOut = firstTurnOnlyResults.filter(
      (r) => r.status === 'rejected' || (r.status === 'fulfilled' && !r.value)
    ).length;
    diag.debug('First-turn parallel context complete', { settled, timedOut });
  }

  return injections;
}
