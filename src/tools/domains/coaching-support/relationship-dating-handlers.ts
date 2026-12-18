/**
 * Breakup support, dating advice, and dating app strategy response formatters.
 *
 * @module tools/domains/coaching-support/relationship-dating-handlers
 */

export function formatBreakupSupport(timeframe?: string): string {
  let response = `**Breakup Support**\n\n`;

  response += `Breakups are a form of grief. What you're feeling is normal and valid.\n\n`;

  if (timeframe) {
    response += `It's been: ${timeframe}\n\n`;
  }

  response += `**What to Expect:**\n\n`;
  response += `- Waves of emotion (grief isn't linear)\n`;
  response += `- Good days and bad days\n`;
  response += `- Missing them even if it was the right choice\n`;
  response += `- Questioning everything\n`;
  response += `- Physical symptoms (sleep, appetite, energy)\n\n`;

  response += `**What Helps:**\n\n`;

  response += `**1. Feel Your Feelings**\n`;
  response += `- Don't rush to "move on"\n`;
  response += `- Cry if you need to\n`;
  response += `- Write, talk, process\n\n`;

  response += `**2. Maintain Basic Self-Care**\n`;
  response += `- Eat something, even if you're not hungry\n`;
  response += `- Try to sleep\n`;
  response += `- Gentle movement helps\n\n`;

  response += `**3. Lean on Support**\n`;
  response += `- Friends and family who care\n`;
  response += `- You don't have to go through this alone\n\n`;

  response += `**4. Protect Your Recovery**\n`;
  response += `- Limited or no contact with your ex (for now)\n`;
  response += `- Stay off their social media\n`;
  response += `- Don't make big decisions right now\n\n`;

  response += `**5. Be Patient**\n`;
  response += `- Healing takes time - there's no shortcut\n`;
  response += `- One day you'll realize you're okay\n\n`;

  response += `What's the hardest part right now?`;

  return response;
}

export function formatDatingAdvice(situation?: string, concern?: string): string {
  let response = `**Dating Guidance**\n\n`;

  if (situation) {
    response += `Situation: ${situation}\n\n`;
  }

  response += `**Core Dating Principles:**\n\n`;

  response += `**1. Know Yourself First**\n`;
  response += `- What do you actually want?\n`;
  response += `- What are your non-negotiables?\n`;
  response += `- What are you flexible on?\n\n`;

  response += `**2. Be Authentically You**\n`;
  response += `- Don't perform a version of yourself\n`;
  response += `- The right person will like the real you\n`;
  response += `- Vulnerability builds connection\n\n`;

  response += `**3. Look for Character**\n`;
  response += `- How do they treat others?\n`;
  response += `- How do they handle stress or conflict?\n`;
  response += `- Are they consistent over time?\n\n`;

  response += `**4. Trust Your Gut**\n`;
  response += `- If something feels off, pay attention\n`;
  response += `- You don't owe anyone your time\n`;
  response += `- It's okay to walk away\n\n`;

  response += `**5. Pace Yourself**\n`;
  response += `- Chemistry isn't the same as compatibility\n`;
  response += `- Let things develop naturally\n`;
  response += `- Someone eager to rush may be a red flag\n\n`;

  if (concern) {
    response += `---\n\nAbout your concern: "${concern}"\n`;
  }

  response += `What specific dating situation would you like to talk through?`;

  return response;
}

export function formatDatingAppStrategy(challenge?: string): string {
  let response = `**Dating App Strategy**\n\n`;

  if (challenge) {
    response += `Challenge: ${challenge}\n\n`;
  }

  response += `**Profile Optimization:**\n\n`;

  response += `**Photos:**\n`;
  response += `- Lead with a clear face photo (smiling)\n`;
  response += `- Include full-body and activity photos\n`;
  response += `- Show, don't tell (doing hobbies, with friends)\n`;
  response += `- Good lighting and quality matter\n`;
  response += `- Get feedback from friends\n\n`;

  response += `**Bio:**\n`;
  response += `- Specific > generic ("I love hiking to waterfalls" > "I love being outdoors")\n`;
  response += `- Show personality and humor\n`;
  response += `- Include conversation starters\n`;
  response += `- Be honest about what you want\n`;
  response += `- Keep it positive\n\n`;

  response += `**Strategy:**\n\n`;

  response += `**1. Quality Over Quantity**\n`;
  response += `- Be selective with swipes\n`;
  response += `- Send thoughtful messages, not copy-paste\n\n`;

  response += `**2. Move to Real Life**\n`;
  response += `- Don't text forever - meet in person\n`;
  response += `- Video call first if you're nervous\n`;
  response += `- Coffee or drinks, not dinner (keep it low-stakes)\n\n`;

  response += `**3. Protect Your Energy**\n`;
  response += `- Limit time on apps\n`;
  response += `- Take breaks when needed\n`;
  response += `- Don't take rejection personally\n\n`;

  response += `What specific aspect of dating apps would you like help with?`;

  return response;
}
