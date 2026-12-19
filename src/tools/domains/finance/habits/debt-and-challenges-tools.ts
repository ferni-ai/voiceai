/**
 * Financial Habits Tools - debt-and-challenges-tools
 */

import { z } from 'zod';
import { getLogger, getUserId } from '../../../utils/tool-helpers.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import type { FinancialHabitsDeps } from '../financial-habits.js';

function build_compareDebtStrategies(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('compareDebtStrategies'),
    parameters: z.object({
      debts: z
        .array(
          z.object({
            name: z.string().describe('Debt name (e.g., "Chase Credit Card")'),
            balance: z.number().describe('Current balance'),
            interestRate: z.number().describe('Annual interest rate (e.g., 18 for 18%)'),
            minimumPayment: z.number().describe('Minimum monthly payment'),
          })
        )
        .describe('List of debts'),
      extraMonthlyPayment: z.number().describe('Extra money available per month beyond minimums'),
    }),
    execute: async ({ debts, extraMonthlyPayment }) => {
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
    },
  });
}

function build_impulseSpendingCheck(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('impulseSpendingCheck'),
    parameters: z.object({
      item: z.string().describe('What they want to buy'),
      cost: z.number().describe('How much it costs'),
      monthlyIncome: z.number().optional().describe('Their monthly income if known'),
    }),
    execute: async ({ item, cost, monthlyIncome }) => {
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
    },
  });
}

function build_startSavingsChallenge(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('startSavingsChallenge'),
    parameters: z.object({
      challengeType: z
        .enum([
          '52-week', // Save $1 week 1, $2 week 2, etc
          'no-spend', // Track no-spend days
          'round-up', // Save the "change" from purchases
          'spare-change', // Save $5s or $1s
          'weather', // Save the high temperature amount
          'custom',
        ])
        .describe('Type of savings challenge'),
      startingAmount: z.number().optional().describe('Starting amount for custom challenges'),
      goal: z.number().optional().describe('Goal amount'),
    }),
    execute: async ({ challengeType, startingAmount, goal }) => {
      let response: string;

      switch (challengeType) {
        case '52-week':
          response = `🎯 **52-Week Money Challenge**\n\n`;
          response += `**How it works:**\n`;
          response += `• Week 1: Save $1\n`;
          response += `• Week 2: Save $2\n`;
          response += `• Week 3: Save $3\n`;
          response += `• ...and so on!\n\n`;
          response += `**Total saved after 1 year:** $1,378! 💰\n\n`;
          response += `**Pro tip:** Start with week 52 ($52) and work backwards. December is expensive, so lighter savings then helps!\n\n`;
          response += `**Alternative:** Save any week's amount you want each week. Feeling flush? Do a high week. Tight month? Do a low week. Same total, more flexible.`;
          break;

        case 'no-spend':
          response = `🚫 **No-Spend Day Challenge**\n\n`;
          response += `**Goal:** Have as many $0 spending days as possible!\n\n`;
          response += `**What counts:**\n`;
          response += `• ✅ No-spend: Nothing but bills/subscriptions\n`;
          response += `• ❌ Spend day: Any discretionary purchase\n\n`;
          response += `**Target levels:**\n`;
          response += `• Beginner: 10 no-spend days/month\n`;
          response += `• Intermediate: 15 no-spend days/month\n`;
          response += `• Expert: 20 no-spend days/month\n\n`;
          response += `**Track it:** Mark calendar with ✅ or ❌. Watch the pattern!`;
          break;

        case 'round-up':
          response = `🔄 **Round-Up Challenge**\n\n`;
          response += `**How it works:** Every purchase, "round up" to the next dollar and save the difference.\n\n`;
          response += `**Example:**\n`;
          response += `• Coffee: $4.50 → Round to $5 → Save $0.50\n`;
          response += `• Groceries: $67.23 → Round to $68 → Save $0.77\n\n`;
          response += `**Typical savings:** $30-50/month without noticing!\n\n`;
          response += `**Apps that do this automatically:** Acorns, Qapital, Chime, many banks now offer this.\n\n`;
          response += `Want me to help you estimate how much you'd save based on your spending?`;
          break;

        case 'spare-change':
          response = `💵 **Spare Bills Challenge**\n\n`;
          response += `**How it works:** Every time you get a $5 bill (or $1 bill), save it. Don't spend it.\n\n`;
          response += `**Why it works:**\n`;
          response += `• $5s feel small but add up fast\n`;
          response += `• Creates awareness of cash spending\n`;
          response += `• Average: $100-200/month if you use cash\n\n`;
          response += `**Digital version:** Transfer $5 every time you would have gotten one (after coffee, small purchases, etc.)`;
          break;

        case 'weather':
          response = `🌡️ **Weather Savings Challenge**\n\n`;
          response += `**How it works:** Save the daily high temperature in cents or dollars!\n\n`;
          response += `**Example (in cents):**\n`;
          response += `• 72°F day → Save $0.72\n`;
          response += `• 85°F day → Save $0.85\n\n`;
          response += `**Example (in dollars):**\n`;
          response += `• 72°F day → Save $7.20\n`;
          response += `• 85°F day → Save $8.50\n\n`;
          response += `**Fun because:** Weather is random, so your savings feel like a game!\n`;
          response += `**Yearly estimate (cents version):** ~$250-300`;
          break;

        default:
          response = `🎯 **Custom Savings Challenge**\n\n`;
          if (goal) {
            const monthlyNeeded = goal / 12;
            const weeklyNeeded = goal / 52;
            response += `**Goal:** $${goal.toLocaleString()}\n\n`;
            response += `**To hit that in 1 year:**\n`;
            response += `• Monthly: $${monthlyNeeded.toFixed(0)}\n`;
            response += `• Weekly: $${weeklyNeeded.toFixed(0)}\n`;
            response += `• Daily: $${(goal / 365).toFixed(2)}\n\n`;
          }
          response += `We can design a challenge that fits your life. What motivates you - small daily wins or bigger weekly milestones?`;
      }

      return response;
    },
  });
}

function build_weeklyCheckIn(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('weeklyCheckIn'),
    parameters: z.object({
      weekNumber: z.number().optional().describe('Week number of the year'),
    }),
    execute: async ({ weekNumber }) => {
      const week =
        weekNumber ||
        Math.ceil(
          (deps.clock().getTime() - new Date(deps.clock().getFullYear(), 0, 1).getTime()) /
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
    },
  });
}

export function createDebtAndChallengesTools(deps: FinancialHabitsDeps) {
  return {
    compareDebtStrategies: build_compareDebtStrategies(deps),
    impulseSpendingCheck: build_impulseSpendingCheck(deps),
    startSavingsChallenge: build_startSavingsChallenge(deps),
    weeklyCheckIn: build_weeklyCheckIn(deps),
  };
}
