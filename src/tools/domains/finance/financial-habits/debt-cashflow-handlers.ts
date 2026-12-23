/**
 * Debt payoff strategies, impulse purchase checks, cash flow analysis and weekly money check-ins.
 *
 * @module tools/domains/finance/financial-habits/debt-cashflow-handlers
 */

export async function handleCompareDebtStrategies({
  debts,
  extraMonthlyPayment,
}: {
  debts: Array<{ name: string; balance: number; interestRate: number; minimumPayment: number }>;
  extraMonthlyPayment: number;
}): Promise<string> {
  if (debts.length === 0) {
    return `No debts listed! That's either amazing or we need to add some. What debts are you working on?`;
  }

  // Calculate snowball order (smallest balance first)
  const snowballOrder = [...debts].sort((a, b) => a.balance - b.balance);

  // Calculate avalanche order (highest interest first)
  const avalancheOrder = [...debts].sort((a, b) => b.interestRate - a.interestRate);

  // Calculate total interest for each strategy (simplified)
  const calculateTotalInterest = (orderedDebts: typeof debts) => {
    let totalInterest = 0;
    const remainingDebts = orderedDebts.map((d) => ({ ...d }));
    let months = 0;
    const maxMonths = 360;

    while (remainingDebts.length > 0 && months < maxMonths) {
      months++;
      let extraForFirst = extraMonthlyPayment;

      for (let i = 0; i < remainingDebts.length; i++) {
        const debt = remainingDebts[i];
        const monthlyInterest = debt.balance * (debt.interestRate / 100 / 12);
        totalInterest += monthlyInterest;

        let payment = debt.minimumPayment;
        if (i === 0) payment += extraForFirst;

        debt.balance = debt.balance + monthlyInterest - payment;
        if (debt.balance <= 0) {
          extraForFirst += debt.minimumPayment; // Roll payment to next
          remainingDebts.splice(i, 1);
          i--;
        }
      }
    }

    return { totalInterest: Math.round(totalInterest), months };
  };

  const snowballResult = calculateTotalInterest(snowballOrder);
  const avalancheResult = calculateTotalInterest(avalancheOrder);
  const interestSaved = snowballResult.totalInterest - avalancheResult.totalInterest;

  let response = `💰 **Debt Payoff Strategy Comparison**\n\n`;

  const totalDebt = debts.reduce((sum, d) => sum + d.balance, 0);
  response += `**Total Debt:** $${totalDebt.toLocaleString()}\n`;
  response += `**Extra Monthly Payment:** $${extraMonthlyPayment}\n\n`;

  response += `**🏔️ AVALANCHE (Highest Interest First)**\n`;
  response += `Order: ${avalancheOrder.map((d) => `${d.name} (${d.interestRate}%)`).join(' → ')}\n`;
  response += `Time to freedom: ~${Math.round((avalancheResult.months / 12) * 10) / 10} years\n`;
  response += `Total interest paid: $${avalancheResult.totalInterest.toLocaleString()}\n\n`;

  response += `**⛄ SNOWBALL (Smallest Balance First)**\n`;
  response += `Order: ${snowballOrder.map((d) => `${d.name} ($${d.balance.toLocaleString()})`).join(' → ')}\n`;
  response += `Time to freedom: ~${Math.round((snowballResult.months / 12) * 10) / 10} years\n`;
  response += `Total interest paid: $${snowballResult.totalInterest.toLocaleString()}\n\n`;

  if (interestSaved > 100) {
    response += `**💡 Bottom Line:** Avalanche saves you $${interestSaved.toLocaleString()} in interest. BUT - the snowball method gives you quick wins that keep you motivated. Pick the one you'll stick with!\n\n`;
  } else {
    response += `**💡 Bottom Line:** These are pretty close! Go with snowball for the psychological wins of crossing debts off fast.\n\n`;
  }

  response += `My take? The best strategy is the one you'll actually do. If you need motivation from quick wins, snowball. If you're disciplined and want to optimize, avalanche.`;

  return response;
}

export async function handleImpulseSpendingCheck({
  item,
  cost,
  monthlyIncome,
}: {
  item: string;
  cost: number;
  monthlyIncome?: number;
}): Promise<string> {
  let response = `🛒 **Impulse Purchase Check: ${item} ($${cost.toLocaleString()})**\n\n`;

  response += `**Quick Questions:**\n`;
  response += `1. Did you know you wanted this before today?\n`;
  response += `2. Will you still want it in 72 hours?\n`;
  response += `3. Do you already own something that does the same thing?\n`;
  response += `4. Can you afford it without touching savings?\n\n`;

  if (monthlyIncome) {
    const workHours = Math.round(cost / (monthlyIncome / 160)); // Assuming 160 work hours/month
    response += `**Reality Check:** This costs ${workHours} hours of your work time.\n\n`;
  }

  response += `**The 72-Hour Rule:** If it's not urgent, wait 72 hours. If you still want it AND can afford it, go for it guilt-free.\n\n`;

  if (cost > 100) {
    response += `**Cost-Per-Use Thinking:** How many times will you use this? $${cost} ÷ 10 uses = $${(cost / 10).toFixed(0)}/use. Worth it?\n\n`;
  }

  response += `No judgment either way! The goal isn't to never spend - it's to spend intentionally on things that actually matter to you.`;

  return response;
}

export async function handleAnalyzeCashFlow({
  payFrequency,
  payDays,
  majorBills,
}: {
  payFrequency: 'weekly' | 'biweekly' | 'semi-monthly' | 'monthly';
  payDays: string;
  majorBills: Array<{ name: string; amount: number; dueDay: number }>;
}): Promise<string> {
  // Group bills by week of month
  const week1 = majorBills.filter((b) => b.dueDay <= 7);
  const week2 = majorBills.filter((b) => b.dueDay > 7 && b.dueDay <= 14);
  const week3 = majorBills.filter((b) => b.dueDay > 14 && b.dueDay <= 21);
  const week4 = majorBills.filter((b) => b.dueDay > 21);

  const sumBills = (bills: typeof majorBills) => bills.reduce((sum, b) => sum + b.amount, 0);

  let response = `💸 **Cash Flow Analysis**\n\n`;
  response += `**Pay Schedule:** ${payFrequency} (${payDays})\n\n`;

  response += `**Bills by Week:**\n`;
  response += `Week 1 (1st-7th): $${sumBills(week1).toLocaleString()} - ${week1.map((b) => b.name).join(', ') || 'none'}\n`;
  response += `Week 2 (8th-14th): $${sumBills(week2).toLocaleString()} - ${week2.map((b) => b.name).join(', ') || 'none'}\n`;
  response += `Week 3 (15th-21st): $${sumBills(week3).toLocaleString()} - ${week3.map((b) => b.name).join(', ') || 'none'}\n`;
  response += `Week 4 (22nd-31st): $${sumBills(week4).toLocaleString()} - ${week4.map((b) => b.name).join(', ') || 'none'}\n\n`;

  const heaviestWeek = [
    { week: 1, total: sumBills(week1) },
    { week: 2, total: sumBills(week2) },
    { week: 3, total: sumBills(week3) },
    { week: 4, total: sumBills(week4) },
  ].sort((a, b) => b.total - a.total)[0];

  if (heaviestWeek.total > sumBills(majorBills) * 0.5) {
    response += `⚠️ **Issue:** Week ${heaviestWeek.week} has ${Math.round((heaviestWeek.total / sumBills(majorBills)) * 100)}% of your bills!\n\n`;
    response += `**Suggestions:**\n`;
    response += `• Call billers to move due dates (most will do this!)\n`;
    response += `• Spread bills across paychecks\n`;
    response += `• Build a one-month buffer so timing doesn't matter\n\n`;
  }

  response += `**Pro tip:** Many companies let you pick your due date! Call and ask to move bills to right after payday.`;

  return response;
}

export async function handleWeeklyCheckIn({
  weekNumber,
}: {
  weekNumber?: number;
}): Promise<string> {
  const week =
    weekNumber ||
    Math.ceil(
      (new Date().getTime() - new Date(new Date().getFullYear(), 0, 1).getTime()) /
        (7 * 24 * 60 * 60 * 1000)
    );

  let response = `📅 **Weekly Money Check-In (Week ${week})**\n\n`;

  response += `Let's do a quick review. Answer honestly - no judgment!\n\n`;

  response += `**1. Wins 🎉**\n`;
  response += `What's one money win from this week? (Even small ones count!)\n\n`;

  response += `**2. Oops Moments 😅**\n`;
  response += `Any spending you regret? What triggered it?\n\n`;

  response += `**3. Upcoming Week 📆**\n`;
  response += `Any big expenses coming? Are you ready for them?\n\n`;

  response += `**4. Quick Numbers**\n`;
  response += `• Did you spend more or less than last week?\n`;
  response += `• Did you save anything?\n`;
  response += `• Any bills due this week?\n\n`;

  response += `**5. One Focus**\n`;
  response += `What's ONE money thing you want to do better next week?\n\n`;

  response += `Take your time - this is for you, not for me. What comes up for you?`;

  return response;
}
