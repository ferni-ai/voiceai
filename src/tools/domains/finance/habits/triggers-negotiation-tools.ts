/**
 * Financial Habits Tools - triggers-negotiation-tools
 */

import { z } from 'zod';
import { getLogger, getUserId } from '../../../utils/tool-helpers.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import type { FinancialHabitsDeps, SpendingTriggerData } from '../financial-habits.js';

function build_logSpendingTrigger(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('logSpendingTrigger'),
    parameters: z.object({
      purchase: z.string().describe('What they bought'),
      amount: z.number().describe('How much they spent'),
      emotion: z
        .enum([
          'stressed',
          'bored',
          'sad',
          'anxious',
          'celebrating',
          'tired',
          'lonely',
          'angry',
          'happy',
          'overwhelmed',
          'other',
        ])
        .describe('How they were feeling'),
      situation: z
        .string()
        .optional()
        .describe('What was happening (e.g., "after work", "late night scrolling")'),
      regretLevel: z
        .enum(['none', 'mild', 'moderate', 'high'])
        .optional()
        .describe('Level of regret'),
    }),
    execute: async ({ purchase, amount, emotion, situation, regretLevel }, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      // Store this trigger (persisted to Firestore)
      const trigger: SpendingTriggerData = {
        id: `trigger_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        userId,
        timestamp: deps.clock().toISOString(),
        purchase,
        amount,
        emotion,
        situation: situation || 'unspecified',
        regretLevel: regretLevel || 'unknown',
      };
      store.addSpendingTrigger(userId, trigger);

      let response = `📝 **Spending Trigger Logged**\n\n`;
      response += `**What:** ${purchase} ($${amount})\n`;
      response += `**Feeling:** ${emotion}\n`;
      if (situation) response += `**Situation:** ${situation}\n`;
      response += '\n';

      // Provide insight based on emotion
      const insights: Record<string, string> = {
        stressed: `Stress spending is super common. <break time=\"200ms\"/>Next time you feel that urge, try a 10-minute walk first. The urge usually passes.`,
        bored: `Boredom shopping is a real thing! <break time=\"200ms\"/>Try keeping a "bored list" of free things you enjoy - call a friend, go for a walk, make tea.`,
        sad: `Retail therapy feels good in the moment, <break time=\"200ms\"/>but the relief is temporary. What would actually help you feel better right now?`,
        anxious: `Anxiety can make us seek control through spending. <break time=\"200ms\"/>What's making you anxious? Let's talk about it.`,
        celebrating: `Celebrating with spending isn't bad! <break time=\"200ms\"/>The key is making it intentional. Was this a planned celebration?`,
        tired: `Tired brains make expensive decisions. <break time=\"200ms\"/>Try the "morning test" - if you wouldn't buy it at 9am well-rested, don't buy it at 11pm exhausted.`,
        lonely: `Loneliness spending is about connection, not stuff. <break time=\"200ms\"/>Would reaching out to someone help more than the purchase?`,
        angry: `Anger spending is often about reclaiming power. <break time=\"200ms\"/>What made you angry? Sometimes addressing that helps more.`,
        happy: `Happy spending is the best kind! <break time=\"200ms\"/>As long as it fits your budget, joy spending is valid.`,
        overwhelmed: `When everything feels like too much, <break time=\"200ms\"/>spending can feel like the one thing you can control. What's overwhelming you?`,
        other: `Thanks for sharing. <break time=\"200ms\"/>What do you think was driving this purchase?`,
      };

      response += `**Insight:** ${insights[emotion]}\n\n`;

      // Check for patterns from stored data
      const recentTriggers = store.getRecentSpendingTriggers(userId, 10);
      const emotionCounts = recentTriggers.reduce(
        (acc, t) => {
          acc[t.emotion] = (acc[t.emotion] || 0) + 1;
          return acc;
        },
        {} as Record<string, number>
      );

      const topEmotion = Object.entries(emotionCounts).sort((a, b) => b[1] - a[1])[0];
      if (topEmotion && topEmotion[1] >= 3) {
        response += `**Pattern Alert:** You've logged "${topEmotion[0]}" ${topEmotion[1]} times recently. This might be a pattern worth exploring.\n\n`;
      }

      response += `Tracking these helps you see patterns over time. <break time=\"200ms\"/>No shame - just awareness!`;

      return response;
    },
  });
}

function build_getSpendingTriggerPatterns(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('getSpendingTriggerPatterns'),
    parameters: z.object({}),
    execute: async (_, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      const triggers = store.getUserSpendingTriggers(userId);

      if (triggers.length === 0) {
        return `You haven't logged any spending triggers yet. Next time you make a purchase you're not sure about, tell me and we'll track what triggered it. Over time, patterns will emerge!`;
      }

      const emotionCounts = triggers.reduce(
        (acc, t) => {
          acc[t.emotion] = (acc[t.emotion] || 0) + 1;
          return acc;
        },
        {} as Record<string, number>
      );

      const totalSpent = triggers.reduce((sum, t) => sum + t.amount, 0);
      const avgSpend = totalSpent / triggers.length;

      const byEmotion = triggers.reduce(
        (acc, t) => {
          if (!acc[t.emotion]) acc[t.emotion] = { count: 0, total: 0 };
          acc[t.emotion].count++;
          acc[t.emotion].total += t.amount;
          return acc;
        },
        {} as Record<string, { count: number; total: number }>
      );

      let response = `📊 **Your Spending Trigger Patterns**\n\n`;
      response += `**Total tracked:** ${triggers.length} purchases ($${totalSpent.toFixed(0)} total)\n`;
      response += `**Average emotional purchase:** $${avgSpend.toFixed(0)}\n\n`;

      response += `**By Emotion:**\n`;
      const sorted = Object.entries(byEmotion).sort((a, b) => b[1].total - a[1].total);
      for (const [emotion, data] of sorted) {
        const emoji =
          {
            stressed: '😰',
            bored: '😐',
            sad: '😢',
            anxious: '😟',
            celebrating: '🎉',
            tired: '😴',
            lonely: '💔',
            angry: '😠',
            happy: '😊',
            overwhelmed: '😵',
            other: '❓',
          }[emotion] || '•';
        response += `${emoji} ${emotion}: ${data.count}x totaling $${data.total.toFixed(0)}\n`;
      }

      response += '\n';

      // Top trigger
      if (sorted.length > 0) {
        response += `**Your biggest trigger:** ${sorted[0][0]} ($${sorted[0][1].total.toFixed(0)} total)\n\n`;
        response += `This is valuable self-knowledge! Knowing your triggers means you can create systems to handle them differently.`;
      }

      return response;
    },
  });
}

function build_getBillNegotiationScript(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('getBillNegotiationScript'),
    parameters: z.object({
      billType: z
        .enum([
          'internet',
          'cable',
          'phone',
          'insurance',
          'credit-card-apr',
          'gym',
          'subscription',
          'medical',
          'rent',
          'utility',
        ])
        .describe('Type of bill to negotiate'),
      currentAmount: z.number().optional().describe('Current monthly amount'),
      competitor: z.string().optional().describe('Competitor offering (if known)'),
    }),
    execute: async ({ billType, currentAmount, competitor }) => {
      let response = `📞 **${billType.charAt(0).toUpperCase() + billType.slice(1).replace('-', ' ')} Negotiation Script**\n\n`;

      const scripts: Record<string, { prep: string; script: string; tips: string }> = {
        internet: {
          prep: `• Know your current plan/speed/price\n• Look up competitor prices (T-Mobile, local ISPs)\n• Check if you're out of contract\n• Know the "retention department" is your friend`,
          script: `"Hi, I'm calling because I've been a loyal customer for [X years], but I'm looking at my budget and my internet bill seems high compared to other options. [Competitor] is offering [X speed] for [$ price]. I'd like to stay, but I need a better rate. Can you help?"`,
          tips: `• Ask for the "retention" or "loyalty" department\n• Be polite but firm\n• If first person says no, politely ask for a supervisor\n• Best times: End of month, end of quarter`,
        },
        cable: {
          prep: `• List channels you actually watch\n• Research streaming alternatives (YouTube TV, etc.)\n• Calculate streaming vs cable cost\n• Know contract end date`,
          script: `"Hi, I'm reviewing my expenses and honestly, I'm not sure I need cable anymore - I can get most of what I watch through streaming for less. Before I cancel, is there any way to lower my bill?"`,
          tips: `• Mention specific streaming services as alternatives\n• Ask about promotional rates for existing customers\n• Consider cutting to basic + streaming\n• They'd rather keep you at lower price than lose you`,
        },
        phone: {
          prep: `• Check data usage (most people overestimate)\n• Research prepaid options (Mint, Visible, etc.)\n• Know your phone payoff status\n• Look at family plan options`,
          script: `"Hi, I've been reviewing my phone bill and I'm paying [$ amount] but I only use [X GB] of data. I've seen prepaid options for much less. What can you do to help me lower my bill?"`,
          tips: `• Prepaid carriers use same networks\n• Consider if you really need unlimited\n• Employer discounts are often available\n• Ask about autopay discounts`,
        },
        insurance: {
          prep: `• Get 3+ quotes from competitors (15 min each)\n• Review coverage levels\n• Check for available discounts\n• Know when your policy renews`,
          script: `"Hi, I've been with you for [X years] and I'm reviewing my policies. I got some quotes and I'm seeing lower rates elsewhere. Before I switch, I wanted to see if you can do better on my rate."`,
          tips: `• Bundle discounts (home + auto)\n• Ask about ALL discounts (safe driver, good student, etc.)\n• Raising deductible lowers premium\n• Shop around every 1-2 years`,
        },
        'credit-card-apr': {
          prep: `• Know your current APR\n• Check your credit score\n• Look up 0% balance transfer offers\n• Know your payment history`,
          script: `"Hi, I've been a customer since [year] and I've always paid on time. My APR is [X%] and I've seen offers as low as [Y%]. I'd like to stay with you but I need a lower rate. Can you help?"`,
          tips: `• Good payment history is leverage\n• They'd rather lower rate than lose you to transfer\n• If rejected, ask to speak to supervisor\n• Try again in 6 months if denied`,
        },
        gym: {
          prep: `• Know your contract status\n• Research competitor prices\n• Decide what you actually need\n• Best time: End of month or January`,
          script: `"Hi, I'm reviewing my gym membership. I've been a member for [X time] but honestly, with [reason - budget, not coming enough], I'm considering canceling. Is there any way to lower my rate?"`,
          tips: `• Gyms hate cancellations\n• Ask about "freeze" options\n• January is competitive - use it\n• Annual prepay often cheaper`,
        },
        subscription: {
          prep: `• List what you actually use\n• Check for student/military/senior discounts\n• Look for annual vs monthly savings\n• Know cancellation process`,
          script: `"Hi, I'm thinking of canceling my subscription. Before I do, are there any discounts or promotions available for existing customers?"`,
          tips: `• Many have unadvertised retention offers\n• Click "cancel" online - often triggers discount offer\n• Annual plans usually 15-20% cheaper\n• Share family plans when possible`,
        },
        medical: {
          prep: `• Review itemized bill for errors\n• Research fair prices (fairhealthconsumer.org)\n• Know your income (for financial assistance)\n• Check if provider is in-network`,
          script: `"Hi, I received this bill and I'm having trouble paying the full amount. Do you offer payment plans or financial assistance? Also, is there a discount for paying in full today?"`,
          tips: `• ALWAYS ask for itemized bill\n• Errors are common - dispute them\n• Cash pay discounts can be 20-50%\n• Payment plans usually 0% interest\n• Negotiate BEFORE it goes to collections`,
        },
        rent: {
          prep: `• Research comparable rents nearby\n• Document your history (on-time payments, good tenant)\n• Know the market (renter's vs landlord's market)\n• Time it right (before lease renewal)`,
          script: `"Hi, I've really enjoyed living here and I'd like to renew. I've been a great tenant - always paid on time and took care of the place. I'm hoping we can keep the rent the same or close to it. Is there flexibility?"`,
          tips: `• Offer to sign longer lease for better rate\n• Mid-month moves have more negotiating power\n• Landlords hate turnover - costs them money\n• Offer to handle minor repairs yourself`,
        },
        utility: {
          prep: `• Review usage patterns\n• Check for budget billing programs\n• Look into assistance programs\n• Research smart home savings`,
          script: `"Hi, I'm looking to lower my utility bill. Are there any programs, discounts, or budget billing options I might qualify for?"`,
          tips: `• Budget billing smooths out seasonal spikes\n• Many have low-income assistance programs\n• Ask about energy audits (often free)\n• Check for rebates on efficient appliances`,
        },
      };

      const info = scripts[billType];

      response += `**📋 Before You Call:**\n${info.prep}\n\n`;
      response += `**📱 What to Say:**\n${info.script}\n\n`;
      response += `**💡 Pro Tips:**\n${info.tips}\n\n`;

      if (currentAmount) {
        const targetSavings = Math.round(currentAmount * 0.2);
        response += `**Your Goal:** Save ~$${targetSavings}/month ($${targetSavings * 12}/year)\n\n`;
      }

      response += `**Remember:** The worst they can say is no. Be polite, be persistent, and don't take the first "no" as final. You've got this!`;

      return response;
    },
  });
}

export function createTriggersNegotiationTools(deps: FinancialHabitsDeps) {
  return {
    logSpendingTrigger: build_logSpendingTrigger(deps),
    getSpendingTriggerPatterns: build_getSpendingTriggerPatterns(deps),
    getBillNegotiationScript: build_getBillNegotiationScript(deps),
  };
}
