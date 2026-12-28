/**
 * Assessment handlers for second-chances domain:
 * assessReadinessForChange, identifyWhatToKeep, acknowledgeWhatWas.
 *
 * @module tools/domains/second-chances/assessment-handlers
 */

import { SECOND_CHANCE_STAGES, SECOND_CHANCE_TYPES, SECOND_CHANCE_WISDOM } from './wisdom-data.js';

export function formatReadinessAssessment(params: {
  changeType: string;
  whatHappened?: string;
  howLongAgo?: string;
  currentFeeling?: string;
}): string {
  const { changeType, whatHappened, howLongAgo, currentFeeling } = params;
  const typeInfo =
    SECOND_CHANCE_TYPES[changeType as keyof typeof SECOND_CHANCE_TYPES] ||
    SECOND_CHANCE_TYPES.career;

  let response = `**Where You Are Right Now**\n\n`;

  if (whatHappened) {
    response += `What brought you here: ${whatHappened}\n`;
  }
  if (howLongAgo) {
    response += `Timeline: ${howLongAgo}\n`;
  }
  if (currentFeeling) {
    response += `Current feeling: ${currentFeeling}\n`;
  }
  response += `\n---\n\n`;

  response += `First, let me say: **wherever you are right now is okay.**\n\n`;

  if (currentFeeling === 'numb' || currentFeeling === 'stuck') {
    response += `Feeling ${currentFeeling} after something hard isn't weakness—it's a normal response to overwhelm. `;
    response += `You don't have to force yourself to feel ready.\n\n`;
  } else if (currentFeeling === 'scared') {
    response += `Fear makes sense. You're contemplating something significant. `;
    response += `Courage isn't the absence of fear—it's moving forward with the fear.\n\n`;
  } else if (currentFeeling === 'angry') {
    response += `Anger often means something matters to you. It can be fuel for change `;
    response += `once it's processed. Let's not rush past it.\n\n`;
  }

  response += `**The Journey of Starting Over**\n\n`;
  response += `Most people move through stages (not linearly—more like spiraling through):\n\n`;

  Object.values(SECOND_CHANCE_STAGES).forEach((stage, index) => {
    response += `${index + 1}. **${stage.name}**\n`;
    response += `   ${stage.description}\n\n`;
  });

  response += `---\n\n`;
  response += `**Reflection questions:**\n\n`;
  response += `- Have you had space to grieve what was lost? (Not "gotten over it"—grieved it.)\n`;
  response += `- What small thing feels possible right now? (Not the whole change—one step.)\n`;
  response += `- What support do you have? What support do you need?\n\n`;

  response += `---\n\n`;
  response += `_Ferni's reminder for ${typeInfo.name.toLowerCase()}:_\n`;
  response += `> "${typeInfo.ferniReminder}"\n\n`;

  response += `Where does this land for you? I'm not trying to push you anywhere—just understand where you are.`;

  return response;
}

export function formatWhatToKeep(feelingAboutPast?: string): string {
  let response = `**What to Carry Forward**\n\n`;

  response += `Starting over doesn't mean erasing everything. Even in our hardest chapters, `;
  response += `there are things worth keeping.\n\n`;

  if (feelingAboutPast === 'all-bad') {
    response += `_I hear that right now it might feel like there's nothing worth keeping. `;
    response += `That's okay. Sometimes we need distance before we can see clearly. `;
    response += `This exercise might feel hard—take what's useful, leave what's not._\n\n`;
  }

  response += `**Categories to consider:**\n\n`;

  response += `**1. Skills & Capabilities**\n`;
  response += `What did you learn to do? What are you better at now than before?\n`;
  response += `- Technical skills\n`;
  response += `- People skills\n`;
  response += `- Problem-solving approaches\n`;
  response += `- Things you didn't know you could handle\n\n`;

  response += `**2. Self-Knowledge**\n`;
  response += `What do you know about yourself now that you didn't before?\n`;
  response += `- What you need\n`;
  response += `- What you won't tolerate\n`;
  response += `- What you're capable of\n`;
  response += `- What matters most\n\n`;

  response += `**3. Relationships**\n`;
  response += `Who showed up for you? Who do you want to bring into your next chapter?\n`;
  response += `- People who stayed\n`;
  response += `- New connections made\n`;
  response += `- Relationships worth repairing\n\n`;

  response += `**4. Values Clarified**\n`;
  response += `What do you know now about what really matters to you?\n`;
  response += `Hard times often clarify our values like nothing else.\n\n`;

  response += `**5. Wisdom Earned**\n`;
  response += `What would you tell someone going through what you went through?\n`;
  response += `That wisdom is yours now.\n\n`;

  response += `---\n\n`;
  response += `**One powerful question:**\n`;
  response += `> "What's one thing from this chapter—even this hard chapter—that you're grateful you now know or have?"\n\n`;

  response += `Take your time with this. There's no rush.`;

  return response;
}

export function formatAcknowledgeWhatWas(whatWasLost: string, rushingToMoveOn?: boolean): string {
  let response = `**Honoring What Was**\n\n`;

  if (rushingToMoveOn) {
    response += `I notice there might be pressure to move on quickly. `;
    response += `Maybe from others, maybe from yourself.\n\n`;
    response += `Here's what I want you to know: **You don't have to rush.**\n\n`;
    response += `Grief doesn't follow a timeline. And trying to skip it usually means `;
    response += `it shows up later, sideways.\n\n`;
  }

  response += `What you lost: **${whatWasLost}**\n\n`;
  response += `---\n\n`;

  response += `**This loss might include:**\n\n`;
  response += `- The **identity** you had ("I was a...")\n`;
  response += `- The **future** you imagined (the plans that won't happen now)\n`;
  response += `- The **relationships** connected to that chapter\n`;
  response += `- The **certainty** you had about how life would go\n`;
  response += `- The **investment** of time, energy, hope\n\n`;

  response += `All of that is real loss. It deserves to be grieved.\n\n`;

  response += `---\n\n`;

  response += `**Permission slip:**\n\n`;
  response += `You are allowed to:\n`;
  response += `- Feel sad about something that ended, even if ending was right\n`;
  response += `- Miss what was, even if you're glad it's over\n`;
  response += `- Take time before you're "ready" to move on\n`;
  response += `- Not have the next thing figured out yet\n`;
  response += `- Grieve and hope at the same time—they can coexist\n\n`;

  response += `---\n\n`;

  response += `**A small ritual, if it helps:**\n\n`;
  response += `Take a moment to say to yourself (out loud if you can):\n\n`;
  response += `> "I acknowledge what I lost. It mattered. It was real.\n`;
  response += `> I don't have to pretend it doesn't hurt.\n`;
  response += `> And I don't have to stay in this pain forever.\n`;
  response += `> I can grieve AND move forward, in my own time."\n\n`;

  const griefWisdom = SECOND_CHANCE_WISDOM.find((w) => w.context === 'grief');
  if (griefWisdom) {
    response += `---\n\n`;
    response += `> "${griefWisdom.quote}"\n`;
    response += `> — ${griefWisdom.attribution}\n\n`;
  }

  response += `What's the hardest part to let go of?`;

  return response;
}
