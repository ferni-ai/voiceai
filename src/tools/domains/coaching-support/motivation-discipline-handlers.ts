/**
 * Motivation, discipline, and procrastination coaching response formatters.
 *
 * @module tools/domains/coaching-support/motivation-discipline-handlers
 */

export function formatMotivationCoaching(area?: string, currentState?: string): string {
  let response = `**Finding Your Motivation**\n\n`;

  if (area) {
    response += `Let's explore what's happening with ${area}.\n\n`;
  }

  response += `**Understanding What Drives You:**\n\n`;
  response += `Motivation isn't one-size-fits-all. What works depends on your type:\n\n`;

  response += `**1. Intrinsic Motivation** (Doing it for the love of it)\n`;
  response += `- Connect to meaning: Why does this matter to you personally?\n`;
  response += `- Focus on mastery: What skills are you building?\n`;
  response += `- Find the joy: What part of this do you actually enjoy?\n\n`;

  response += `**2. External Motivation** (Goals and rewards)\n`;
  response += `- Set clear milestones and celebrate them\n`;
  response += `- Create accountability through sharing goals\n`;
  response += `- Design rewards that feel meaningful\n\n`;

  response += `**3. Fear-Based Motivation** (Use carefully)\n`;
  response += `- What's at stake if you don't do this?\n`;
  response += `- This works short-term but burns out long-term\n\n`;

  if (currentState === 'stuck') {
    response += `---\n\n**For feeling stuck:**\n`;
    response += `- Start impossibly small (2 minutes)\n`;
    response += `- Change your environment\n`;
    response += `- Ask: "What would I do if I weren't afraid?"\n`;
  } else if (currentState === 'discouraged') {
    response += `---\n\n**For feeling discouraged:**\n`;
    response += `- Look at how far you've come, not how far you have to go\n`;
    response += `- Talk to yourself like you'd talk to a friend\n`;
    response += `- Remember: Setbacks are data, not failure\n`;
  } else if (currentState === 'overwhelmed') {
    response += `---\n\n**For feeling overwhelmed:**\n`;
    response += `- What's the ONE thing that matters most right now?\n`;
    response += `- Break it into smaller pieces\n`;
    response += `- Give yourself permission to do less but better\n`;
  }

  response += `\n\nWhat's getting in the way of your motivation right now?`;
  return response;
}

export function formatDisciplineStrategy(challenge?: string): string {
  let response = `**Building Discipline**\n\n`;

  response += `Here's the truth: Discipline isn't about willpower. It's about systems.\n\n`;

  response += `**The Discipline Framework:**\n\n`;

  response += `**1. Reduce Friction**\n`;
  response += `- Make the good thing easier to do\n`;
  response += `- Prepare in advance (lay out clothes, prep meals)\n`;
  response += `- Remove obstacles before you need to act\n\n`;

  response += `**2. Increase Friction for Bad Habits**\n`;
  response += `- Make distractions harder to access\n`;
  response += `- Add steps between you and temptation\n`;
  response += `- Use app blockers, move your phone\n\n`;

  response += `**3. Commitment Devices**\n`;
  response += `- Tell others your goals (social accountability)\n`;
  response += `- Pre-schedule your activities\n`;
  response += `- Put money on the line if helpful\n\n`;

  response += `**4. Identity-Based Approach**\n`;
  response += `- "I am someone who [behavior]"\n`;
  response += `- Every action is a vote for who you want to be\n`;
  response += `- Focus on being, not just doing\n\n`;

  response += `**5. Energy Management**\n`;
  response += `- Do hard things when your energy is highest\n`;
  response += `- Protect sleep, nutrition, exercise\n`;
  response += `- Discipline depletes with fatigue\n\n`;

  if (challenge) {
    response += `---\n\nYou mentioned: "${challenge}"\n`;
    response += `Let's design a specific system for this. What's the behavior you want to be more consistent with?`;
  } else {
    response += `What area would you like to build more discipline around?`;
  }

  return response;
}

export function formatProcrastinationSupport(task?: string, reason?: string): string {
  let response = `**Understanding Your Procrastination**\n\n`;

  if (task) {
    response += `The task: ${task}\n\n`;
  }

  response += `Procrastination isn't laziness - it's usually emotional avoidance.\n\n`;

  response += `**Common Underlying Causes:**\n\n`;
  response += `- **Fear of failure** - "What if I try and it's not good enough?"\n`;
  response += `- **Perfectionism** - "I can't start until conditions are perfect"\n`;
  response += `- **Overwhelm** - "I don't know where to start"\n`;
  response += `- **Lack of meaning** - "Why does this even matter?"\n`;
  response += `- **Rebellion** - "I shouldn't have to do this"\n\n`;

  response += `**Breaking Through:**\n\n`;

  response += `**1. The 2-Minute Start**\n`;
  response += `Just do 2 minutes. Often starting is the hardest part.\n\n`;

  response += `**2. Shrink the Task**\n`;
  response += `What's the smallest possible action? Do that.\n\n`;

  response += `**3. Embrace Imperfect**\n`;
  response += `A mediocre start beats a perfect plan you never execute.\n\n`;

  response += `**4. Schedule It**\n`;
  response += `Put it on your calendar. Treat it like a meeting.\n\n`;

  response += `**5. Understand the Cost**\n`;
  response += `What's this procrastination actually costing you emotionally?\n\n`;

  if (reason) {
    response += `---\n\nYou mentioned: "${reason}"\n`;
    response += `That's helpful self-awareness. `;
  }

  response += `What do you think is really behind this avoidance?`;

  return response;
}
