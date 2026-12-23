/**
 * Life Transitions Integration & Meaning Builders
 *
 * Pure response formatters for self-evolution exploration, meaning-making,
 * transition rituals, preserving what matters, embracing uncertainty, and
 * adapting to a new normal.
 *
 * @module tools/domains/life-transitions/transition-integration-builders
 */

import {
  IDENTITY_QUESTIONS,
  TRANSITION_RITUALS,
  TRANSITION_STAGES,
  TRANSITION_TYPES,
} from './transition-wisdom.js';

export function formatExploreIdentityShift(
  focus: 'past' | 'present' | 'future',
  specificQuestion?: string
): string {
  const questions =
    IDENTITY_QUESTIONS[
      focus === 'past'
        ? 'honoring_past'
        : focus === 'present'
          ? 'exploring_present'
          : 'discovering_future'
    ];

  let response = '';

  if (focus === 'past') {
    response += `**Honoring Who You Were**\n\n`;
    response += `Your past self got you here. Before letting go, let's appreciate them.\n\n`;
  } else if (focus === 'present') {
    response += `**Exploring Who You Are Now**\n\n`;
    response += `The in-between can feel disorienting. Let's ground in what's true right now.\n\n`;
  } else {
    response += `**Discovering Who You're Becoming**\n\n`;
    response += `Your future self is emerging. Let's catch glimpses of them.\n\n`;
  }

  if (specificQuestion) {
    response += `You asked: "${specificQuestion}"\n\n`;
    response += `That's such an important question. Let me offer some related ones to sit with:\n\n`;
  } else {
    response += `**Questions to sit with:**\n\n`;
  }

  const selectedQuestions = [...questions].sort(() => 0.5 - Math.random()).slice(0, 3);
  selectedQuestions.forEach((q, i) => {
    response += `${i + 1}. ${q}\n\n`;
  });

  response += `---\n\n`;
  response += `There's no right answer. Just notice what comes up. What's stirring in you?`;
  return response;
}

export function formatWhoAmIBecoming(params: {
  glimpsesTheyveNoticed?: string;
  whatTheyHope?: string;
  whatTheyFear?: string;
}): string {
  const { glimpsesTheyveNoticed, whatTheyHope, whatTheyFear } = params;
  let response = `**The You That's Emerging**\n\n`;

  if (glimpsesTheyveNoticed) {
    response += `You've noticed: ${glimpsesTheyveNoticed}\n\n`;
    response += `Those glimpses matter. They're breadcrumbs showing you who you're becoming.\n\n`;
  }

  if (whatTheyHope && whatTheyFear) {
    response += `You hope: ${whatTheyHope}\n`;
    response += `You fear: ${whatTheyFear}\n\n`;
    response += `Both the hope and the fear point to what matters to you. They're both information.\n\n`;
  } else if (whatTheyHope) {
    response += `Your hope - ${whatTheyHope} - is a compass. Follow it.\n\n`;
  } else if (whatTheyFear) {
    response += `Your fear - ${whatTheyFear} - is also telling you something important about what you care about.\n\n`;
  }

  response += `**Something I believe about becoming:**\n\n`;
  const wisdom = TRANSITION_TYPES.identity_shift.wisdom;
  response += `*"${wisdom[Math.floor(Math.random() * wisdom.length)]}"*\n\n`;

  response += `**Questions for your emerging self:**\n`;
  response += `• What does this new version of you need to thrive?\n`;
  response += `• What would they do differently than the old you?\n`;
  response += `• What message do they have for you right now?\n\n`;

  response += `The person you're becoming already exists inside you. You're not creating them - you're revealing them.`;
  return response;
}

export function formatHonorWhoYouWere(pastIdentity: string, whatItGaveThem?: string): string {
  let response = `**Honoring ${pastIdentity}**\n\n`;
  response += `Before we let something go, it deserves to be honored.\n\n`;

  if (whatItGaveThem) {
    response += `That version of you - they gave you: ${whatItGaveThem}\n\n`;
    response += `That's not nothing. That person got you here. They did their best with what they knew.\n\n`;
  }

  response += `**If you could write a letter to that version of yourself, what would you say?**\n\n`;
  response += `Some things you might include:\n`;
  response += `• "Thank you for..." (what they did for you)\n`;
  response += `• "I forgive you for..." (where they fell short)\n`;
  response += `• "I'm keeping..." (what you'll carry forward)\n`;
  response += `• "I'm releasing..." (what no longer serves)\n`;
  response += `• "You did well because..." (acknowledging their effort)\n\n`;

  response += `---\n\n`;
  response += `*"Your old identity served you. Thank it and let it evolve."*\n\n`;
  response += `What would you want to say to that version of yourself?`;
  return response;
}

export function formatFindMeaningInTransition(
  theTransition: string,
  whatFeelsMeaningless?: string
): string {
  let response = `**Finding Meaning in ${theTransition}**\n\n`;

  if (whatFeelsMeaningless) {
    response += `You're right to name what feels meaningless: ${whatFeelsMeaningless}\n\n`;
    response += `Sometimes naming the void is the first step to finding light in it.\n\n`;
  }

  response += `Meaning doesn't always arrive fully formed. Sometimes it emerges slowly, in pieces.\n\n`;
  response += `**Questions that might help meaning surface:**\n\n`;
  response += `1. **What is this transition teaching you?**\n`;
  response += `   About yourself, about life, about what matters?\n\n`;
  response += `2. **How might this experience help you help others someday?**\n`;
  response += `   Your struggle could become your gift.\n\n`;
  response += `3. **What values is this transition clarifying?**\n`;
  response += `   Sometimes we don't know what we believe until we're tested.\n\n`;
  response += `4. **If you trusted that this is happening FOR you (not just TO you), what might the purpose be?**\n`;
  response += `   This isn't about toxic positivity - it's about agency.\n\n`;

  response += `---\n\n`;
  response += `*You don't have to find meaning right now. Sometimes meaning finds us when we're ready.*`;
  return response;
}

export function formatCreateTransitionRitual(
  ritualType: 'ending' | 'beginning' | 'neutral_zone',
  theTransition: string,
  elements?: string
): string {
  const rituals =
    TRANSITION_RITUALS[
      ritualType === 'ending'
        ? 'endings'
        : ritualType === 'beginning'
          ? 'beginnings'
          : 'neutral_zone'
    ];

  const label =
    ritualType === 'ending' ? 'Closing' : ritualType === 'beginning' ? 'Beginning' : 'Holding';
  let response = `**Creating a ${label} Ritual for ${theTransition}**\n\n`;
  response += `Rituals help us mark what matters. They take internal experiences and give them external form.\n\n`;

  response += `**Ritual Ideas:**\n\n`;
  rituals.forEach((r) => {
    response += `**${r.name}**\n`;
    response += `${r.description}\n\n`;
  });

  if (elements) {
    response += `---\n\n`;
    response += `You mentioned wanting to include: ${elements}\n\n`;
    response += `That could be woven into any of these. What feels right?\n\n`;
  }

  response += `**Things that make rituals powerful:**\n`;
  response += `• Involve the body (movement, touch, physical objects)\n`;
  response += `• Include witnesses when possible\n`;
  response += `• Have a clear beginning, middle, and end\n`;
  response += `• Connect to your specific story and meaning\n`;
  response += `• Can be repeated or referenced later\n\n`;
  response += `Which of these resonates? Or would you like to design something custom?`;
  return response;
}

export function formatPreserveWhatMatters(whatMatters?: string): string {
  let response = `**What Matters Enough to Carry Forward**\n\n`;
  response += `Transition doesn't mean losing everything. Some things deserve to come with you.\n\n`;

  if (whatMatters) {
    response += `You've named: ${whatMatters}\n\n`;
    response += `That clarity is valuable. Let's deepen it.\n\n`;
  }

  response += `**Areas to consider:**\n\n`;
  response += `**Values** - What principles guide you? Which ones become MORE important in this transition?\n\n`;
  response += `**Relationships** - Who do you want to intentionally maintain through this change? Who needs to know they still matter to you?\n\n`;
  response += `**Practices** - What daily/weekly practices anchor you? Which ones serve who you're becoming?\n\n`;
  response += `**Memories** - What moments from the past chapter do you want to actively remember? How will you honor them?\n\n`;
  response += `**Parts of Yourself** - What qualities about yourself do you want to protect through this change?\n\n`;

  response += `---\n\n`;
  response += `Not everything from the past needs to come forward. But the things that matter deserve intention.`;
  return response;
}

export function formatEmbraceUncertainty(
  whatFeelsUncertain: string,
  howTheyreCoping?: string
): string {
  let response = `**The Uncertainty of ${whatFeelsUncertain}**\n\n`;
  response += `Uncertainty is hard. Our brains crave closure, prediction, control.\n\n`;

  if (howTheyreCoping) {
    response += `You mentioned you're coping by: ${howTheyreCoping}\n`;
    response += `That's a survival strategy. It makes sense.\n\n`;
  }

  response += `**Things that help with uncertainty:**\n\n`;
  response += `**1. Distinguish what you CAN control from what you can't**\n`;
  response += `Focus energy on the can-control list. Release the rest.\n\n`;
  response += `**2. Shrink your time horizon**\n`;
  response += `Instead of "What will my life be?", try "What do I need today?"\n\n`;
  response += `**3. Name your worst-case scenario**\n`;
  response += `Often the fear of the unknown is worse than the known-fear. Name it.\n\n`;
  response += `**4. Find one fixed point**\n`;
  response += `What's true no matter what happens? One thing you know for sure?\n\n`;
  response += `**5. Practice "And I'll handle it"**\n`;
  response += `"I don't know what will happen... AND I'll handle it."\n\n`;

  response += `---\n\n`;
  response += `*"${TRANSITION_STAGES.neutral_zone.guidance}"*\n\n`;
  response += `What do you KNOW is true, even in all this uncertainty?`;
  return response;
}

export function formatAdaptToNewNormal(params: {
  whatChanged: string;
  whatStruggling?: string;
  howLongSince?: string;
}): string {
  const { whatChanged, whatStruggling, howLongSince } = params;
  let response = `**Adapting to Life After ${whatChanged}**\n\n`;

  if (howLongSince) {
    response += `It's been ${howLongSince}. Every adaptation has its own timeline.\n\n`;
  }

  if (whatStruggling) {
    response += `You're finding ${whatStruggling} particularly hard. That's important to know.\n\n`;
  }

  response += `**Adaptation often requires:**\n\n`;
  response += `**New Routines**\n`;
  response += `What daily/weekly rhythms need to change? What new anchors can you create?\n\n`;
  response += `**New Language**\n`;
  response += `How do you introduce yourself now? What story do you tell about your life?\n\n`;
  response += `**New Environments**\n`;
  response += `Do you need different spaces, people, or contexts that fit who you're becoming?\n\n`;
  response += `**New Expectations**\n`;
  response += `What can you reasonably expect from yourself right now? What's too much too soon?\n\n`;
  response += `**Permission Slips**\n`;
  response += `What do you need permission to do (or not do) while you're adapting?\n\n`;

  response += `---\n\n`;
  response += `Adaptation isn't linear. You might feel like you've "got it" one day and lost it the next. That's normal.\n\n`;
  response += `What's one small thing you could change this week that would help you adapt?`;
  return response;
}
