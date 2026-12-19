/**
 * Behavioral Finance & Peer Benchmarking Quant Calculations
 *
 * Scores emotional control, discipline, patience, and Federal Reserve age-group
 * peer benchmarks for Peter John's coaching quant tools.
 *
 * @module tools/domains/research/quant/behavioral-math
 */

interface FinancialBehavior {
  panicSells: number;
  timingAttempts: number;
  impulsePurchases: number;
  budgetAdherence: number;
  savingsConsistency: number;
  debtPaymentConsistency: number;
}

interface PeerBenchmark {
  savingsRate: number;
  netWorth: number;
  debtToIncome: number;
  emergencyFundMonths: number;
}

function calculateBehavioralScore(behavior: FinancialBehavior): {
  overallScore: number;
  emotionalControl: number;
  discipline: number;
  patience: number;
  strengths: string[];
  improvements: string[];
} {
  const emotionalPenalty = Math.min(50, behavior.panicSells * 15 + behavior.timingAttempts * 10);
  const emotionalControl = Math.max(0, 100 - emotionalPenalty);

  const impulsePenalty = Math.min(30, behavior.impulsePurchases * 10);
  const discipline = Math.round(behavior.budgetAdherence * 0.7 + (100 - impulsePenalty) * 0.3);

  const patience = Math.round((behavior.savingsConsistency + behavior.debtPaymentConsistency) / 2);
  const overallScore = Math.round(emotionalControl * 0.3 + discipline * 0.35 + patience * 0.35);

  const strengths: string[] = [];
  const improvements: string[] = [];

  if (emotionalControl >= 80)
    strengths.push('Excellent emotional control - you stay calm in volatility');
  else if (emotionalControl < 60) improvements.push('Work on staying calm during market drops');

  if (discipline >= 80) strengths.push('Strong financial discipline');
  else if (discipline < 60) improvements.push('Focus on sticking to your budget');

  if (patience >= 80) strengths.push('Consistent saver - the key to building wealth');
  else if (patience < 60) improvements.push('Automate savings to improve consistency');

  if (behavior.panicSells === 0)
    strengths.push("You haven't panic sold - that's rare and valuable!");
  if (behavior.impulsePurchases === 0) strengths.push('No impulse purchases - great self-control');

  return {
    overallScore,
    emotionalControl,
    discipline,
    patience,
    strengths: strengths.length > 0 ? strengths : ['Making progress - keep building good habits'],
    improvements: improvements.length > 0 ? improvements : ["Keep doing what you're doing!"],
  };
}

function calculatePeerComparison(
  userMetrics: PeerBenchmark,
  ageGroup: '20s' | '30s' | '40s' | '50s' | '60s'
): {
  savingsRatePercentile: number;
  netWorthPercentile: number;
  debtPercentile: number;
  emergencyFundPercentile: number;
  overallPercentile: number;
  standoutAreas: string[];
} {
  const benchmarks: Record<
    string,
    { savingsRate: number; netWorth: number; debtToIncome: number; emergencyFund: number }
  > = {
    '20s': { savingsRate: 8, netWorth: 10000, debtToIncome: 0.8, emergencyFund: 1 },
    '30s': { savingsRate: 10, netWorth: 50000, debtToIncome: 1.2, emergencyFund: 2 },
    '40s': { savingsRate: 12, netWorth: 150000, debtToIncome: 1.0, emergencyFund: 3 },
    '50s': { savingsRate: 15, netWorth: 300000, debtToIncome: 0.7, emergencyFund: 4 },
    '60s': { savingsRate: 18, netWorth: 500000, debtToIncome: 0.4, emergencyFund: 6 },
  };

  const benchmark = benchmarks[ageGroup];

  const savingsRatePercentile = Math.min(
    99,
    Math.round((userMetrics.savingsRate / benchmark.savingsRate) * 50)
  );
  const netWorthPercentile = Math.min(
    99,
    Math.round((userMetrics.netWorth / benchmark.netWorth) * 50)
  );
  const debtPercentile = Math.min(
    99,
    Math.round((1 - userMetrics.debtToIncome / benchmark.debtToIncome) * 50 + 50)
  );
  const emergencyFundPercentile = Math.min(
    99,
    Math.round((userMetrics.emergencyFundMonths / benchmark.emergencyFund) * 50)
  );

  const overallPercentile = Math.round(
    (savingsRatePercentile + netWorthPercentile + debtPercentile + emergencyFundPercentile) / 4
  );

  const standoutAreas: string[] = [];
  if (savingsRatePercentile >= 75) standoutAreas.push(`Savings rate in top 25% for your age group`);
  if (netWorthPercentile >= 75) standoutAreas.push(`Net worth in top 25% for your age group`);
  if (debtPercentile >= 75) standoutAreas.push(`Debt management in top 25% for your age group`);
  if (emergencyFundPercentile >= 75)
    standoutAreas.push(`Emergency fund in top 25% for your age group`);

  return {
    savingsRatePercentile,
    netWorthPercentile,
    debtPercentile,
    emergencyFundPercentile,
    overallPercentile,
    standoutAreas:
      standoutAreas.length > 0 ? standoutAreas : ['Keep building - every step counts!'],
  };
}

export function formatBehavioralScoreReport(behavior: FinancialBehavior): string {
  const score = calculateBehavioralScore(behavior);

  const overallEmoji =
    score.overallScore >= 80
      ? '🏆'
      : score.overallScore >= 60
        ? '👍'
        : score.overallScore >= 40
          ? '📈'
          : '💪';

  return [
    'Financial Behavior Analysis:',
    '',
    `${overallEmoji} Overall Score: ${score.overallScore}/100`,
    '',
    '📊 Component Scores:',
    `  • Emotional Control: ${score.emotionalControl}/100 ${score.emotionalControl >= 80 ? '✨' : ''}`,
    `  • Financial Discipline: ${score.discipline}/100 ${score.discipline >= 80 ? '✨' : ''}`,
    `  • Patience & Consistency: ${score.patience}/100 ${score.patience >= 80 ? '✨' : ''}`,
    '',
    '💪 Strengths:',
    ...score.strengths.map((s) => `  • ${s}`),
    '',
    '🎯 Areas to Improve:',
    ...score.improvements.map((i) => `  • ${i}`),
    '',
    'Remember: Behavior is the biggest factor in long-term wealth building!',
  ].join('\n');
}

export function formatPeerComparisonReport(
  metrics: PeerBenchmark,
  ageGroup: '20s' | '30s' | '40s' | '50s' | '60s'
): string {
  const comparison = calculatePeerComparison(metrics, ageGroup);

  const percentileEmoji = (p: number) => (p >= 75 ? '🏆' : p >= 50 ? '👍' : p >= 25 ? '📈' : '💪');

  return [
    `Peer Comparison (vs. others in their ${ageGroup}):`,
    '',
    `🎯 Overall Percentile: ${comparison.overallPercentile}th`,
    '',
    '📊 Category Percentiles:',
    `  ${percentileEmoji(comparison.savingsRatePercentile)} Savings Rate: ${comparison.savingsRatePercentile}th percentile`,
    `  ${percentileEmoji(comparison.netWorthPercentile)} Net Worth: ${comparison.netWorthPercentile}th percentile`,
    `  ${percentileEmoji(comparison.debtPercentile)} Debt Management: ${comparison.debtPercentile}th percentile`,
    `  ${percentileEmoji(comparison.emergencyFundPercentile)} Emergency Fund: ${comparison.emergencyFundPercentile}th percentile`,
    '',
    '✨ Standout Areas:',
    ...comparison.standoutAreas.map((s) => `  • ${s}`),
    '',
    'Note: Based on Federal Reserve data. Comparison is just context - focus on your own progress!',
  ].join('\n');
}

export const BEHAVIOR_EVENT_MESSAGES: Record<
  'panicSell' | 'timingAttempt' | 'impulsePurchase',
  string[]
> = {
  panicSell: [
    '📝 Panic sell recorded.',
    '',
    "First: it's okay. We all feel the urge to sell when markets drop.",
    '',
    '💡 Studies show panic sellers miss the best recovery days.',
    'The average investor underperforms by 1.5% annually due to emotional decisions.',
    '',
    "Let's talk about what triggered this - understanding the pattern helps prevent future ones.",
  ],
  timingAttempt: [
    '📝 Market timing attempt recorded.',
    '',
    'Trying to time the market is tempting but rarely works.',
    '',
    '💡 Time in the market > timing the market.',
    'Even missing the 10 best days over 20 years cuts returns in half.',
    '',
    "What made you think now was a good time to time? Let's examine the reasoning.",
  ],
  impulsePurchase: [
    '📝 Impulse purchase recorded.',
    '',
    'Good awareness! Recognizing impulse purchases is the first step.',
    '',
    '💡 Try the 24-hour rule: Wait a day before unplanned big purchases.',
    '',
    'What triggered this purchase? Understanding your patterns helps build discipline.',
  ],
};
