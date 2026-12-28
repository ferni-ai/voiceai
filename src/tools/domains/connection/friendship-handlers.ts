/**
 * Friendship response formatters for the connection domain.
 */

import {
  ADULT_FRIENDSHIP_BARRIERS,
  CONNECTION_RITUALS,
  CONNECTION_WISDOM,
} from './connection-wisdom-data.js';

export function formatMakeAdultFriends(
  mainBarrier: 'time' | 'proximity' | 'vulnerability' | 'depth' | 'energy' | 'unsure',
  currentSituation?: string
): string {
  let response = `**Making Friends as an Adult**\n\n`;

  response += `First, let's normalize something: **adult friendship is genuinely harder.**\n\n`;
  response += `It's not you. The structure that created friendships in school - forced proximity, `;
  response += `shared experiences, repeated unplanned interaction - doesn't exist anymore.\n\n`;

  if (currentSituation) {
    response += `Your situation: ${currentSituation}\n\n`;
  }

  response += `---\n\n`;

  if (mainBarrier !== 'unsure') {
    const barrier = ADULT_FRIENDSHIP_BARRIERS[mainBarrier];
    response += `**Your barrier: ${barrier.barrier}**\n\n`;
    response += `_The reality:_ ${barrier.reality}\n\n`;
    response += `_Reframe:_ ${barrier.reframe}\n\n`;
    response += `**What helps:**\n`;
    barrier.strategies.forEach((s) => {
      response += `- ${s}\n`;
    });
    response += `\n`;
  } else {
    response += `**Common Barriers:**\n\n`;
    Object.values(ADULT_FRIENDSHIP_BARRIERS).forEach((barrier) => {
      response += `**${barrier.barrier}:** ${barrier.reality}\n`;
      response += `→ ${barrier.reframe}\n\n`;
    });
  }

  response += `---\n\n`;

  response += `**The Friend-Making Formula (research-backed):**\n\n`;
  response += `Friendship requires three things:\n\n`;
  response += `1. **Proximity** - Being in the same place repeatedly\n`;
  response += `2. **Repeated unplanned interaction** - Seeing them regularly by chance\n`;
  response += `3. **Time** - Shared experiences over months, not days\n\n`;

  response += `As adults, we have to *manufacture* what used to happen naturally.\n\n`;

  response += `---\n\n`;

  response += `**Practical first steps:**\n\n`;
  response += `1. Join something that meets weekly with the same people\n`;
  response += `2. Be the initiator - suggest coffee, don't wait to be asked\n`;
  response += `3. Follow up on what people share - remember and ask\n`;
  response += `4. Move past "how are you" - share something real\n`;
  response += `5. Expect awkwardness - it's normal, push through\n\n`;

  const wisdom = CONNECTION_WISDOM.find((w) => w.context === 'friendship');
  if (wisdom) {
    response += `> "${wisdom.quote}"\n`;
    response += `> — ${wisdom.attribution}\n\n`;
  }

  response += `What feels like the smallest step you could take this week?`;

  return response;
}

export function formatMaintainFriendships(friendshipStatus: string, barrier?: string): string {
  let response = `**Keeping Friendships Alive**\n\n`;

  response += `Friendship maintenance is real work. Life pulls us in a thousand directions, `;
  response += `and friendships that aren't actively tended will quietly fade.\n\n`;

  response += `Your situation: ${friendshipStatus}\n`;
  if (barrier) {
    response += `What's getting in the way: ${barrier}\n`;
  }
  response += `\n---\n\n`;

  response += `**The uncomfortable truth:**\n`;
  response += `Friendships don't maintain themselves. The "we should get together sometime" `;
  response += `that never happens? That's how friendships die.\n\n`;

  response += `**But here's the good news:**\n`;
  response += `Small, consistent gestures matter more than grand reunions.\n\n`;

  response += `---\n\n`;

  response += `**Connection Rituals:**\n\n`;

  response += `**Daily (2 minutes):**\n`;
  CONNECTION_RITUALS.daily.forEach((r) => {
    response += `- ${r.ritual} → ${r.impact}\n`;
  });

  response += `\n**Weekly (15-60 min):**\n`;
  CONNECTION_RITUALS.weekly.forEach((r) => {
    response += `- ${r.ritual} → ${r.impact}\n`;
  });

  response += `\n**Monthly (1-3 hrs):**\n`;
  CONNECTION_RITUALS.monthly.forEach((r) => {
    response += `- ${r.ritual} → ${r.impact}\n`;
  });

  response += `\n---\n\n`;

  response += `**Practical tips:**\n\n`;
  response += `- Put friend time in your calendar like any other commitment\n`;
  response += `- Lower the bar - 15 min call > waiting for "the right time"\n`;
  response += `- Be the initiator, even if it feels one-sided\n`;
  response += `- Remember: texting isn't enough. Voice and presence matter.\n`;
  response += `- It's okay to let some friendships fade. Focus on the ones that matter.\n\n`;

  response += `Who is one friend you want to reach out to this week?`;

  return response;
}

export function formatMoveFromAcquaintanceToFriend(
  currentState: string,
  whatTheyWant: string,
  whatHoldsBack?: string
): string {
  let response = `**From Acquaintance to Friend**\n\n`;

  response += `Current: ${currentState}\n`;
  response += `What you want: ${whatTheyWant}\n`;
  if (whatHoldsBack) {
    response += `What holds you back: ${whatHoldsBack}\n`;
  }
  response += `\n---\n\n`;

  response += `**The Acquaintance → Friend Gap**\n\n`;
  response += `Most relationships stay surface-level not because people don't want depth, `;
  response += `but because no one takes the risk of going first.\n\n`;

  response += `Depth requires vulnerability. Someone has to go first. It can be you.\n\n`;

  response += `---\n\n`;

  response += `**The Ladder of Friendship Depth:**\n\n`;
  response += `1. **Stranger** - No connection\n`;
  response += `2. **Acquaintance** - You know OF each other\n`;
  response += `3. **Casual friend** - You enjoy time together, stay surface\n`;
  response += `4. **Friend** - You share real things, support each other\n`;
  response += `5. **Close friend** - Deep trust, they know your shadows\n`;
  response += `6. **Intimate friend** - They know everything, unconditional\n\n`;

  response += `**Moving up the ladder requires:**\n`;
  response += `- Sharing something real before they do\n`;
  response += `- Asking deeper questions than "how are you"\n`;
  response += `- Following up on what they share\n`;
  response += `- Being consistent over time\n`;
  response += `- Showing up when it matters\n\n`;

  response += `---\n\n`;

  response += `**Questions that deepen:**\n\n`;
  response += `Instead of "How are you?", try:\n`;
  response += `- "What's been on your mind lately?"\n`;
  response += `- "What's something you're looking forward to?"\n`;
  response += `- "What's been hard recently?"\n`;
  response += `- "What would make this season of life better?"\n\n`;

  response += `**Vulnerability starters:**\n`;
  response += `- "I've been struggling with..."\n`;
  response += `- "Something I don't tell many people..."\n`;
  response += `- "I've been thinking about you because..."\n\n`;

  response += `What's one thing you could share with this person that would let them know you better?`;

  return response;
}

export function formatRecognizeToxicFriendship(
  situation: string,
  howTheyFeel: string,
  whatWorries?: string
): string {
  let response = `**Evaluating a Friendship**\n\n`;

  response += `The situation: ${situation}\n`;
  response += `How you feel after: ${howTheyFeel}\n`;
  if (whatWorries) {
    response += `What worries you: ${whatWorries}\n`;
  }
  response += `\n---\n\n`;

  response += `**An important distinction:**\n\n`;
  response += `All friendships have hard moments. That's normal.\n`;
  response += `But some patterns indicate a friendship that costs more than it gives.\n\n`;

  response += `---\n\n`;

  response += `**Warning signs:**\n\n`;
  response += `- You feel **drained** after every interaction, not filled\n`;
  response += `- The relationship is **one-way** - you give, they take\n`;
  response += `- You feel **smaller** around them, not more yourself\n`;
  response += `- They **compete** rather than celebrate your wins\n`;
  response += `- You have to **perform** - can't be real\n`;
  response += `- They **dismiss** or minimize your feelings\n`;
  response += `- You feel **anxious** about their reactions\n`;
  response += `- They **keep score** or hold grudges\n`;
  response += `- You **walk on eggshells** around them\n`;
  response += `- They make you feel **guilty** for having other friends or priorities\n\n`;

  response += `**Healthy friendship signs:**\n\n`;
  response += `- You feel **energized** (or peacefully tired) after time together\n`;
  response += `- Support goes **both ways** over time\n`;
  response += `- You can be **yourself** - including messy parts\n`;
  response += `- They **celebrate** your wins genuinely\n`;
  response += `- You can **disagree** without it being a crisis\n`;
  response += `- They **respect** your boundaries\n\n`;

  response += `---\n\n`;

  response += `**Reflection:**\n\n`;
  response += `How many warning signs resonate with this friendship?\n`;
  response += `Does this feel like a difficult season in a good friendship, or a pattern?\n\n`;

  response += `What does your gut tell you about this relationship?`;

  return response;
}
