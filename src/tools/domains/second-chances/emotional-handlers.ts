/**
 * Emotional processing handlers for second-chances domain:
 * processGriefForWhatWas, buildCourageForWhatNext, celebrateTinyWins.
 *
 * @module tools/domains/second-chances/emotional-handlers
 */

import { SECOND_CHANCE_WISDOM } from './wisdom-data.js';

export function formatProcessGrief(loss: string, griefExpression?: string): string {
  let response = `**A Space for Grief**\n\n`;

  response += `You're grieving: ${loss}\n\n`;
  response += `---\n\n`;

  if (griefExpression === 'numb') {
    response += `Numbness is a form of grief. Your system is protecting you from feeling too much at once. `;
    response += `It's not wrong or broken—it's a survival mechanism. The feelings will come when you're ready.\n\n`;
  } else if (griefExpression === 'angry') {
    response += `Anger is grief's bodyguard. It protects the softer, more vulnerable feelings underneath. `;
    response += `You're allowed to be angry. Something was taken from you, or didn't go the way it should have.\n\n`;
  } else if (griefExpression === 'waves') {
    response += `Grief in waves is normal. You can be fine one moment and crushed the next. `;
    response += `The waves don't mean you're not healing. They mean you loved or cared about something.\n\n`;
  } else if (griefExpression === 'avoiding') {
    response += `Avoiding grief makes sense—it hurts. But grief tends to wait for us. `;
    response += `You don't have to dive into the deep end, but letting yourself feel in small doses can help.\n\n`;
  }

  response += `**What grief needs:**\n\n`;
  response += `- **Acknowledgment** - "This loss is real and it matters"\n`;
  response += `- **Time** - Grief doesn't follow a schedule\n`;
  response += `- **Permission** - To feel whatever you feel\n`;
  response += `- **Witness** - Someone to see your pain\n`;
  response += `- **Rituals** - Ways to honor what was lost\n\n`;

  response += `---\n\n`;

  response += `**What grief doesn't need:**\n\n`;
  response += `- Timelines ("You should be over this by now")\n`;
  response += `- Silver linings ("At least...")\n`;
  response += `- Comparison ("Others have it worse")\n`;
  response += `- Rushing ("Focus on the positive")\n\n`;

  response += `---\n\n`;

  response += `**I'm here.**\n\n`;
  response += `I can sit with you in this. You don't have to perform healing. `;
  response += `You don't have to find meaning yet. You don't have to be okay.\n\n`;
  response += `What do you need right now?`;

  return response;
}

export function formatBuildCourage(params: {
  fearOf: string;
  whatCourageLooksLike?: string;
  pastCourage?: string;
}): string {
  const { fearOf, whatCourageLooksLike, pastCourage } = params;
  let response = `**Building Courage**\n\n`;

  response += `You're afraid of: ${fearOf}\n\n`;
  response += `---\n\n`;

  response += `**First, let's honor the fear.**\n\n`;
  response += `Fear exists to protect you. It's not weakness—it's your nervous system `;
  response += `trying to keep you safe. The question isn't "how do I not feel fear?" `;
  response += `It's "how do I move forward WITH the fear?"\n\n`;

  response += `**Courage isn't the absence of fear.**\n`;
  response += `Courage is fear + action anyway.\n\n`;

  response += `---\n\n`;

  if (pastCourage) {
    response += `**You've been courageous before.**\n\n`;
    response += `You mentioned: ${pastCourage}\n\n`;
    response += `That same capacity is in you now. What helped you then?\n\n`;
  }

  response += `**Ways to build courage:**\n\n`;

  response += `**1. Shrink the leap**\n`;
  response += `What's the smallest version of this step? Can you make it tiny enough that fear doesn't stop you?\n\n`;

  response += `**2. Borrow courage**\n`;
  response += `Think of someone you admire. What would they do? How would they approach this?\n\n`;

  response += `**3. Remember your why**\n`;
  response += `Why does this matter? What's on the other side of this fear? Write it down.\n\n`;

  response += `**4. Expect fear, do it anyway**\n`;
  response += `Instead of waiting to feel ready, try: "I feel scared AND I'm doing this."\n\n`;

  response += `**5. Give yourself a deadline**\n`;
  response += `Fear grows with delay. Sometimes setting a time ("I'll do this by Friday") helps.\n\n`;

  const courageWisdom = SECOND_CHANCE_WISDOM.find((w) => w.context === 'courage');
  if (courageWisdom) {
    response += `---\n\n`;
    response += `> "${courageWisdom.quote}"\n`;
    response += `> — ${courageWisdom.attribution}\n\n`;
  }

  if (whatCourageLooksLike) {
    response += `---\n\n`;
    response += `**What courage looks like for you:** ${whatCourageLooksLike}\n\n`;
    response += `What's making this feel hard? What would make it feel more possible?`;
  } else {
    response += `What would taking this courageous step look like, specifically?`;
  }

  return response;
}

export function formatCelebrateTinyWins(params: {
  win: string;
  sizePerception?: string;
  feelingAboutIt?: string;
}): string {
  const { win, sizePerception, feelingAboutIt } = params;
  let response = `**🎉 Win Acknowledged**\n\n`;

  response += `What you did: **${win}**\n\n`;

  if (sizePerception === 'tiny') {
    response += `You called this "tiny." I want to push back on that.\n\n`;
    response += `**Here's why "tiny" wins matter:**\n\n`;
    response += `- They prove you can do SOMETHING (momentum is everything)\n`;
    response += `- They rewire your brain to see yourself as someone who takes action\n`;
    response += `- Big changes are just tiny wins stacked up\n`;
    response += `- The hardest part is often starting—you started\n\n`;
    response += `This isn't tiny. This is **evidence that you're moving.**\n\n`;
  }

  response += `---\n\n`;

  response += `**What this win represents:**\n\n`;
  response += `- You're not stuck anymore\n`;
  response += `- You're capable of forward motion\n`;
  response += `- This chapter is being written\n`;
  response += `- Future you will look back on this as the beginning\n\n`;

  if (feelingAboutIt) {
    response += `---\n\n`;
    response += `You said you feel: ${feelingAboutIt}\n\n`;
    response += `Whatever you're feeling about this progress is valid. `;
    response += `Sometimes wins feel complicated—especially when we're rebuilding from hard things.\n\n`;
  }

  response += `---\n\n`;

  response += `**Ferni's take:**\n\n`;
  response += `I see you. I see this step. It matters.\n\n`;
  response += `Starting over is one of the hardest things humans do. `;
  response += `And you're doing it. One win at a time.\n\n`;

  response += `What's one thing you're proud of about how you handled this?`;

  return response;
}
