/**
 * Story work handlers for second-chances domain:
 * reframeNarrative, findTheLessons.
 *
 * @module tools/domains/second-chances/story-handlers
 */

export function formatReframeNarrative(currentStory: string, stuckPoint?: string): string {
  let response = `**Rewriting Your Story**\n\n`;

  response += `The story you tell about what happened shapes how you move forward. `;
  response += `This isn't about pretending it was good—it's about finding your agency in it.\n\n`;

  response += `**Your current story:**\n`;
  response += `> "${currentStory}"\n\n`;

  if (stuckPoint) {
    response += `**Where you feel stuck:**\n`;
    response += `> "${stuckPoint}"\n\n`;
  }

  response += `---\n\n`;

  response += `**Narrative shifts to consider:**\n\n`;

  response += `**1. From Victim to Survivor to Author**\n`;
  response += `- **Victim:** "This happened TO me" (no agency)\n`;
  response += `- **Survivor:** "I got THROUGH this" (past-focused agency)\n`;
  response += `- **Author:** "I'm writing what happens NEXT" (future-focused agency)\n\n`;
  response += `All three can be true. Where do you spend most of your mental time?\n\n`;

  response += `**2. From Failure to Data**\n`;
  response += `- "I failed" → "I learned something important about what doesn't work"\n`;
  response += `- "I made terrible decisions" → "I now know more about my patterns"\n`;
  response += `- "I wasted years" → "I gained experience that shaped who I am"\n\n`;

  response += `**3. From Ending to Plot Point**\n`;
  response += `In stories, the darkest moment often comes right before the turn.\n`;
  response += `What if this chapter isn't the ending—it's the setup for what comes next?\n\n`;

  response += `---\n\n`;

  response += `**Try completing these:**\n\n`;
  response += `"What happened was _______, and because of that, I now _______"\n\n`;
  response += `"If I hadn't gone through _______, I wouldn't know _______"\n\n`;
  response += `"The chapter I'm starting is about _______"\n\n`;

  response += `---\n\n`;
  response += `What title would you give this next chapter?`;

  return response;
}

export function formatFindTheLessons(experience: string, readyForLessons?: boolean): string {
  if (readyForLessons === false) {
    let response = `**Not Ready Yet—And That's Okay**\n\n`;
    response += `Sometimes it's too soon to look for lessons. The wound is too fresh, `;
    response += `and "finding the silver lining" feels like being asked to be grateful for pain.\n\n`;
    response += `That's not what this is about.\n\n`;
    response += `The lessons will be there when you're ready. They don't expire.\n\n`;
    response += `For now, what do you need? Just to be heard? To process? To be angry for a while?\n\n`;
    response += `We can come back to lessons later.`;
    return response;
  }

  let response = `**Wisdom From Hard Experience**\n\n`;
  response += `Looking at: ${experience}\n\n`;
  response += `---\n\n`;

  response += `**Important note:** Finding lessons doesn't mean:\n`;
  response += `- What happened was okay\n`;
  response += `- You should be grateful for the pain\n`;
  response += `- Everything happens for a reason\n\n`;
  response += `It means: **You can extract value from almost anything.** The experience was costly—why not take the wisdom?\n\n`;

  response += `---\n\n`;

  response += `**Categories of lessons:**\n\n`;

  response += `**About Yourself:**\n`;
  response += `- What did you learn you're capable of?\n`;
  response += `- What patterns became clear?\n`;
  response += `- What do you now know you need/don't need?\n`;
  response += `- What boundaries will you hold differently?\n\n`;

  response += `**About Others:**\n`;
  response += `- Who showed up for you?\n`;
  response += `- What did you learn about who to trust?\n`;
  response += `- What did you learn about human nature?\n\n`;

  response += `**About Life:**\n`;
  response += `- What do you know now about how life works?\n`;
  response += `- What assumptions were challenged?\n`;
  response += `- What matters more/less than you thought?\n\n`;

  response += `**About What's Next:**\n`;
  response += `- What will you do differently?\n`;
  response += `- What warning signs will you now recognize?\n`;
  response += `- What's the wisdom you'd share with someone in a similar situation?\n\n`;

  response += `---\n\n`;
  response += `What's the most important thing this experience taught you?`;

  return response;
}
