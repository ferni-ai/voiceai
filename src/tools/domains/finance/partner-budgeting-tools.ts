/**
 * Partner & Family Budgeting Tool Handlers
 *
 * Extracted via pure byte-equal move from `financial-habits.ts`.
 *
 * @module tools/domains/finance/partner-budgeting-tools
 */

export async function executeCreateSharedBudget({
  budgetType,
  income1,
  income2,
  sharedExpenses,
}: {
  budgetType: 'yours-mine-ours' | 'fully-joint' | 'proportional' | 'assigned-categories';
  income1?: number;
  income2?: number;
  sharedExpenses?: number;
}): Promise<string> {
  let response = `👫 **Shared Budget Setup: ${budgetType.replace('-', ' ').replace('-', ' ')}**\n\n`;

  switch (budgetType) {
    case 'yours-mine-ours':
      response += `**How it works:**\n`;
      response += `• Each person keeps their own account\n`;
      response += `• Create ONE shared account for joint expenses\n`;
      response += `• Each contributes to the shared account\n`;
      response += `• Personal spending stays personal\n\n`;

      if (income1 && income2 && sharedExpenses) {
        const total = income1 + income2;
        const percent1 = income1 / total;
        const percent2 = income2 / total;
        const contrib1 = sharedExpenses * percent1;
        const contrib2 = sharedExpenses * percent2;

        response += `**Your Numbers:**\n`;
        response += `• Shared expenses: $${sharedExpenses.toLocaleString()}/month\n`;
        response += `• Person 1 contributes: $${contrib1.toFixed(0)} (${(percent1 * 100).toFixed(0)}%)\n`;
        response += `• Person 2 contributes: $${contrib2.toFixed(0)} (${(percent2 * 100).toFixed(0)}%)\n\n`;
      }

      response += `**Why it works:** Independence + partnership. No one feels controlled, but bills are covered.\n`;
      break;

    case 'fully-joint':
      response += `**How it works:**\n`;
      response += `• All income goes to one account\n`;
      response += `• All expenses come from one account\n`;
      response += `• Full transparency and shared decisions\n\n`;

      response += `**Best for:** High-trust couples who want simplicity\n\n`;
      response += `**Watch out for:** Make sure both partners have equal access and say in spending decisions\n\n`;
      response += `**Pro tip:** Give each person a "no questions asked" allowance for personal spending\n`;
      break;

    case 'proportional':
      response += `**How it works:**\n`;
      response += `• Each person contributes based on income percentage\n`;
      response += `• If you earn 60%, you pay 60% of shared expenses\n`;
      response += `• Remaining money is personal\n\n`;

      if (income1 && income2 && sharedExpenses) {
        const total = income1 + income2;
        const percent1 = Math.round((income1 / total) * 100);
        const percent2 = Math.round((income2 / total) * 100);
        const contrib1 = sharedExpenses * (percent1 / 100);
        const contrib2 = sharedExpenses * (percent2 / 100);
        const leftover1 = income1 - contrib1;
        const leftover2 = income2 - contrib2;

        response += `**Your Numbers:**\n`;
        response += `Person 1: ${percent1}% of income ($${income1.toLocaleString()})\n`;
        response += `→ Contributes $${contrib1.toFixed(0)} to shared expenses\n`;
        response += `→ Keeps $${leftover1.toFixed(0)} personal\n\n`;
        response += `Person 2: ${percent2}% of income ($${income2.toLocaleString()})\n`;
        response += `→ Contributes $${contrib2.toFixed(0)} to shared expenses\n`;
        response += `→ Keeps $${leftover2.toFixed(0)} personal\n\n`;
      }

      response += `**Why it works:** Feels fair when incomes differ significantly\n`;
      break;

    case 'assigned-categories':
      response += `**How it works:**\n`;
      response += `• Each person "owns" certain expense categories\n`;
      response += `• Person A pays rent/mortgage\n`;
      response += `• Person B pays utilities, groceries, etc.\n`;
      response += `• Each manages their categories independently\n\n`;

      response += `**Example split:**\n`;
      response += `Person A: Housing, insurance, car payment\n`;
      response += `Person B: Groceries, utilities, subscriptions, dining\n\n`;

      response += `**Why it works:** Clear ownership, less coordination needed\n`;
      response += `**Watch out for:** Make sure the split is actually fair in total!\n`;
      break;
  }

  response += `\n**Money Date Tip:** Schedule a monthly 15-minute "money date" to review how things are going. Keep it light - maybe with wine. 🍷`;

  return response;
}

export async function executeGetPartnerMoneyTalkGuide({
  topic,
}: {
  topic:
    | 'starting-the-conversation'
    | 'debt-disclosure'
    | 'spending-differences'
    | 'big-purchase'
    | 'financial-goals'
    | 'income-disparity';
}): Promise<string> {
  const guides: Record<string, { intro: string; prompts: string[]; tips: string }> = {
    'starting-the-conversation': {
      intro: `Starting money conversations can feel awkward, but it's one of the most important talks you'll have.`,
      prompts: [
        'What did you learn about money growing up?',
        "What's your biggest financial fear?",
        "What does 'financial security' look like to you?",
        'How do you feel about debt?',
        "What's something you'd never compromise on spending-wise?",
      ],
      tips: `• Pick a calm, relaxed time (not during a fight about money!)\n• Frame it as curiosity, not interrogation\n• Share your own answers first\n• Listen without judgment\n• This is a first conversation, not the only one`,
    },
    'debt-disclosure': {
      intro: `Sharing debt can be scary, but secrets are worse for relationships than debt is.`,
      prompts: [
        'I want to be completely honest about my finances...',
        "I have some debt I haven't told you about...",
        'Before we combine finances, you should know...',
        "I'm working on paying off [amount]...",
      ],
      tips: `• Don't wait until you "have to" tell them\n• Come with a plan, not just the problem\n• Focus on what you're doing about it\n• Remember: they might have their own debt too\n• The response tells you a lot about the relationship`,
    },
    'spending-differences': {
      intro: `Spenders and savers often end up together. It's not a problem - it's a balance to find.`,
      prompts: [
        'It seems like we think about spending differently...',
        'When you [spend/save], I feel...',
        'What does that purchase mean to you?',
        'Can we find a middle ground where...',
        "What if we each had 'no questions asked' money?",
      ],
      tips: `• Neither style is "right"\n• Try to understand WHY they spend/save\n• Set shared rules, but allow personal freedom\n• Consider allowances for guilt-free spending\n• Focus on shared goals, not daily battles`,
    },
    'big-purchase': {
      intro: `Major purchases need alignment. Here's how to get there together.`,
      prompts: [
        "I've been thinking about [purchase]. Can we talk through it?",
        "What's your gut reaction to spending [amount] on this?",
        'How would this fit into our financial goals?',
        'What concerns do you have?',
        'What would need to be true for this to feel right?',
      ],
      tips: `• Set a threshold for "we discuss this first"\n• Make a pros/cons list together\n• Sleep on big decisions\n• Consider: if one person really wants it and one doesn't, how do you decide?\n• Have a cooling-off period for major purchases`,
    },
    'financial-goals': {
      intro: `Aligned goals make everything easier. Here's how to find them.`,
      prompts: [
        'Where do you see us financially in 5 years?',
        "What's your dream lifestyle?",
        'What would you do if we had no money worries?',
        'What are you willing to sacrifice for?',
        "What's non-negotiable for you?",
      ],
      tips: `• Dream big first, then get practical\n• Look for overlapping values\n• Rank priorities together\n• Write down your shared goals\n• Review quarterly - goals change!`,
    },
    'income-disparity': {
      intro: `When one partner earns significantly more, it can create complicated dynamics.`,
      prompts: [
        'How do you feel about our income difference?',
        'Does the current setup feel fair to both of us?',
        "What would 'equal' look like in our situation?",
        'How do we handle major decisions?',
        'Is there resentment building anywhere?',
      ],
      tips: `• Higher earner ≠ more say in decisions\n• Consider proportional contributions\n• Value non-financial contributions (childcare, household)\n• The lower earner shouldn't feel like they're asking for permission\n• Revisit this as circumstances change`,
    },
  };

  const guide = guides[topic];

  let response = `💑 **Partner Money Talk: ${topic.replace(/-/g, ' ')}**\n\n`;
  response += `${guide.intro}\n\n`;
  response += `**Conversation Starters:**\n`;
  for (const prompt of guide.prompts) {
    response += `• "${prompt}"\n`;
  }
  response += `\n**Tips:**\n${guide.tips}\n\n`;
  response += `**Remember:** The goal isn't to "win" - it's to understand each other and find solutions that work for both of you. 💜`;

  return response;
}
