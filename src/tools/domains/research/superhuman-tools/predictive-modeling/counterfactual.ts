/**
 * Counterfactual Analyzer execution handler for Predictive Personal Modeling.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { CounterfactualAnalysis } from '../types.js';
import { getUserIdFromContext } from '../firestore-persistence.js';

const log = getLogger();

const SECTION_DIVIDER = '═══════════════════════════════════';

const DOMAIN_PATTERNS: Record<
  string,
  { factors: readonly string[]; uncertainties: readonly string[] }
> = {
  financial: {
    factors: [
      'Market conditions during the period',
      'Opportunity cost of capital',
      'Tax implications',
      'Emotional cost of the alternative',
    ],
    uncertainties: [
      'Future market movements are unpredictable',
      'Your behavior might have changed with different choice',
      'External factors could have shifted',
    ],
  },
  career: {
    factors: [
      'Skills developed vs. skills missed',
      'Network effects',
      'Income trajectory',
      'Life satisfaction impact',
    ],
    uncertainties: [
      'The alternative path had its own challenges',
      'Grass often seems greener',
      'You might have made different subsequent choices',
    ],
  },
  health: {
    factors: [
      'Physical outcome differences',
      'Time investment comparison',
      'Sustainability of each approach',
      'Mental health impact',
    ],
    uncertainties: [
      'Individual response varies significantly',
      'Adherence affects outcomes',
      'Other life factors interact',
    ],
  },
  habit: {
    factors: [
      'Cascade effects to other habits',
      'Identity shift implications',
      'Time and energy allocation',
      'Long-term trajectory difference',
    ],
    uncertainties: [
      'Consistency matters more than the specific habit',
      'Your future self might have different priorities',
      'Both paths had failure modes',
    ],
  },
  relationship: {
    factors: [
      'Emotional investment comparison',
      'Opportunity cost (other relationships)',
      'Personal growth difference',
      'Support system impact',
    ],
    uncertainties: [
      'Relationships are co-created',
      'Both parties would have evolved differently',
      'External circumstances affect all paths',
    ],
  },
};

export function executeAnalyzeCounterfactual(
  params: { decision: string; alternative: string; domain: string; timeframe: string },
  ctx: unknown
): string {
  const userId = getUserIdFromContext(ctx);
  const summary: Pick<CounterfactualAnalysis, 'decision' | 'keyInsight'> = {
    decision: params.decision,
    keyInsight: 'Counterfactual thinking is useful for learning, dangerous for regret.',
  };

  log.info(
    { userId, decision: summary.decision, domain: params.domain },
    '🔄 Counterfactual analysis'
  );

  const domainPatterns = DOMAIN_PATTERNS[params.domain] ?? DOMAIN_PATTERNS.habit;
  const factors = domainPatterns?.factors ?? [];
  const uncertainties = domainPatterns?.uncertainties ?? [];

  return [
    '🔄 **COUNTERFACTUAL ANALYSIS**',
    '',
    `**What you did:** "${params.decision}"`,
    `**What you could have done:** "${params.alternative}"`,
    `**Timeframe:** ${params.timeframe} ago`,
    '',
    SECTION_DIVIDER,
    '⚖️ **COMPARISON FRAMEWORK**',
    SECTION_DIVIDER,
    '',
    '**Factors to consider:**',
    ...factors.map((f) => `• ${f}`),
    '',
    SECTION_DIVIDER,
    '❓ **KEY UNCERTAINTIES**',
    SECTION_DIVIDER,
    '',
    ...uncertainties.map((u) => `• ${u}`),
    '',
    SECTION_DIVIDER,
    '🎯 **HONEST ASSESSMENT**',
    SECTION_DIVIDER,
    '',
    'The truth about counterfactuals:',
    '',
    "1. **You can't actually know** - The alternative path had hidden challenges",
    "2. **Hindsight bias is strong** - You're judging with information you didn't have",
    '3. **You would have been different** - The alternative choice changes YOU',
    '4. **Both paths had variance** - Good and bad outcomes were possible either way',
    '',
    SECTION_DIVIDER,
    '💡 **USEFUL QUESTIONS**',
    SECTION_DIVIDER,
    '',
    'Instead of "what if?", ask:',
    "• What did I learn from this path that I couldn't have learned otherwise?",
    '• What would I do differently NOW with what I know?',
    '• Is there a way to capture some benefits of the alternative going forward?',
    '',
    SECTION_DIVIDER,
    "🎯 **PETER'S TAKE**",
    SECTION_DIVIDER,
    '',
    summary.keyInsight,
    '',
    'The decision you made was the best you could with the information you had.',
    'Use this analysis to make FUTURE decisions better, not to torture yourself about the past.',
  ].join('\n');
}
