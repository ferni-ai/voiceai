/**
 * Personal Finance Quant Calculations & Report Formatters
 *
 * Savings rate analysis, FIRE / Lean / Fat / Coast FIRE calculations,
 * and retirement readiness projections for Peter John's quant tools.
 *
 * @module tools/domains/research/quant/personal-finance-math
 */

function calculateSavingsRate(
  monthlyIncome: number,
  monthlyExpenses: number
): {
  savingsRate: number;
  monthlySavings: number;
  annualSavings: number;
  rating: string;
  advice: string;
} {
  const monthlySavings = monthlyIncome - monthlyExpenses;
  const savingsRate = monthlyIncome > 0 ? (monthlySavings / monthlyIncome) * 100 : 0;
  const annualSavings = monthlySavings * 12;

  let rating: string;
  let advice: string;

  if (savingsRate < 0) {
    rating = 'Critical';
    advice = "You're spending more than you earn. Let's find where we can cut back.";
  } else if (savingsRate < 10) {
    rating = 'Needs Work';
    advice = 'Aim for at least 10-15% savings. Even small increases compound hugely over time.';
  } else if (savingsRate < 20) {
    rating = 'Good';
    advice = 'Solid! 15-20% is the sweet spot for most people. Keep it up!';
  } else if (savingsRate < 30) {
    rating = 'Great';
    advice = "You're ahead of most Americans. This puts you on track for early financial freedom.";
  } else if (savingsRate < 50) {
    rating = 'Excellent';
    advice =
      "FIRE territory! At this rate, you're building serious wealth. Just don't forget to enjoy today too.";
  } else {
    rating = 'Exceptional';
    advice =
      "You're saving like a machine! Make sure you're not sacrificing quality of life unnecessarily.";
  }

  return {
    savingsRate: Math.round(savingsRate * 10) / 10,
    monthlySavings: Math.round(monthlySavings),
    annualSavings: Math.round(annualSavings),
    rating,
    advice,
  };
}

function calculateFIRENumber(
  annualExpenses: number,
  withdrawalRate = 4
): {
  fireNumber: number;
  leanFIRE: number;
  fatFIRE: number;
  coastFIRE: { age30: number; age40: number; age50: number };
} {
  const fireNumber = annualExpenses * (100 / withdrawalRate);
  const leanFIRE = annualExpenses * 0.7 * (100 / withdrawalRate);
  const fatFIRE = annualExpenses * 1.5 * (100 / withdrawalRate);

  const coastFIRE = {
    age30: Math.round(fireNumber / Math.pow(1.07, 35)),
    age40: Math.round(fireNumber / Math.pow(1.07, 25)),
    age50: Math.round(fireNumber / Math.pow(1.07, 15)),
  };

  return {
    fireNumber: Math.round(fireNumber),
    leanFIRE: Math.round(leanFIRE),
    fatFIRE: Math.round(fatFIRE),
    coastFIRE,
  };
}

function calculateRetirementReadiness(
  currentAge: number,
  targetRetirementAge: number,
  currentSavings: number,
  monthlyContribution: number,
  monthlyExpenses: number,
  expectedReturn = 7
): {
  score: number;
  projectedAtRetirement: number;
  yearsOfRetirement: number;
  monthlyIncomeInRetirement: number;
  recommendation: string;
} {
  const yearsToRetirement = targetRetirementAge - currentAge;
  const monthlyReturn = expectedReturn / 100 / 12;

  let projectedAtRetirement =
    currentSavings * Math.pow(1 + expectedReturn / 100, yearsToRetirement);

  const months = yearsToRetirement * 12;
  if (monthlyReturn > 0) {
    projectedAtRetirement +=
      monthlyContribution * ((Math.pow(1 + monthlyReturn, months) - 1) / monthlyReturn);
  }

  const annualExpenses = monthlyExpenses * 12;
  const yearsOfRetirement = projectedAtRetirement / annualExpenses / (1 / 0.04);
  const monthlyIncomeInRetirement = (projectedAtRetirement * 0.04) / 12;
  const incomeReplacement = (monthlyIncomeInRetirement / monthlyExpenses) * 100;
  const score = Math.min(100, Math.round(incomeReplacement));

  let recommendation: string;
  if (score >= 100) {
    recommendation =
      "You're on track for a comfortable retirement! Consider whether you want to retire earlier.";
  } else if (score >= 80) {
    recommendation = 'Good progress! A small increase in contributions would get you to 100%.';
  } else if (score >= 60) {
    recommendation =
      "You're making progress, but consider increasing contributions by 3-5% of income.";
  } else if (score >= 40) {
    recommendation =
      "There's work to do. Focus on increasing income or cutting expenses to save more.";
  } else {
    recommendation = "Let's make a plan. Small changes now compound into big differences later.";
  }

  return {
    score,
    projectedAtRetirement: Math.round(projectedAtRetirement),
    yearsOfRetirement: Math.round(yearsOfRetirement * 10) / 10,
    monthlyIncomeInRetirement: Math.round(monthlyIncomeInRetirement),
    recommendation,
  };
}

export function formatSavingsRateReport(monthlyIncome: number, monthlyExpenses: number): string {
  const analysis = calculateSavingsRate(monthlyIncome, monthlyExpenses);

  return [
    'Savings Rate Analysis:',
    '',
    `💰 Savings Rate: ${analysis.savingsRate}%`,
    `📊 Rating: ${analysis.rating}`,
    `💵 Monthly Savings: $${analysis.monthlySavings.toLocaleString()}`,
    `📅 Annual Savings: $${analysis.annualSavings.toLocaleString()}`,
    '',
    `💡 ${analysis.advice}`,
    '',
    'Fun fact: Increasing your savings rate by just 1% can shave years off your working career!',
  ].join('\n');
}

export function formatFIREReport(annualExpenses: number, withdrawalRate = 4): string {
  const fire = calculateFIRENumber(annualExpenses, withdrawalRate);

  return [
    'Financial Independence Numbers:',
    '',
    `🎯 Your FIRE Number: $${fire.fireNumber.toLocaleString()}`,
    `   (Using ${withdrawalRate}% safe withdrawal rate)`,
    '',
    `🌱 Lean FIRE: $${fire.leanFIRE.toLocaleString()}`,
    '   (70% of current lifestyle - frugal but free)',
    '',
    `🚀 Fat FIRE: $${fire.fatFIRE.toLocaleString()}`,
    '   (150% of current lifestyle - live large)',
    '',
    '☕ Coast FIRE (stop contributing, let it grow):',
    `   • At age 30: Need $${fire.coastFIRE.age30.toLocaleString()} now`,
    `   • At age 40: Need $${fire.coastFIRE.age40.toLocaleString()} now`,
    `   • At age 50: Need $${fire.coastFIRE.age50.toLocaleString()} now`,
    '',
    'The beauty of FIRE: Once you hit your number, work becomes optional!',
  ].join('\n');
}

export function formatRetirementReadinessReport(params: {
  currentAge: number;
  targetRetirementAge: number;
  currentSavings: number;
  monthlyContribution: number;
  monthlyExpenses: number;
  expectedReturn: number;
}): string {
  const readiness = calculateRetirementReadiness(
    params.currentAge,
    params.targetRetirementAge,
    params.currentSavings,
    params.monthlyContribution,
    params.monthlyExpenses,
    params.expectedReturn
  );

  const scoreEmoji =
    readiness.score >= 100
      ? '🎉'
      : readiness.score >= 80
        ? '👍'
        : readiness.score >= 60
          ? '📈'
          : '💪';

  return [
    'Retirement Readiness Analysis:',
    '',
    `${scoreEmoji} Readiness Score: ${readiness.score}/100`,
    '',
    `📊 Projected at age ${params.targetRetirementAge}: $${readiness.projectedAtRetirement.toLocaleString()}`,
    `📅 Years of retirement covered: ${readiness.yearsOfRetirement}`,
    `💰 Monthly income in retirement: $${readiness.monthlyIncomeInRetirement.toLocaleString()}`,
    `   (vs. $${params.monthlyExpenses.toLocaleString()} needed)`,
    '',
    `💡 ${readiness.recommendation}`,
    '',
    `Note: Assumes ${params.expectedReturn}% annual returns. Social Security not included!`,
  ].join('\n');
}
