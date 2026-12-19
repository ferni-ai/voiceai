/**
 * Lifestyle Impact Calculator execution handler for N=1 Personal Analytics.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { LifestyleImpactPrediction } from '../types.js';
import { getUserIdFromContext } from '../firestore-persistence.js';
import { SECTION_DIVIDER } from './stats.js';

const log = getLogger();

interface ImpactEntry {
  readonly domain: string;
  readonly impact: number;
  readonly direction: 'positive' | 'negative' | 'variable';
}

const IMPACT_MATRIX: Record<string, readonly ImpactEntry[]> = {
  habit_add: [
    { domain: 'energy', impact: 15, direction: 'positive' },
    { domain: 'stress', impact: -10, direction: 'negative' },
    { domain: 'time', impact: -5, direction: 'negative' },
    { domain: 'self-efficacy', impact: 20, direction: 'positive' },
  ],
  habit_remove: [
    { domain: 'time', impact: 10, direction: 'positive' },
    { domain: 'stress', impact: -5, direction: 'negative' },
    { domain: 'self-efficacy', impact: -10, direction: 'negative' },
  ],
  sleep_change: [
    { domain: 'energy', impact: 25, direction: 'positive' },
    { domain: 'decisions', impact: 20, direction: 'positive' },
    { domain: 'mood', impact: 20, direction: 'positive' },
    { domain: 'productivity', impact: 15, direction: 'positive' },
    { domain: 'spending', impact: 10, direction: 'positive' },
  ],
  exercise_change: [
    { domain: 'energy', impact: 20, direction: 'positive' },
    { domain: 'mood', impact: 25, direction: 'positive' },
    { domain: 'sleep', impact: 15, direction: 'positive' },
    { domain: 'time', impact: -10, direction: 'negative' },
    { domain: 'spending', impact: 5, direction: 'positive' },
  ],
  diet_change: [
    { domain: 'energy', impact: 15, direction: 'positive' },
    { domain: 'mood', impact: 10, direction: 'positive' },
    { domain: 'spending', impact: -5, direction: 'negative' },
  ],
  schedule_change: [
    { domain: 'stress', impact: 15, direction: 'variable' },
    { domain: 'relationships', impact: 10, direction: 'variable' },
    { domain: 'productivity', impact: 10, direction: 'variable' },
  ],
  work_change: [
    { domain: 'stress', impact: 30, direction: 'variable' },
    { domain: 'income', impact: 20, direction: 'variable' },
    { domain: 'time', impact: 15, direction: 'variable' },
    { domain: 'identity', impact: 20, direction: 'variable' },
    { domain: 'relationships', impact: 10, direction: 'variable' },
  ],
  relationship_change: [
    { domain: 'mood', impact: 30, direction: 'variable' },
    { domain: 'stress', impact: 25, direction: 'variable' },
    { domain: 'time', impact: 20, direction: 'variable' },
    { domain: 'spending', impact: 15, direction: 'variable' },
    { domain: 'social', impact: 25, direction: 'variable' },
  ],
};

const MAGNITUDE_MULTIPLIER: Record<string, number> = {
  small: 0.5,
  medium: 1,
  large: 1.5,
};

function getPetersTake(type: string): string {
  if (type === 'sleep_change') return 'Sleep changes cascade EVERYWHERE. This is high-leverage.';
  if (type === 'exercise_change') {
    return 'Exercise is a keystone. Changes here ripple to mood, sleep, decisions.';
  }
  if (type === 'work_change') {
    return 'Work changes affect identity and stress. Give yourself 3-6 months to adjust.';
  }
  return 'Consider starting small to test the ripple effects before going all-in.';
}

function getScoreVerdict(netScore: number): string {
  if (netScore > 20) return '✅ Strong positive impact predicted. This change compounds well.';
  if (netScore > 0) return '👍 Net positive. Benefits outweigh costs.';
  if (netScore > -10) return '⚠️ Marginal. Consider if the trade-offs are worth it.';
  return '🔴 Net negative. The costs may outweigh benefits.';
}

export function executeCalculateLifestyleImpact(
  params: { change: string; type: string; magnitude: string },
  ctx: unknown
): string {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  const multiplier = MAGNITUDE_MULTIPLIER[params.magnitude] ?? 1;
  const baseImpacts = IMPACT_MATRIX[params.type] ?? IMPACT_MATRIX.habit_add ?? [];
  const impacts = baseImpacts.map((i) => ({
    ...i,
    impact: Math.round(i.impact * multiplier),
  }));

  const positiveImpacts = impacts.filter((i) => i.direction === 'positive' || i.impact > 0);
  const negativeImpacts = impacts.filter((i) => i.direction === 'negative' || i.impact < 0);
  const netScore = impacts.reduce(
    (sum, i) => sum + (i.direction === 'negative' ? -i.impact : i.impact),
    0
  );

  const summary: Pick<LifestyleImpactPrediction, 'change' | 'netImpactScore' | 'recommendation'> = {
    change: params.change,
    netImpactScore: netScore,
    recommendation: getScoreVerdict(netScore),
  };

  log.info(
    { userId, change: summary.change, type: params.type, netScore: summary.netImpactScore },
    '🔄 Lifestyle impact calculated'
  );

  return [
    '🔄 **LIFESTYLE IMPACT PREDICTION**',
    '',
    `Change: "${params.change}"`,
    `Type: ${params.type.replace('_', ' ')} (${params.magnitude})`,
    '',
    SECTION_DIVIDER,
    '🟢 **POSITIVE RIPPLE EFFECTS**',
    SECTION_DIVIDER,
    ...positiveImpacts.map(
      (i) => `• ${i.domain.charAt(0).toUpperCase() + i.domain.slice(1)}: +${String(i.impact)}%`
    ),
    '',
    SECTION_DIVIDER,
    '🔴 **COSTS/TRADE-OFFS**',
    SECTION_DIVIDER,
    ...negativeImpacts.map(
      (i) => `• ${i.domain.charAt(0).toUpperCase() + i.domain.slice(1)}: ${String(i.impact)}%`
    ),
    '',
    SECTION_DIVIDER,
    `📊 **NET IMPACT SCORE: ${netScore > 0 ? '+' : ''}${String(netScore)}**`,
    SECTION_DIVIDER,
    '',
    getScoreVerdict(netScore),
    '',
    SECTION_DIVIDER,
    '⏰ **TIMELINE**',
    SECTION_DIVIDER,
    '',
    '• Week 1-2: Initial adjustment (may feel harder)',
    '• Week 3-4: Adaptation phase',
    '• Month 2+: Ripple effects manifest',
    '',
    SECTION_DIVIDER,
    "💡 **PETER'S TAKE**",
    SECTION_DIVIDER,
    '',
    getPetersTake(params.type),
  ].join('\n');
}
