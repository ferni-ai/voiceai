/**
 * Decision recording and outcome tracking handlers for N=1 Personal Analytics.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { DecisionRecord } from '../types.js';
import {
  getUserIdFromContext,
  loadDecisions,
  saveDecision,
  updateDecision,
} from '../firestore-persistence.js';
import { getDayName, toolFailure, type AnalyticsToolResult } from './stats.js';

const log = getLogger();

export interface RecordDecisionParams {
  decision: string;
  domain: DecisionRecord['domain'];
  sleepHours?: number;
  stressLevel?: number;
  energyLevel?: number;
  tags?: string[];
}

export interface RecordDecisionOutcomeParams {
  decisionKeywords: string;
  wasReversed: boolean;
  satisfaction: number;
}

export async function executeRecordDecision(
  params: RecordDecisionParams,
  ctx: unknown
): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are to track this.';

  const now = new Date();
  const record: DecisionRecord = {
    id: `dec_${String(Date.now())}`,
    userId,
    timestamp: now,
    decision: params.decision,
    domain: params.domain,
    context: {
      timeOfDay: now.getHours(),
      dayOfWeek: now.getDay(),
      sleepHours: params.sleepHours,
      stressLevel: params.stressLevel,
      energyLevel: params.energyLevel,
    },
    tags: params.tags ?? [],
  };

  try {
    await saveDecision(userId, record);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to save decision');
    return toolFailure('Had trouble saving that decision. Try again?');
  }

  log.info({ userId, domain: params.domain }, '📝 Decision recorded for quality tracking');

  return [
    '✅ Decision recorded!',
    '',
    `📝 "${params.decision}"`,
    `🏷️ Domain: ${params.domain}`,
    `⏰ Time: ${now.toLocaleTimeString()} (${getDayName(now.getDay())})`,
    params.sleepHours !== undefined && params.sleepHours > 0
      ? `😴 Sleep: ${String(params.sleepHours)} hours`
      : '',
    params.stressLevel !== undefined && params.stressLevel > 0
      ? `😰 Stress: ${String(params.stressLevel)}/10`
      : '',
    params.energyLevel !== undefined && params.energyLevel > 0
      ? `⚡ Energy: ${String(params.energyLevel)}/10`
      : '',
    '',
    "I'll track this. Come back later to record the outcome!",
    '',
    '**Pro tip:** After a few days, tell me if you reversed this decision or how satisfied you are with it.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executeRecordDecisionOutcome(
  params: RecordDecisionOutcomeParams,
  ctx: unknown
): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  let userDecisions: DecisionRecord[];
  try {
    userDecisions = await loadDecisions(userId);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to load decisions');
    return toolFailure('Had trouble loading your decisions. Try again?');
  }

  const keywords = params.decisionKeywords.toLowerCase().split(' ');
  const matchingDecision = userDecisions.find((d) =>
    keywords.some((k) => d.decision.toLowerCase().includes(k))
  );

  if (matchingDecision === undefined) {
    const recent = userDecisions
      .slice(-5)
      .map((d) => `"${d.decision.slice(0, 30)}..."`)
      .join(', ');
    return `I couldn't find a decision matching "${params.decisionKeywords}". Recent decisions: ${recent}`;
  }

  const daysSince = Math.floor(
    (Date.now() - new Date(matchingDecision.timestamp).getTime()) / (1000 * 60 * 60 * 24)
  );
  matchingDecision.outcome = {
    wasReversed: params.wasReversed,
    reversedWithin: params.wasReversed ? daysSince : undefined,
    satisfaction: params.satisfaction,
    recordedAt: new Date(),
  };

  try {
    await updateDecision(userId, matchingDecision.id, { outcome: matchingDecision.outcome });
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to update decision outcome');
  }

  const emoji = params.satisfaction >= 7 ? '🎉' : params.satisfaction >= 4 ? '👍' : '📝';
  const timestamp = new Date(matchingDecision.timestamp);

  return [
    `${emoji} Outcome recorded!`,
    '',
    `📝 Decision: "${matchingDecision.decision}"`,
    `📅 Made: ${timestamp.toLocaleDateString()} (${String(daysSince)} days ago)`,
    params.wasReversed ? '🔄 Reversed' : '✅ Held firm',
    `⭐ Satisfaction: ${String(params.satisfaction)}/10`,
    '',
    '**Context when you decided:**',
    `• Time: ${String(matchingDecision.context.timeOfDay)}:00 (${getDayName(matchingDecision.context.dayOfWeek)})`,
    matchingDecision.context.sleepHours !== undefined && matchingDecision.context.sleepHours > 0
      ? `• Sleep: ${String(matchingDecision.context.sleepHours)} hours`
      : '',
    matchingDecision.context.stressLevel !== undefined && matchingDecision.context.stressLevel > 0
      ? `• Stress: ${String(matchingDecision.context.stressLevel)}/10`
      : '',
    '',
    'This data helps me find your best decision-making conditions!',
  ]
    .filter(Boolean)
    .join('\n');
}
