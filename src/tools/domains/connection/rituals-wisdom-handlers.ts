/**
 * Small acts, connection wisdom, and cross-persona response formatters.
 */

import { CONNECTION_WISDOM } from './connection-wisdom-data.js';

export function formatSmallActsOfConnection(
  timeAvailable: '2-minutes' | '15-minutes' | '1-hour' | 'more',
  energyLevel?: 'low' | 'medium' | 'high'
): string {
  let response = `**Small Acts of Connection**\n\n`;

  response += `Time available: ${timeAvailable}\n`;
  if (energyLevel) {
    response += `Energy: ${energyLevel}\n`;
  }
  response += `\n---\n\n`;

  response += `Connection doesn't require big gestures. Small, consistent acts build relationships over time.\n\n`;

  switch (timeAvailable) {
    case '2-minutes':
      response += `**2-Minute Connection Acts:**\n\n`;
      response += `- Text someone: "Thinking of you" or "Saw this and thought of you"\n`;
      response += `- Reply to someone's social media post with something genuine\n`;
      response += `- Send a voice memo instead of a text\n`;
      response += `- Thank someone specifically for something they did\n`;
      response += `- Make eye contact and genuinely greet someone\n`;
      break;

    case '15-minutes':
      response += `**15-Minute Connection Acts:**\n\n`;
      response += `- Call someone instead of texting\n`;
      response += `- Write a thoughtful message to an old friend\n`;
      response += `- Have a real conversation with a coworker (not about work)\n`;
      response += `- Send a card or note to someone\n`;
      response += `- Video call someone briefly\n`;
      break;

    case '1-hour':
      response += `**1-Hour Connection Acts:**\n\n`;
      response += `- Coffee or lunch with someone\n`;
      response += `- Walk with a friend\n`;
      response += `- Help someone with something\n`;
      response += `- Attend a class or group activity\n`;
      response += `- Cook a meal for someone (or with them)\n`;
      break;

    case 'more':
      response += `**Deeper Connection Acts:**\n\n`;
      response += `- Host a gathering at your home\n`;
      response += `- Plan an outing or trip with friends\n`;
      response += `- Volunteer together\n`;
      response += `- Be there for someone going through something hard\n`;
      response += `- Have a long, deep conversation\n`;
      break;
  }

  if (energyLevel === 'low') {
    response += `\n**Low-energy options:**\n`;
    response += `When energy is low, connection can still happen:\n`;
    response += `- Body doubling (being in same space, doing separate things)\n`;
    response += `- Watching something together virtually\n`;
    response += `- Voice messages that don't require real-time energy\n`;
    response += `- Just saying "I'm struggling, can you just sit with me?"\n`;
  }

  response += `\n---\n\n`;
  response += `Which of these feels doable right now?`;

  return response;
}

export function formatShareConnectionWisdom(context: string): string {
  let response = `**Wisdom on Connection**\n\n`;

  const matchingWisdom = CONNECTION_WISDOM.filter(
    (w) => w.context === context || context === 'general'
  );
  const wisdomToShare = matchingWisdom.length > 0 ? matchingWisdom : CONNECTION_WISDOM.slice(0, 3);

  wisdomToShare.forEach((w) => {
    response += `> "${w.quote}"\n`;
    response += `> — ${w.attribution}\n\n`;
  });

  response += `---\n\n`;
  response += `What resonates with you?`;

  return response;
}

export function formatSharedConnectionInsight(
  targetPersona: 'maya' | 'jordan' | 'nayan' | 'ferni' | 'all'
): string {
  const targetName =
    targetPersona === 'all'
      ? 'the team'
      : targetPersona.charAt(0).toUpperCase() + targetPersona.slice(1);

  let response = `**Insight Shared with ${targetName}**\n\n`;

  if (targetPersona === 'maya') {
    response += `Maya can help build connection habits - small rituals that nurture relationships over time.`;
  } else if (targetPersona === 'jordan') {
    response += `Jordan can help plan social goals and milestones in your connection journey.`;
  } else if (targetPersona === 'nayan') {
    response += `Nayan can explore the deeper questions about belonging and what connection means to you.`;
  }

  return response;
}

export function formatMayaConcernShared(suggestedHabit?: string): string {
  let response = `**Concern Shared with Maya**\n\n`;
  response += `Maya specializes in building sustainable habits. She now knows about this connection concern.\n\n`;

  if (suggestedHabit) {
    response += `I mentioned that ${suggestedHabit.toLowerCase()} might help. She can design a tiny, doable version.`;
  } else {
    response += `She can help design small, consistent rituals to strengthen your connections over time.`;
  }

  return response;
}
