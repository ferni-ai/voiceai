/**
 * Life Transitions Recognition & Processing Builders
 *
 * Classifiers and pure response formatters for transition recognition, Bridges
 * stage identification, processing loss, holding dual emotions, and ambiguous
 * loss support.
 *
 * @module tools/domains/life-transitions/transition-recognition-builders
 */

import { DUAL_EMOTIONS_WISDOM, TRANSITION_STAGES, TRANSITION_TYPES } from './transition-wisdom.js';

export function identifyTransitionType(description: string): keyof typeof TRANSITION_TYPES {
  const lower = description.toLowerCase();

  if (
    lower.includes('death') ||
    lower.includes('died') ||
    lower.includes('divorce') ||
    lower.includes('lost') ||
    lower.includes('laid off') ||
    lower.includes('diagnosis')
  ) {
    return 'loss_transition';
  }

  if (
    lower.includes("didn't want") ||
    lower.includes('forced') ||
    lower.includes('unexpected') ||
    lower.includes('betrayal') ||
    lower.includes('aging parent')
  ) {
    return 'unwanted_transition';
  }

  if (
    lower.includes('new baby') ||
    lower.includes('married') ||
    lower.includes('getting married') ||
    lower.includes('new job') ||
    lower.includes('moving to') ||
    lower.includes('starting')
  ) {
    return 'beginning_transition';
  }

  if (
    lower.includes('empty nest') ||
    lower.includes('turning 40') ||
    lower.includes('turning 50') ||
    lower.includes('birthday') ||
    lower.includes('midlife') ||
    lower.includes('growing up')
  ) {
    return 'growth_transition';
  }

  return 'identity_shift';
}

function identifyTransitionStage(experiencing: string): keyof typeof TRANSITION_STAGES {
  const lower = experiencing.toLowerCase();

  if (
    lower.includes('denial') ||
    lower.includes("can't believe") ||
    lower.includes('anger') ||
    lower.includes('grieving') ||
    lower.includes('loss') ||
    lower.includes('letting go')
  ) {
    return 'ending';
  }

  if (
    lower.includes('energy') ||
    lower.includes('excited') ||
    lower.includes('hope') ||
    lower.includes('new sense') ||
    lower.includes('clarity') ||
    lower.includes('ready')
  ) {
    return 'new_beginning';
  }

  return 'neutral_zone';
}

export function formatAcknowledgeTransition(params: {
  transitionDescription: string;
  transitionType: keyof typeof TRANSITION_TYPES;
  howLong?: string;
  howTheyreFeeling?: string;
}): string {
  const { transitionDescription, transitionType, howLong, howTheyreFeeling } = params;
  const typeInfo = TRANSITION_TYPES[transitionType];

  let response = `**I hear you. ${transitionDescription}**\n\n`;
  response += `This is significant. ${typeInfo.name} changes touch everything - who you are, how you move through the world, what feels familiar.\n\n`;

  if (howLong) {
    response += `You've been in this for ${howLong}. That's real time spent navigating something hard.\n\n`;
  }

  if (howTheyreFeeling) {
    response += `And you're feeling ${howTheyreFeeling}. That makes complete sense. `;
    const feelings = typeInfo.common_feelings;
    response += `Many people in ${typeInfo.name.toLowerCase()}s feel: ${feelings.join(', ')}. `;
    response += `Whatever you're feeling - it's valid.\n\n`;
  }

  response += `**The core question of this kind of transition is:**\n`;
  response += `*"${typeInfo.core_question}"*\n\n`;
  response += `There's no rush to answer that. But I want you to know - I see the weight of what you're carrying.\n\n`;
  response += `Would you like to explore what stage of this transition you're in, or just talk about how you're doing?`;
  return response;
}

export function formatTransitionStage(whatTheyreExperiencing: string): string {
  const stage = identifyTransitionStage(whatTheyreExperiencing);
  const stageInfo = TRANSITION_STAGES[stage];

  let response = `**It sounds like you might be in "${stageInfo.name}"**\n\n`;
  response += `${stageInfo.description}\n\n`;

  response += `**Signs of this stage:**\n`;
  stageInfo.signs.forEach((sign) => {
    response += `• ${sign}\n`;
  });

  response += `\n**What you might need right now:**\n`;
  stageInfo.needs.forEach((need) => {
    response += `• ${need}\n`;
  });

  response += `\n**Something to know:**\n`;
  response += `*"${stageInfo.guidance}"*\n\n`;

  if (stage === 'ending') {
    response += `The Neutral Zone will come, and then eventually, a New Beginning. But don't rush the ending - it has its own work to do.`;
  } else if (stage === 'neutral_zone') {
    response += `This in-between space can feel endless, but it's where the real transformation happens. Trust the process.`;
  } else {
    response += `New beginnings are tender. Protect this new growth while it establishes roots.`;
  }

  return response;
}

export function formatGrieveWhatWas(whatYoureLosing: string, isHappyTransition?: boolean): string {
  let response = '';

  if (isHappyTransition) {
    response += `**You're allowed to grieve this, even when the transition is "happy"**\n\n`;
    response += `We don't talk enough about the grief inside good things. A wedding means grieving single life. A baby means grieving freedom. A promotion means grieving a simpler role.\n\n`;
    response += `Acknowledging what you're losing doesn't mean you're not grateful. It means you're human.\n\n`;
  } else {
    response += `**What you're losing matters**\n\n`;
    response += `${whatYoureLosing}. I want to just sit with that for a moment.\n\n`;
  }

  response += `**Let me ask you:**\n`;
  response += `What did ${whatYoureLosing} give you?\n`;
  response += `What will you miss most?\n`;
  response += `What do you wish you could say to it, or about it, before you let it go?\n\n`;

  const relevantWisdom = TRANSITION_TYPES.loss_transition.wisdom[Math.floor(Math.random() * 4)];
  response += `*"${relevantWisdom}"*\n\n`;
  response += `Take your time with this. There's no rush to be "okay."`;
  return response;
}

export function formatHoldDualEmotions(
  emotion1: string,
  emotion2: string,
  situation?: string
): string {
  const matchingPair = DUAL_EMOTIONS_WISDOM.find(
    (w) =>
      w.pair.toLowerCase().includes(emotion1.toLowerCase()) ||
      w.pair.toLowerCase().includes(emotion2.toLowerCase())
  );

  let response = `**You can feel ${emotion1} AND ${emotion2}. Both are true.**\n\n`;

  if (matchingPair) {
    response += `This combination is so common: ${matchingPair.example}\n\n`;
    response += `*"${matchingPair.wisdom}"*\n\n`;
  }

  response += `Our culture tells us emotions should be simple. Pick one. Decide how you feel.\n\n`;
  response += `But life is more complex than that. The heart is big enough to hold contradictions.\n\n`;

  if (situation) {
    response += `In ${situation}, of COURSE you feel both ${emotion1} and ${emotion2}. `;
    response += `That's not confusion - that's depth.\n\n`;
  }

  response += `**What would it be like to:**\n`;
  response += `• Give yourself permission to feel ${emotion1} fully, without guilt\n`;
  response += `• AND give yourself permission to feel ${emotion2} fully, without shame\n`;
  response += `• Let them both be true at the same time?\n\n`;
  response += `You don't have to resolve the contradiction. You just have to hold it with compassion.`;
  return response;
}

export function formatNavigateAmbiguousLoss(typeOfLoss: string, whatMakesItHard?: string): string {
  let response = `**Ambiguous loss is one of the hardest kinds of grief**\n\n`;
  response += `${typeOfLoss}. There's no funeral. No clear ending. No closure that society recognizes.\n\n`;

  if (whatMakesItHard) {
    response += `What makes it particularly hard: ${whatMakesItHard}. I hear you.\n\n`;
  }

  response += `**With ambiguous loss:**\n`;
  response += `• The person might be physically present but psychologically absent\n`;
  response += `• Or physically absent but still psychologically present\n`;
  response += `• The loss keeps happening, over and over\n`;
  response += `• People don't know how to support you because "no one died"\n`;
  response += `• You might feel guilty for grieving someone still alive\n\n`;

  response += `**What might help:**\n`;
  response += `• Acknowledge that this IS grief, even without death\n`;
  response += `• Create your own rituals for honoring what you've lost\n`;
  response += `• Find others who understand this specific kind of pain\n`;
  response += `• Let yourself grieve in waves - it's not linear\n`;
  response += `• Hold hope AND accept reality - both can be true\n\n`;

  response += `You're grieving something real, even if others can't see it. Your loss is valid.`;
  return response;
}
