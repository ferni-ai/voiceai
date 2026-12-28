/**
 * Behavioral Insight, Briefing, Lever & Bias Formatters
 *
 * Pure formatting helpers for behavioral analysis, insight briefings,
 * lever-finder coaching, pattern journal logging, and cognitive bias reviews.
 *
 * @module tools/domains/research/insights/insights-coaching-formatters
 */

export function formatBehavioralInsight(behavior: string, context?: string): string {
  let response = `🧠 **BEHAVIORAL INSIGHT: "${behavior}"**\n\n`;
  response += `**What Your Brain Is Actually Doing:**\n\n`;
  response += `**Possible Bias #1: Present Bias**\n`;
  response += `Your brain is hardwired to overvalue NOW vs. later. The immediate reward (the purchase, the snack, the skip) feels HUGE. The future consequence feels abstract.\n\n`;
  response += `**Possible Bias #2: Loss Aversion**\n`;
  response += `If you're avoiding change, it might be because the fear of losing what you have (even if it's not serving you) is stronger than the appeal of gaining something better.\n\n`;
  response += `**Possible Bias #3: Status Quo Bias**\n`;
  response += `Humans are wired to keep doing what they're doing. Change feels risky. The current behavior, even if harmful, feels "safe" because it's known.\n\n`;

  if (context) {
    response += `**Given Your Context:**\n`;
    response += `"${context}" suggests there's an emotional trigger pattern here. `;
    response += `The behavior isn't random - it's a response to something.\n\n`;
  }

  response += `**What Would Actually Work:**\n`;
  response += `1. **Make the new behavior the default** - Remove friction from the good choice\n`;
  response += `2. **Make the old behavior harder** - Add friction to the problematic choice\n`;
  response += `3. **Connect to identity** - "I'm the type of person who..." is more powerful than willpower\n`;
  response += `4. **Shrink the change** - The behavior change you can do is better than the one you "should" do\n\n`;
  response += `**The Real Question:**\n`;
  response += `What is this behavior giving you that you're not getting elsewhere? Answer that, and we've found the lever.`;
  return response;
}

export function formatInsightBriefing(topic: string, depth: 'quick' | 'standard' | 'deep'): string {
  let response = `📋 **INSIGHT BRIEFING: ${topic.toUpperCase()}**\n\n`;
  response += `**The Two-Minute Version:**\n`;
  response += `Based on patterns I've seen, here's what matters about ${topic}:\n\n`;
  response += `1. **The Data Says:** A few metrics matter more than the rest, and the ones people track are often not those.\n\n`;
  response += `2. **The Hidden Pattern:** There's usually a connection between ${topic} and another life domain that people miss.\n\n`;
  response += `3. **The Behavioral Reality:** Logic alone won't fix ${topic} challenges. There's an emotional component.\n\n`;

  if (depth === 'standard' || depth === 'deep') {
    response += `**Going Deeper:**\n\n`;
    response += `• What predicts success in this area: consistency over intensity\n`;
    response += `• What predicts failure: trying to change too much at once\n`;
    response += `• The keystone habit for this area: varies by person - let's find yours\n\n`;
  }

  if (depth === 'deep') {
    response += `**The Full Analysis:**\n\n`;
    response += `I'd want to look at:\n`;
    response += `• Your specific data in this area (last 90 days)\n`;
    response += `• Connected domains (time, habits, spending, goals)\n`;
    response += `• Pattern history (what's worked and what hasn't)\n`;
    response += `• Trigger analysis (what drives the good and bad patterns)\n\n`;
    response += `Want me to do the full cross-domain analysis?`;
  } else {
    response += `**Want to Go Deeper?**\n`;
    response += `I can do a full cross-domain analysis connecting ${topic} to your other data. Just say the word.`;
  }

  return response;
}

export function formatLeverFinder(currentChallenges: string[]): string {
  let response = `🎯 **THE LEVER FINDER**\n\n`;
  response += `You listed ${currentChallenges.length} challenges. Here's what I see:\n\n`;
  response += `**Your Challenges:**\n`;
  currentChallenges.forEach((c, i) => {
    response += `${i + 1}. ${c}\n`;
  });
  response += '\n';

  response += `**The Pattern:**\n`;
  response += `These aren't ${currentChallenges.length} separate problems. They're ONE problem showing up in ${currentChallenges.length} places.\n\n`;
  response += `**The Root Cause Analysis:**\n`;
  response += `When multiple life areas struggle simultaneously, there's usually:\n`;
  response += `• A time/energy constraint (you're depleted)\n`;
  response += `• A mindset constraint (you're overwhelmed)\n`;
  response += `• A system constraint (your environment isn't set up for success)\n\n`;
  response += `**THE LEVER:**\n`;
  response += `Based on how these challenges interconnect, the highest-leverage change is:\n\n`;
  response += `📍 **Protect one hour of uncommitted time daily.**\n\n`;
  response += `Why? Everything on your list requires capacity. You don't have capacity. `;
  response += `Without capacity, no intervention works. With capacity, most problems become manageable.\n\n`;
  response += `**The Test:**\n`;
  response += `Protect the hour for ONE week. Don't use it productively - leave it empty. `;
  response += `Watch what happens to the rest of your challenges.\n\n`;
  response += `Some of these may ease with NO direct intervention, because they can be symptoms of the same root cause. `;
  response += `Watch which ones do.`;
  return response;
}

export function formatPatternObservation(params: {
  observation: string;
  domain: string;
  potentialPattern?: string;
  triggerContext?: string;
  now: Date;
}): string {
  let response = `📓 **PATTERN JOURNAL ENTRY LOGGED**\n\n`;
  response += `**Date:** ${params.now.toLocaleDateString()}\n`;
  response += `**Domain:** ${params.domain}\n`;
  response += `**Observation:** "${params.observation}"\n`;
  if (params.triggerContext) response += `**Context:** ${params.triggerContext}\n`;
  if (params.potentialPattern) response += `**Your Hypothesis:** ${params.potentialPattern}\n`;
  response += `\n---\n\n`;
  response += `**Peter's Feedback:**\n\n`;
  response += `Good eye! This is exactly how pattern recognition develops. `;
  response += `Most observations go nowhere—but the practice of NOTICING builds the muscle.\n\n`;
  response += `**Questions to Explore:**\n`;
  response += `1. Have you noticed this before? If so, how many times?\n`;
  response += `2. What else was happening when you noticed this?\n`;
  response += `3. Does this connect to anything in other areas of your life?\n`;
  response += `4. If this IS a pattern, what would you do differently?\n\n`;
  response += `**Next Step:**\n`;
  response += `Watch for this again over the next week. `;
  response += `If you see it 3+ more times, we might have a real pattern worth investigating.\n\n`;
  response += `**Peter's Wisdom:**\n`;
  response += `"Most journal entries go nowhere. The few that do are worth the ink."`;
  return response;
}

export function formatBehavioralBiasAnalysis(params: {
  situation: string;
  context?: string;
  recentHistory?: string;
}): string {
  let response = `🧠 **BEHAVIORAL BIAS ANALYSIS**\n\n`;
  response += `**Situation:** "${params.situation}"\n`;
  if (params.context) response += `**Context:** ${params.context}\n`;
  if (params.recentHistory) response += `**History:** ${params.recentHistory}\n`;
  response += `\n---\n\n`;
  response += `**Potential Biases at Play:**\n\n`;
  response += `**1. Present Bias** 🎁\n`;
  response += `*Is immediate gratification overriding future benefits?*\n`;
  response += `Signs: "I'll start tomorrow," "Just this once," "I deserve it"\n`;
  response += `Counter: Make future rewards feel present, use commitment devices\n\n`;
  response += `**2. Loss Aversion** 😰\n`;
  response += `*Is fear of loss preventing action?*\n`;
  response += `Signs: Holding onto bad situations, fear of change, "I've already invested so much"\n`;
  response += `Counter: Frame as what you're LOSING by not changing\n\n`;
  response += `**3. Status Quo Bias** 🔄\n`;
  response += `*Is "this is how I've always done it" the real reason?*\n`;
  response += `Signs: Resistance to change despite clear benefits\n`;
  response += `Counter: Make new behavior the default, reduce friction\n\n`;
  response += `**4. Sunk Cost Fallacy** 💸\n`;
  response += `*Are past investments driving the decision?*\n`;
  response += `Signs: "I've already put so much into this," finishing things you don't enjoy\n`;
  response += `Counter: Ask "If I were starting fresh, would I choose this?"\n\n`;
  response += `**5. Confirmation Bias** 🔍\n`;
  response += `*Are you only seeing evidence that supports what you want to believe?*\n`;
  response += `Signs: Strong conviction with one-sided evidence\n`;
  response += `Counter: Actively seek disconfirming evidence\n\n`;
  response += `---\n\n`;
  response += `**Peter's Analysis:**\n`;
  response += `Based on your situation, I'd guess these biases are most likely at play: `;
  response += `**Present Bias** and **Status Quo Bias**. `;
  response += `The question isn't whether biases are operating—they always are. `;
  response += `The question is: can you design around them instead of fighting them?\n\n`;
  response += `**The Real Question:**\n`;
  response += `What would you advise a friend in this exact situation? `;
  response += `Often we can see others' biases clearly but miss our own.`;
  return response;
}
