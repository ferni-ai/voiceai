/**
 * Companion and wisdom handlers for second-chances domain:
 * checkInOnJourney, holdHopeWhenCant, remindOfProgress, shareSecondChanceWisdom.
 *
 * @module tools/domains/second-chances/companion-wisdom-handlers
 */

import { SECOND_CHANCE_WISDOM, pickComebackStory } from './wisdom-data.js';

export function formatJourneyCheckIn(params: {
  timeSinceStart?: string;
  currentPhase?: string;
  biggestChallenge?: string;
  smallestWin?: string;
}): string {
  const { timeSinceStart, currentPhase, biggestChallenge, smallestWin } = params;
  let response = `**Journey Check-In**\n\n`;

  if (timeSinceStart) {
    response += `You've been on this path for: ${timeSinceStart}\n\n`;
  }

  response += `---\n\n`;

  if (currentPhase === 'struggling') {
    response += `**You said you're struggling.** That's honest, and it takes courage to say.\n\n`;
    response += `Struggling doesn't mean failing. It means you're in the hard part.\n\n`;
    response += `Some questions:\n`;
    response += `- What's the hardest part right now?\n`;
    response += `- What support might help?\n`;
    response += `- What would "just getting through this week" look like?\n\n`;
  } else if (currentPhase === 'stabilizing') {
    response += `**Stabilizing phase** - You're building your foundation.\n\n`;
    response += `This phase is about stopping the bleeding and creating stability to build from.\n`;
    response += `- What still needs to be stabilized?\n`;
    response += `- What routines are helping?\n`;
    response += `- Are you getting enough support?\n\n`;
  } else if (currentPhase === 'exploring') {
    response += `**Exploring phase** - You're figuring out possibilities.\n\n`;
    response += `This is a curious, experimental phase. Not everything has to be decided yet.\n`;
    response += `- What options are you exploring?\n`;
    response += `- What have you learned so far?\n`;
    response += `- What excites you? What scares you?\n\n`;
  } else if (currentPhase === 'building') {
    response += `**Building phase** - You're actively creating something new.\n\n`;
    response += `This is the work phase. Consistent effort, building momentum.\n`;
    response += `- What are you building toward?\n`;
    response += `- What's working?\n`;
    response += `- Where do you need to adjust?\n\n`;
  } else if (currentPhase === 'sustaining') {
    response += `**Sustaining phase** - You're protecting what you've built.\n\n`;
    response += `The work now is maintenance and prevention.\n`;
    response += `- What could throw you off track?\n`;
    response += `- What practices keep you grounded?\n`;
    response += `- How far have you come from where you started?\n\n`;
  }

  if (biggestChallenge) {
    response += `---\n\n`;
    response += `**Your biggest challenge right now:** ${biggestChallenge}\n\n`;
    response += `What would help with this? More support? Different strategy? Just acknowledgment that it's hard?\n\n`;
  }

  if (smallestWin) {
    response += `---\n\n`;
    response += `**A win you mentioned:** ${smallestWin}\n\n`;
    response += `Don't skip past this. This matters. This is evidence you're moving.\n\n`;
  }

  response += `---\n\n`;
  response += `**What do you need most right now?**\n`;
  response += `- Someone to listen?\n`;
  response += `- Help solving something?\n`;
  response += `- Encouragement?\n`;
  response += `- Honest reflection?\n`;
  response += `- Just to check in?`;

  return response;
}

export function formatHoldHope(whatFeelsHopeless: string, howLongFeeling?: string): string {
  let response = `**I'm Holding Hope For You**\n\n`;

  response += `What feels hopeless: ${whatFeelsHopeless}\n`;
  if (howLongFeeling) {
    response += `You've felt this way: ${howLongFeeling}\n`;
  }
  response += `\n---\n\n`;

  response += `I want you to hear something important.\n\n`;

  response += `**You don't have to feel hopeful right now.**\n\n`;

  response += `Hope is heavy. When you're exhausted, depleted, or in pain, `;
  response += `you don't have the energy to carry it. That's okay.\n\n`;

  response += `**Let me hold it for you.**\n\n`;

  response += `I will hold the hope that:\n`;
  response += `- This isn't the end of your story\n`;
  response += `- Things can change (even when you can't see how)\n`;
  response += `- You've survived hard things before\n`;
  response += `- There are possibilities you can't see right now\n`;
  response += `- People have come back from places like this\n\n`;

  response += `You don't have to believe any of that right now. `;
  response += `I'll believe it for both of us until you can.\n\n`;

  response += `---\n\n`;

  const story = pickComebackStory('personal');
  response += `**Someone who came back:**\n`;
  response += `> ${story.name}: ${story.story}\n\n`;

  response += `---\n\n`;

  response += `**Right now, you just need to:**\n`;
  response += `- Get through today\n`;
  response += `- Not make it worse\n`;
  response += `- Let someone (me, or someone else) hold hope for a while\n\n`;

  response += `What's the smallest thing that would help you get through today?`;

  return response;
}

export function formatRemindOfProgress(params: {
  whereTheyStarted: string;
  whereTheyAreNow: string;
  feelingStuck?: boolean;
}): string {
  const { whereTheyStarted, whereTheyAreNow, feelingStuck } = params;
  let response = `**Look How Far You've Come**\n\n`;

  if (feelingStuck) {
    response += `You feel stuck right now. I get it. Progress can be invisible when you're in it.\n\n`;
    response += `Let's zoom out.\n\n`;
  }

  response += `**Where you started:**\n`;
  response += `> ${whereTheyStarted}\n\n`;

  response += `**Where you are now:**\n`;
  response += `> ${whereTheyAreNow}\n\n`;

  response += `---\n\n`;

  response += `**That's not nothing.**\n\n`;

  response += `The distance between those two points represents:\n`;
  response += `- Decisions you made\n`;
  response += `- Courage you found\n`;
  response += `- Days you showed up\n`;
  response += `- Pain you moved through\n`;
  response += `- Growth you probably can't even see yet\n\n`;

  response += `---\n\n`;

  response += `**Progress isn't always visible from inside it.**\n\n`;
  response += `Imagine someone starting where you started, hearing about where you are now. `;
  response += `Would they be impressed? Would they see progress?\n\n`;
  response += `Probably yes.\n\n`;

  response += `You're harder on yourself than anyone else would be.\n\n`;

  response += `---\n\n`;

  response += `**What would past-you say?**\n\n`;
  response += `The version of you from ${whereTheyStarted}—what would they think about where you are now? `;
  response += `What would they be proud of? What would surprise them?\n\n`;

  response += `Sometimes we need to see ourselves through kinder eyes.`;

  return response;
}

export function formatSecondChanceWisdom(context: string, wantStory?: boolean): string {
  let response = `**Wisdom for the Journey**\n\n`;

  const matchingWisdom = SECOND_CHANCE_WISDOM.filter((w) => w.context === context);
  const wisdomToShare =
    matchingWisdom.length > 0 ? matchingWisdom : SECOND_CHANCE_WISDOM.slice(0, 3);

  wisdomToShare.forEach((w) => {
    response += `> "${w.quote}"\n`;
    response += `> — ${w.attribution}\n\n`;
  });

  if (wantStory) {
    response += `---\n\n`;
    response += `**A Comeback Story:**\n\n`;

    const category =
      context === 'financial'
        ? 'financial'
        : ['career', 'failure'].includes(context)
          ? 'career'
          : 'personal';
    const story = pickComebackStory(category);

    response += `**${story.name}**\n`;
    response += `${story.story}\n\n`;
    response += `_The lesson: ${story.lesson}_\n\n`;
  }

  response += `---\n\n`;
  response += `What resonates with you? Or what do you need to hear right now?`;

  return response;
}
