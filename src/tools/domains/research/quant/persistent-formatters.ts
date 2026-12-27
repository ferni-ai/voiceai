/**
 * Persistent Quant Tool Context & Formatting Helpers
 *
 * Pure LiveKit context userId extraction and human-readable report formatters
 * for financial profiles, portfolios, and FIRE progress snapshots.
 *
 * @module tools/domains/research/quant/persistent-formatters
 */

/** Helper to extract userId from LiveKit context. */
export function getUserIdFromContext(ctx: unknown): string | null {
  if (!ctx || typeof ctx !== 'object') return null;

  if ('userId' in ctx && typeof (ctx as Record<string, unknown>).userId === 'string') {
    return (ctx as Record<string, unknown>).userId as string;
  }

  if ('room' in ctx && typeof ctx === 'object') {
    const room = (ctx as Record<string, unknown>).room;
    if (room && typeof room === 'object' && 'name' in room) {
      return String((room as Record<string, unknown>).name);
    }
  }

  return null;
}

export function formatSavedProfileReport(params: {
  monthlyIncome: number;
  monthlyExpenses: number;
  currentAge: number;
  targetRetirementAge: number;
  currentRetirementSavings: number;
  riskTolerance: string;
}): string {
  const savingsRate =
    ((params.monthlyIncome - params.monthlyExpenses) / params.monthlyIncome) * 100;

  return [
    '✅ Financial profile saved!',
    '',
    '📊 Your Profile Summary:',
    `• Monthly Income: $${params.monthlyIncome.toLocaleString()}`,
    `• Monthly Expenses: $${params.monthlyExpenses.toLocaleString()}`,
    `• Savings Rate: ${savingsRate.toFixed(1)}%`,
    `• Current Age: ${params.currentAge}`,
    `• Target Retirement: ${params.targetRetirementAge}`,
    `• Retirement Savings: $${params.currentRetirementSavings.toLocaleString()}`,
    `• Risk Tolerance: ${params.riskTolerance}`,
    '',
    'Now I can give you personalized insights and track your progress over time!',
  ].join('\n');
}

export function formatAddedHoldingReport(params: {
  symbol: string;
  shares: number;
  costBasis: number;
  accountType: string;
}): string {
  const avgPrice = params.costBasis / params.shares;

  return [
    `✅ Added ${params.symbol.toUpperCase()} to your portfolio!`,
    '',
    `📈 Holding Details:`,
    `• Shares: ${params.shares}`,
    `• Cost Basis: $${params.costBasis.toLocaleString()}`,
    `• Average Price: $${avgPrice.toFixed(2)}`,
    `• Account: ${params.accountType.toUpperCase()}`,
    '',
    'I can now track this position and alert you to opportunities or risks.',
  ].join('\n');
}

export function formatPortfolioReport(
  holdings: Array<{ symbol: string; shares: number; costBasis: number; accountType?: string }>
): string {
  const byAccount = new Map<string, typeof holdings>();
  for (const h of holdings) {
    const account = h.accountType || 'other';
    if (!byAccount.has(account)) byAccount.set(account, []);
    byAccount.get(account)!.push(h);
  }

  const lines = ['📊 Your Portfolio:', ''];

  for (const [account, accountHoldings] of byAccount) {
    lines.push(`**${account.toUpperCase()} Account:**`);
    for (const h of accountHoldings) {
      const avgPrice = h.costBasis / h.shares;
      lines.push(
        `  • ${h.symbol}: ${h.shares} shares @ $${avgPrice.toFixed(2)} avg ($${h.costBasis.toLocaleString()} basis)`
      );
    }
    lines.push('');
  }

  const totalBasis = holdings.reduce((sum, h) => sum + h.costBasis, 0);
  lines.push(`💰 Total Cost Basis: $${totalBasis.toLocaleString()}`);

  return lines.join('\n');
}

export function formatFIREProgressReport(params: {
  netWorth: number;
  fireNumber: number;
  percentToFire: number;
  savingsRate: number;
  projectedFireDate: Date | null;
  previousPercentToFire?: number;
}): string {
  let progressMessage = '';
  if (params.previousPercentToFire !== undefined) {
    const change = params.percentToFire - params.previousPercentToFire;
    if (change > 0) {
      progressMessage = `📈 Up ${change.toFixed(1)}% since last snapshot!`;
    } else if (change < 0) {
      progressMessage = `Market volatility - down ${Math.abs(change).toFixed(1)}% (normal!)`;
    }
  }

  const progressEmoji =
    params.percentToFire >= 100
      ? '🎉'
      : params.percentToFire >= 75
        ? '🔥'
        : params.percentToFire >= 50
          ? '🚀'
          : params.percentToFire >= 25
            ? '💪'
            : '🌱';

  return [
    '✅ FIRE Progress Recorded!',
    '',
    `${progressEmoji} ${params.percentToFire.toFixed(1)}% to FIRE`,
    progressMessage,
    '',
    '📊 Snapshot:',
    `• Net Worth: $${params.netWorth.toLocaleString()}`,
    `• FIRE Number: $${params.fireNumber.toLocaleString()}`,
    `• Savings Rate: ${params.savingsRate.toFixed(1)}%`,
    params.projectedFireDate
      ? `• Projected FIRE: ${params.projectedFireDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long' })}`
      : '',
    '',
    "I'll track your progress and celebrate milestones with you!",
  ]
    .filter(Boolean)
    .join('\n');
}
