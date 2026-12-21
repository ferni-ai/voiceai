/**
 * Belonging, connection health, and solitude-balance formatters.
 */

import { CONNECTION_HEALTH, CONNECTION_WISDOM } from './connection-wisdom-data.js';

export function formatFindYourPeople(
  whatMatters: string,
  interests?: string[],
  identities?: string[],
  whatTheyveTried?: string
): string {
  let response = `**Finding Your People**\n\n`;

  response += `What matters to you: ${whatMatters}\n`;
  if (interests && interests.length > 0) {
    response += `Your interests: ${interests.join(', ')}\n`;
  }
  if (identities && identities.length > 0) {
    response += `Important identities: ${identities.join(', ')}\n`;
  }
  if (whatTheyveTried) {
    response += `What you've tried: ${whatTheyveTried}\n`;
  }
  response += `\n---\n\n`;

  response += `**"Your people" aren't random.**\n\n`;
  response += `They share something with you - values, interests, experiences, identity. `;
  response += `The trick is putting yourself where those people gather.\n\n`;

  response += `---\n\n`;

  response += `**Where communities form:**\n\n`;

  response += `**Around Interests:**\n`;
  response += `- Classes and workshops (pottery, coding, cooking)\n`;
  response += `- Sports leagues and fitness groups\n`;
  response += `- Hobby clubs (book clubs, gaming, hiking)\n`;
  response += `- Creative communities (writing groups, maker spaces)\n\n`;

  response += `**Around Values:**\n`;
  response += `- Volunteer organizations\n`;
  response += `- Activism and advocacy groups\n`;
  response += `- Religious or spiritual communities\n`;
  response += `- Professional associations with missions you believe in\n\n`;

  response += `**Around Identity:**\n`;
  response += `- Cultural organizations\n`;
  response += `- LGBTQ+ spaces\n`;
  response += `- Parent groups\n`;
  response += `- Recovery communities\n`;
  response += `- Professional identity groups\n\n`;

  response += `**Around Life Stage:**\n`;
  response += `- New parent groups\n`;
  response += `- New-to-city groups\n`;
  response += `- Career transition communities\n`;
  response += `- Retiree groups\n\n`;

  response += `---\n\n`;

  response += `**The key insight:**\n`;
  response += `Don't look for "friends." Look for activities with people who share what matters to you. `;
  response += `Friendships form as a byproduct.\n\n`;

  const wisdom = CONNECTION_WISDOM.find((w) => w.context === 'belonging');
  if (wisdom) {
    response += `> "${wisdom.quote}"\n`;
    response += `> — ${wisdom.attribution}\n\n`;
  }

  response += `Based on what matters to you, where might your people be gathering?`;

  return response;
}

export function formatCreateBelonging(currentContext: string, whatsMissing: string): string {
  let response = `**Creating Belonging**\n\n`;

  response += `Sometimes we wait to find belonging somewhere else. `;
  response += `But often, we can create it where we already are.\n\n`;

  response += `Your context: ${currentContext}\n`;
  response += `What you're missing: ${whatsMissing}\n\n`;

  response += `---\n\n`;

  response += `**The belonging-creation mindset:**\n\n`;
  response += `Instead of "Where do I belong?" ask:\n`;
  response += `"How can I create belonging here?"\n\n`;

  response += `You have more power than you think.\n\n`;

  response += `---\n\n`;

  response += `**Ways to create belonging:**\n\n`;

  response += `**Be a Connector:**\n`;
  response += `- Introduce people to each other\n`;
  response += `- Organize gatherings (even small ones)\n`;
  response += `- Be the person who remembers names and details\n`;
  response += `- Create recurring events\n\n`;

  response += `**Be a Regular:**\n`;
  response += `- Show up consistently at the same places\n`;
  response += `- Learn names of staff and other regulars\n`;
  response += `- Make a coffee shop, gym, or bar "your place"\n\n`;

  response += `**Be a Host:**\n`;
  response += `- Open your home (doesn't have to be fancy)\n`;
  response += `- Create traditions (monthly dinner, weekly walk)\n`;
  response += `- Be the one who gathers people\n\n`;

  response += `**Be a Contributor:**\n`;
  response += `- Volunteer in your community\n`;
  response += `- Help neighbors\n`;
  response += `- Participate in local events\n`;
  response += `- Join local boards or committees\n\n`;

  response += `---\n\n`;

  response += `**The truth about belonging:**\n`;
  response += `People who "belong" often started by creating belonging for others. `;
  response += `The host always belongs at the party.\n\n`;

  response += `What's one small way you could create connection in your current context?`;

  return response;
}

export function formatAssessConnectionHealth(selfAssessment: string): string {
  let response = `**Connection Health Check**\n\n`;

  response += `You described yourself as: ${selfAssessment}\n\n`;

  response += `---\n\n`;

  response += `**Healthy Connection Signs:**\n`;
  response += `_How many of these feel true for you?_\n\n`;
  CONNECTION_HEALTH.healthy_signs.forEach((sign) => {
    response += `☐ ${sign}\n`;
  });

  response += `\n**Warning Signs:**\n`;
  response += `_How many of these resonate?_\n\n`;
  CONNECTION_HEALTH.warning_signs.forEach((sign) => {
    response += `☐ ${sign}\n`;
  });

  response += `\n---\n\n`;

  response += `**Connection needs vary by person:**\n\n`;
  response += `- Introverts need fewer, deeper connections\n`;
  response += `- Extroverts need more frequent social contact\n`;
  response += `- Both need at least ONE person who really knows them\n\n`;

  response += `**The minimum for human flourishing:**\n`;
  response += `- At least one close confidant\n`;
  response += `- Some form of social connection weekly\n`;
  response += `- A sense of belonging somewhere\n\n`;

  response += `---\n\n`;

  response += `Based on those lists, what stands out to you? What do you have, and what's missing?`;

  return response;
}

export function formatBalanceAloneAndTogether(
  currentBalance: string,
  energyPattern?: string,
  whatFeelsOff?: string
): string {
  let response = `**Finding Your Balance**\n\n`;

  response += `Current balance: ${currentBalance}\n`;
  if (energyPattern) {
    response += `Energy pattern: ${energyPattern}\n`;
  }
  if (whatFeelsOff) {
    response += `What feels off: ${whatFeelsOff}\n`;
  }
  response += `\n---\n\n`;

  response += `**Solitude vs. Loneliness:**\n\n`;

  const wisdom = CONNECTION_WISDOM.find((w) => w.context === 'solitude-vs-loneliness');
  if (wisdom) {
    response += `> "${wisdom.quote}"\n`;
    response += `> — ${wisdom.attribution}\n\n`;
  }

  response += `**Solitude** is chosen, nourishing, peaceful.\n`;
  response += `**Loneliness** is unwanted, depleting, painful.\n\n`;
  response += `The same amount of alone time can be either, depending on choice and meaning.\n\n`;

  response += `---\n\n`;

  response += `**Finding your optimal balance:**\n\n`;

  response += `**If you're drained by too much socializing:**\n`;
  response += `- You might be an introvert - that's not a flaw\n`;
  response += `- Schedule recovery time after social events\n`;
  response += `- Choose quality connections over quantity\n`;
  response += `- One-on-one often beats groups\n`;
  response += `- It's okay to leave early or decline invitations\n\n`;

  response += `**If you're drained by too much alone time:**\n`;
  response += `- You might need more social contact than you're getting\n`;
  response += `- Work in public spaces (coffee shops, libraries)\n`;
  response += `- Create recurring social anchors in your week\n`;
  response += `- Even small interactions count (chatting with neighbors)\n`;
  response += `- Don't wait for perfect plans - any connection helps\n\n`;

  response += `---\n\n`;

  response += `**Reflection questions:**\n\n`;
  response += `- How many hours of solitude feels right per day?\n`;
  response += `- How many social interactions per week feel right?\n`;
  response += `- What's the difference between good alone time and bad alone time for you?\n`;
  response += `- What social activities fill you vs. drain you?\n\n`;

  response += `What would your ideal balance look like?`;

  return response;
}
