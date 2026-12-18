/**
 * Professional development (learning path and networking) response formatters.
 */

export function formatCreateLearningPath(
  skill: string,
  currentLevel: 'beginner' | 'intermediate' | 'advanced',
  timeAvailable: string,
  learningStyle?: string
): string {
  let response = `**Learning Path: ${skill}**\n\n`;
  response += `Current level: ${currentLevel}\n`;
  response += `Time available: ${timeAvailable}\n`;
  if (learningStyle) response += `Learning style: ${learningStyle}\n`;
  response += `\n---\n\n`;

  response += `**Principles for Skill Development:**\n\n`;
  response += `1. **Deliberate practice** > passive consumption\n`;
  response += `   Don't just watch tutorials - build things, make mistakes\n\n`;
  response += `2. **Consistency** > intensity\n`;
  response += `   30 minutes daily beats 5 hours on weekends\n\n`;
  response += `3. **Projects** > exercises\n`;
  response += `   Real projects create real skills and portfolio pieces\n\n`;
  response += `4. **Community** accelerates learning\n`;
  response += `   Find others learning the same thing\n\n`;

  response += `**Suggested Path:**\n\n`;

  if (currentLevel === 'beginner') {
    response += `**Month 1: Foundations**\n`;
    response += `- Structured course or book on fundamentals\n`;
    response += `- Complete all exercises, don't skip ahead\n`;
    response += `- Take notes on key concepts\n\n`;
    response += `**Month 2: Practice**\n`;
    response += `- Simple projects applying what you learned\n`;
    response += `- Start following experts in this area\n`;
    response += `- Join a community or study group\n\n`;
    response += `**Month 3: Build**\n`;
    response += `- More complex project\n`;
    response += `- Teach someone else the basics (teaching cements learning)\n`;
    response += `- Identify intermediate resources\n`;
  } else if (currentLevel === 'intermediate') {
    response += `**Intermediate → Advanced:**\n\n`;
    response += `- Work on increasingly complex projects\n`;
    response += `- Contribute to open source or professional projects\n`;
    response += `- Learn adjacent skills that complement this one\n`;
    response += `- Find a mentor or expert to learn from\n`;
    response += `- Teach beginners (deepens your understanding)\n`;
    response += `- Follow cutting-edge developments in the field\n`;
  } else {
    response += `**Advanced → Expert:**\n\n`;
    response += `- Create original work in the field\n`;
    response += `- Speak, write, or teach publicly\n`;
    response += `- Mentor others\n`;
    response += `- Stay current with latest developments\n`;
    response += `- Connect with other experts\n`;
    response += `- Specialize in a niche area\n`;
  }

  response += `\n---\n\nWhat specific resources or next steps would be most helpful?`;

  return response;
}

export function formatExpandNetwork(goal: string, comfort?: string): string {
  let response = `**Strategic Networking**\n\n`;
  response += `Goal: ${goal}\n\n`;

  if (comfort === 'very-uncomfortable') {
    response += `**For Introverts & Networking-Averse:**\n\n`;
    response += `Good news: Effective networking doesn't require being an extrovert.\n\n`;
    response += `- Quality over quantity - a few genuine connections > many shallow ones\n`;
    response += `- One-on-one is fine - you don't have to work the room\n`;
    response += `- Online counts - LinkedIn, Twitter, Slack communities\n`;
    response += `- Focus on helping others - takes pressure off you\n`;
    response += `- Prepare talking points - reduces anxiety\n\n`;
  }

  response += `**Networking Strategies:**\n\n`;

  response += `**1. Leverage Existing Connections**\n`;
  response += `- Reconnect with former colleagues\n`;
  response += `- Ask connections for introductions\n`;
  response += `- Join alumni networks\n\n`;

  response += `**2. Create Value First**\n`;
  response += `- Share useful content\n`;
  response += `- Make introductions for others\n`;
  response += `- Offer your expertise\n`;
  response += `- Congratulate others on wins\n\n`;

  response += `**3. Strategic New Connections**\n`;
  response += `- Informational interviews (ask to learn about their path)\n`;
  response += `- Industry events and conferences\n`;
  response += `- Online communities in your field\n`;
  response += `- Comment thoughtfully on others' content\n\n`;

  response += `**4. Maintain Relationships**\n`;
  response += `- Regular touchpoints (quarterly minimum for key connections)\n`;
  response += `- Remember details about people\n`;
  response += `- Congratulate on milestones\n`;
  response += `- Share relevant articles or opportunities\n\n`;

  if (goal === 'job-search') {
    response += `---\n\n**For Job Searching Specifically:**\n`;
    response += `- Let your network know you're looking\n`;
    response += `- Ask for introductions to specific companies or roles\n`;
    response += `- Employee referrals significantly increase your chances\n`;
    response += `- Don't just ask for jobs - ask for advice and information\n`;
  }

  response += `\n---\n\nWould you like help with outreach messages or preparing for conversations?`;

  return response;
}
