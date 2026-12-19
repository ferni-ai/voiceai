/**
 * Support system, authentic living, and wellness check-in response formatters.
 *
 * @module tools/domains/coaching-support/support-wellness-handlers
 */

export function formatBuildSupportSystem(currentState?: string, need?: string): string {
  let response = `**Building Your Support System**\n\n`;

  response += `Everyone needs people. A strong support system is one of the best predictors of wellbeing.\n\n`;

  if (currentState === 'isolated') {
    response += `Starting from a place of isolation is hard, but it's possible to build connections. Start small.\n\n`;
  }

  response += `**Types of Support You Need:**\n\n`;
  response += `1. **Emotional Support** - People who listen and understand\n`;
  response += `2. **Practical Support** - People who help with tangible needs\n`;
  response += `3. **Companionship** - People to do things with\n`;
  response += `4. **Informational Support** - People with advice or expertise\n\n`;

  response += `**Building Connections:**\n\n`;

  response += `**1. Start with Existing Ties**\n`;
  response += `- Reconnect with people you've drifted from\n`;
  response += `- Deepen existing acquaintances\n\n`;

  response += `**2. Put Yourself in Position**\n`;
  response += `- Join groups around interests\n`;
  response += `- Be a "regular" somewhere\n`;
  response += `- Say yes to invitations\n\n`;

  response += `**3. Be Vulnerable First**\n`;
  response += `- Sharing creates connection\n`;
  response += `- Ask for help - it actually builds relationship\n`;
  response += `- Be willing to initiate\n\n`;

  response += `**4. Invest Time**\n`;
  response += `- Friendship takes repeated contact\n`;
  response += `- Follow up, show up, be reliable\n\n`;

  if (need) {
    response += `---\n\nYou mentioned needing: ${need}\n`;
  }

  response += `What kind of support feels most missing in your life right now?`;

  return response;
}

export function formatAuthenticLiving(challenge?: string): string {
  let response = `**Living Authentically**\n\n`;

  response += `Authenticity is the daily practice of letting go of who we think we should be and embracing who we are.\n\n`;

  if (challenge) {
    response += `Your challenge: ${challenge}\n\n`;
  }

  response += `**What Gets in the Way:**\n`;
  response += `- Fear of judgment or rejection\n`;
  response += `- Not knowing who you really are (under all the "shoulds")\n`;
  response += `- Habits of people-pleasing\n`;
  response += `- Environments that don't accept the real you\n\n`;

  response += `**Practices for Authenticity:**\n\n`;

  response += `**1. Know Your Values**\n`;
  response += `- What matters most to you?\n`;
  response += `- Are you living in alignment with these?\n\n`;

  response += `**2. Notice the "Shoulds"**\n`;
  response += `- Who told you should be this way?\n`;
  response += `- Is it true? Is it yours?\n\n`;

  response += `**3. Practice Small Truths**\n`;
  response += `- Share your real opinion\n`;
  response += `- Say no when you mean no\n`;
  response += `- Express your needs\n\n`;

  response += `**4. Accept the Cost**\n`;
  response += `- Not everyone will like the real you\n`;
  response += `- That's the price of authenticity\n`;
  response += `- The right people will appreciate it\n\n`;

  response += `**5. Forgive Your Past Self**\n`;
  response += `- You did what you needed to survive\n`;
  response += `- Now you can choose differently\n\n`;

  response += `Where do you feel most inauthentic right now?`;

  return response;
}

export function formatWellnessCheckin(focus?: string): string {
  let response = `**Wellness Check-in**\n\n`;

  response += `Let's take a moment to check in with how you're doing across different dimensions.\n\n`;

  const areas = focus === 'full' || !focus ? ['physical', 'mental', 'social', 'purpose'] : [focus];

  if (areas.includes('physical')) {
    response += `**Physical Wellness:**\n`;
    response += `- How's your sleep? (quality and quantity)\n`;
    response += `- How's your energy level?\n`;
    response += `- Are you moving your body?\n`;
    response += `- How's your nutrition?\n`;
    response += `- Any physical symptoms to pay attention to?\n\n`;
  }

  if (areas.includes('mental')) {
    response += `**Mental/Emotional Wellness:**\n`;
    response += `- How's your mood overall?\n`;
    response += `- Stress level? (1-10)\n`;
    response += `- Are you doing things you enjoy?\n`;
    response += `- How's your self-talk lately?\n`;
    response += `- Any anxiety or depression to note?\n\n`;
  }

  if (areas.includes('social')) {
    response += `**Social Wellness:**\n`;
    response += `- Are you connecting with people who matter?\n`;
    response += `- Do you feel supported?\n`;
    response += `- Any relationships needing attention?\n`;
    response += `- How's your work-life balance?\n\n`;
  }

  if (areas.includes('purpose') || areas.includes('spiritual')) {
    response += `**Purpose/Meaning:**\n`;
    response += `- Do you feel like your life has direction?\n`;
    response += `- Are you spending time on what matters?\n`;
    response += `- What's giving you meaning right now?\n\n`;
  }

  response += `---\n\nAs you consider these areas, which feels most important to address right now?`;

  return response;
}
