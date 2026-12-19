/**
 * Boundary, communication, and conflict resolution coaching response formatters.
 *
 * @module tools/domains/coaching-support/boundary-communication-handlers
 */

export function formatBoundaryCoaching(relationship?: string, situation?: string): string {
  let response = `**Setting Healthy Boundaries**\n\n`;

  if (relationship) {
    response += `Relationship: ${relationship}\n\n`;
  }

  response += `Boundaries aren't walls - they're guidelines for how you want to be treated.\n\n`;

  response += `**The Boundary Framework:**\n\n`;

  response += `**1. Identify the Need**\n`;
  response += `- What's not working for you right now?\n`;
  response += `- What would feel better?\n`;
  response += `- What do you need to protect?\n\n`;

  response += `**2. Communicate Clearly**\n`;
  response += `- Use "I" statements: "I need..." not "You always..."\n`;
  response += `- Be specific about the behavior and your need\n`;
  response += `- State consequences if needed, without threatening\n\n`;

  response += `**3. Sample Scripts**\n`;
  response += `- "I need some time to myself in the evenings."\n`;
  response += `- "I'm not available for work calls after 6pm."\n`;
  response += `- "I can't take on that project right now."\n`;
  response += `- "When you [behavior], I feel [feeling]. I need [request]."\n\n`;

  response += `**4. Hold the Boundary**\n`;
  response += `- Pushback is normal - hold firm\n`;
  response += `- You don't need to justify or over-explain\n`;
  response += `- Follow through on stated consequences\n\n`;

  response += `**Remember:**\n`;
  response += `- You're allowed to have needs\n`;
  response += `- "No" is a complete sentence\n`;
  response += `- Others' discomfort with your boundary is theirs to manage\n\n`;

  if (situation) {
    response += `---\n\nFor your situation: "${situation}"\n`;
  }

  response += `What boundary would you like to work on?`;

  return response;
}

export function formatCommunicationStrategy(context?: string, challenge?: string): string {
  let response = `**Communication Strategy**\n\n`;

  if (context) {
    response += `Context: ${context}\n\n`;
  }

  response += `**Core Communication Principles:**\n\n`;

  response += `**1. Listen First**\n`;
  response += `- Seek to understand before being understood\n`;
  response += `- Ask questions before sharing your view\n`;
  response += `- Reflect back what you hear\n\n`;

  response += `**2. Be Clear and Direct**\n`;
  response += `- Say what you mean\n`;
  response += `- Ask for what you need\n`;
  response += `- Don't hint or expect mind-reading\n\n`;

  response += `**3. Own Your Experience**\n`;
  response += `- "I feel..." not "You make me feel..."\n`;
  response += `- "I need..." not "You should..."\n`;
  response += `- Your perception is valid even if it differs\n\n`;

  response += `**4. Difficult Conversations Framework:**\n`;
  response += `- **Open:** "I want to talk about something important."\n`;
  response += `- **Observe:** Share facts, not judgments\n`;
  response += `- **Feel:** Share your emotional experience\n`;
  response += `- **Need:** State what you need\n`;
  response += `- **Request:** Make a specific ask\n\n`;

  if (challenge) {
    response += `---\n\nYour challenge: "${challenge}"\n`;
    response += `Let's work through how to approach this conversation.`;
  } else {
    response += `What conversation would you like help with?`;
  }

  return response;
}

export function formatConflictResolution(issue?: string): string {
  let response = `**Navigating Conflict**\n\n`;

  if (issue) {
    response += `The issue: ${issue}\n\n`;
  }

  response += `Conflict isn't inherently bad - it's how we handle it that matters.\n\n`;

  response += `**Conflict Resolution Steps:**\n\n`;

  response += `**1. Cool Down First**\n`;
  response += `- Don't engage when emotions are at their peak\n`;
  response += `- Take time if needed: "I need to think about this."\n`;
  response += `- But don't avoid indefinitely\n\n`;

  response += `**2. Understand Their Side**\n`;
  response += `- What might their experience be?\n`;
  response += `- What do they need that they're not getting?\n`;
  response += `- What's the most generous interpretation?\n\n`;

  response += `**3. Express Without Blame**\n`;
  response += `- "When X happened, I felt Y"\n`;
  response += `- Focus on impact, not intent\n`;
  response += `- Avoid "always" and "never"\n\n`;

  response += `**4. Find Common Ground**\n`;
  response += `- What do you both want?\n`;
  response += `- What can you agree on?\n`;
  response += `- Work from shared goals outward\n\n`;

  response += `**5. Problem-Solve Together**\n`;
  response += `- "How can we solve this?"\n`;
  response += `- Generate options without judging\n`;
  response += `- Find solutions that work for both\n\n`;

  response += `**If Resolution Isn't Possible:**\n`;
  response += `- Accept what you can't change\n`;
  response += `- Set boundaries to protect yourself\n`;
  response += `- Consider if the relationship is sustainable\n\n`;

  response += `What aspect of this conflict would you like to explore?`;

  return response;
}
