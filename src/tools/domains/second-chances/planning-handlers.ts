/**
 * Planning handlers for second-chances domain:
 * defineFirstStep, createComebackPlan, identifySupports.
 *
 * @module tools/domains/second-chances/planning-handlers
 */

import { pickComebackStory } from './wisdom-data.js';

export function formatFirstStep(params: {
  direction: string;
  overwhelmLevel?: string;
  energy?: string;
}): string {
  const { direction, overwhelmLevel, energy } = params;
  let response = `**Finding Your First Step**\n\n`;

  response += `Direction: ${direction}\n\n`;

  if (overwhelmLevel === 'very-overwhelmed') {
    response += `I hear that you're very overwhelmed. That makes sense.\n\n`;
    response += `Here's what I want you to know: **You don't have to figure out the whole path.** `;
    response += `You just need the very next step. One step.\n\n`;
  }

  response += `---\n\n`;

  response += `**The First Step Formula:**\n\n`;
  response += `Your first step should be:\n`;
  response += `- **Tiny** enough that it feels almost too easy\n`;
  response += `- **Concrete** enough that you know when it's done\n`;
  response += `- **Doable today** (or this week at most)\n`;
  response += `- **Within your control** (not dependent on others)\n\n`;

  if (energy === 'depleted' || energy === 'low') {
    response += `**Given your energy level, extra-small steps:**\n\n`;
    response += `- Write down one thought about what you want\n`;
    response += `- Tell one person you're thinking about a change\n`;
    response += `- Spend 5 minutes researching one thing\n`;
    response += `- Rest, and decide the step tomorrow\n\n`;
  } else {
    response += `**Possible first steps (pick the smallest that matters):**\n\n`;
    response += `- Make one phone call\n`;
    response += `- Send one email\n`;
    response += `- Have one conversation\n`;
    response += `- Research one option\n`;
    response += `- Update one thing (resume, profile, etc.)\n`;
    response += `- Schedule one appointment\n`;
    response += `- Write down your goal somewhere you'll see it\n\n`;
  }

  response += `---\n\n`;

  response += `**The magic question:**\n`;
  response += `> "What's the smallest thing I could do in the next 24 hours that would move me even 1% in the right direction?"\n\n`;

  response += `What comes to mind?`;

  return response;
}

export function formatComebackPlan(params: {
  comebackType: string;
  startingPoint: string;
  destination?: string;
  resources?: string[];
  constraints?: string[];
}): string {
  const { comebackType, startingPoint, destination, resources, constraints } = params;
  let response = `**Your Comeback Plan**\n\n`;

  response += `**Type:** ${comebackType} rebuilding\n`;
  response += `**Starting from:** ${startingPoint}\n`;
  if (destination) response += `**Heading toward:** ${destination}\n`;
  response += `\n`;

  if (resources && resources.length > 0) {
    response += `**Resources you have:**\n`;
    resources.forEach((r) => {
      response += `- ${r}\n`;
    });
    response += `\n`;
  }

  if (constraints && constraints.length > 0) {
    response += `**Constraints to work with:**\n`;
    constraints.forEach((c) => {
      response += `- ${c}\n`;
    });
    response += `\n`;
  }

  response += `---\n\n`;

  response += `**Phased Approach** (no rigid timelines—life doesn't work that way):\n\n`;

  response += `**Phase 1: Stabilize** 🏠\n`;
  response += `_First, stop the bleeding. Create a foundation._\n`;
  response += `- What needs to be handled immediately?\n`;
  response += `- What support do you need to put in place?\n`;
  response += `- What does "stable enough to build from" look like?\n\n`;

  response += `**Phase 2: Explore** 🔍\n`;
  response += `_Research, experiment, gather information._\n`;
  response += `- What options exist?\n`;
  response += `- What do you need to learn?\n`;
  response += `- What small experiments could you try?\n\n`;

  response += `**Phase 3: Build** 🔨\n`;
  response += `_Take consistent action toward your goal._\n`;
  response += `- What's the core work to do?\n`;
  response += `- What habits or routines support this?\n`;
  response += `- How will you track progress?\n\n`;

  response += `**Phase 4: Sustain** 🌱\n`;
  response += `_Protect what you've built. Prevent backsliding._\n`;
  response += `- What could derail you?\n`;
  response += `- What maintenance does this require?\n`;
  response += `- How will you know if you're slipping?\n\n`;

  response += `---\n\n`;

  response += `**Reality checks:**\n`;
  response += `- Setbacks will happen. Build them into your expectations.\n`;
  response += `- Progress isn't linear. Celebrate anyway.\n`;
  response += `- You don't have to do this alone. Who can help?\n\n`;

  const storyCategory =
    comebackType === 'financial' ? 'financial' : comebackType === 'career' ? 'career' : 'personal';
  const story = pickComebackStory(storyCategory);

  response += `---\n\n`;
  response += `**Remember:**\n`;
  response += `> ${story.name}: ${story.story}\n`;
  response += `> _Lesson: ${story.lesson}_\n\n`;

  response += `Which phase are you in right now? Let's focus there.`;

  return response;
}

export function formatIdentifySupports(params: {
  currentSupport?: string;
  supportGaps?: string;
  hardToAskForHelp?: boolean;
}): string {
  const { currentSupport, supportGaps, hardToAskForHelp } = params;
  let response = `**Your Support System**\n\n`;

  response += `Fresh starts are hard to do alone. Let's map out your support.\n\n`;

  if (hardToAskForHelp) {
    response += `_I notice asking for help might be hard for you. You're not alone in that. `;
    response += `Many people feel like they should handle things themselves, or worry about being a burden. `;
    response += `Here's the thing: people generally want to help. Letting them is a gift to both of you._\n\n`;
  }

  response += `---\n\n`;

  response += `**Types of Support to Consider:**\n\n`;

  response += `**Emotional Support** 💚\n`;
  response += `People who listen, validate, encourage.\n`;
  response += `- Who lets you vent without trying to fix?\n`;
  response += `- Who believes in you even when you don't?\n`;
  response += `- Who do you feel safe being vulnerable with?\n\n`;

  response += `**Practical Support** 🔧\n`;
  response += `Tangible help—rides, childcare, skills, labor.\n`;
  response += `- Who could help with practical tasks?\n`;
  response += `- Who has skills or resources you need?\n`;
  response += `- What services could fill gaps? (even paid ones)\n\n`;

  response += `**Informational Support** 📚\n`;
  response += `Advice, expertise, connections, knowledge.\n`;
  response += `- Who has done what you're trying to do?\n`;
  response += `- Who knows people who could help?\n`;
  response += `- What communities or groups exist for people in your situation?\n\n`;

  response += `**Accountability Support** ✅\n`;
  response += `People who check in, hold you to commitments.\n`;
  response += `- Who could check in on your progress?\n`;
  response += `- Who will lovingly hold you accountable?\n`;
  response += `- What structures help you follow through?\n\n`;

  if (currentSupport) {
    response += `---\n\n`;
    response += `**Your current support:** ${currentSupport}\n`;
  }

  if (supportGaps) {
    response += `**What feels missing:** ${supportGaps}\n\n`;
    response += `Let's think about how to fill those gaps. Sometimes it's asking people we already know. `;
    response += `Sometimes it's finding new communities. Sometimes it's professional support (therapist, coach, etc.).\n`;
  }

  response += `\n---\n\n`;
  response += `**One step:**\n`;
  response += `Who is ONE person you could reach out to this week? What would you ask them for?`;

  return response;
}
