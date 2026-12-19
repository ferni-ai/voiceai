/**
 * Family caregiving, habit coaching, sleep support, and anger management formatters.
 *
 * @module tools/domains/coaching-support/family-habits-handlers
 */

export function formatParentingSupport(childAge?: string, challenge?: string): string {
  let response = `**Parenting Support**\n\n`;

  response += `Parenting is one of the hardest jobs there is, and there's no manual. You're doing better than you think.\n\n`;

  if (challenge) {
    response += `Challenge: ${challenge}\n\n`;
  }

  response += `**Core Principles:**\n\n`;

  response += `**1. Connection Before Correction**\n`;
  response += `- Kids need to feel understood before they can hear guidance\n`;
  response += `- Get on their level, make eye contact\n`;
  response += `- Name what they're feeling\n\n`;

  response += `**2. You Can't Pour From Empty**\n`;
  response += `- Your wellbeing matters for their wellbeing\n`;
  response += `- Model self-care, not self-sacrifice\n`;
  response += `- Get support when you need it\n\n`;

  response += `**3. Rupture and Repair**\n`;
  response += `- You will lose your temper sometimes - that's normal\n`;
  response += `- What matters is repairing: "I'm sorry I yelled"\n`;
  response += `- This models healthy conflict resolution\n\n`;

  response += `**4. Good Enough > Perfect**\n`;
  response += `- "Good enough" parenting is actually optimal\n`;
  response += `- Kids need real humans, not perfect ones\n`;
  response += `- Consistency matters more than perfection\n\n`;

  if (childAge) {
    response += `---\n\nFor a ${childAge}-year-old, what's most important to remember is that their brain is still developing. Their behavior makes sense for their developmental stage, even when it's challenging.\n\n`;
  }

  response += `What specific parenting situation would you like support with?`;

  return response;
}

export function formatElderCareSupport(challenge?: string): string {
  let response = `**Elder Care Support**\n\n`;

  response += `Caring for aging parents is one of the most complex challenges of adulthood. It's okay to find this hard.\n\n`;

  if (challenge) {
    response += `Your challenge: ${challenge}\n\n`;
  }

  response += `**Key Considerations:**\n\n`;

  response += `**1. Take Care of Yourself**\n`;
  response += `- Caregiver burnout is real and common\n`;
  response += `- You can't help them if you're depleted\n`;
  response += `- Accept help when it's offered\n\n`;

  response += `**2. Have the Hard Conversations**\n`;
  response += `- Discuss wishes early, before crisis\n`;
  response += `- Talk about finances, healthcare wishes, end-of-life\n`;
  response += `- Include siblings/family if relevant\n\n`;

  response += `**3. Get Organized**\n`;
  response += `- Gather important documents\n`;
  response += `- Understand their medical situation\n`;
  response += `- Know their financial picture\n`;
  response += `- Research available resources and support\n\n`;

  response += `**4. Set Boundaries**\n`;
  response += `- You can love them AND have limits\n`;
  response += `- Divide responsibilities among family if possible\n`;
  response += `- Know when to bring in professional help\n\n`;

  response += `**5. Process Your Emotions**\n`;
  response += `- Grief often starts before death\n`;
  response += `- Role reversal is disorienting\n`;
  response += `- Support groups can help - you're not alone\n\n`;

  response += `What aspect of elder care would you like to explore?`;

  return response;
}

export function formatHabitCoaching(habitType?: string, habit?: string): string {
  let response = `**Habit Coaching**\n\n`;

  if (habit) {
    response += `Habit: ${habit}\n`;
    response += `Goal: ${habitType || 'build'}\n\n`;
  }

  response += `**The Science of Habits:**\n\n`;
  response += `Every habit has a loop: **Cue → Routine → Reward**\n\n`;

  if (habitType === 'build') {
    response += `**Building New Habits:**\n\n`;
    response += `**1. Start Tiny**\n`;
    response += `- So small you can't say no\n`;
    response += `- 2 minutes max to start\n`;
    response += `- Success builds on success\n\n`;

    response += `**2. Stack It**\n`;
    response += `- "After I [existing habit], I will [new habit]"\n`;
    response += `- Attach to something you already do\n\n`;

    response += `**3. Make It Obvious**\n`;
    response += `- Visual cues and reminders\n`;
    response += `- Prepare your environment\n\n`;

    response += `**4. Celebrate Immediately**\n`;
    response += `- Create a small reward right after\n`;
    response += `- Even just saying "I did it!"\n\n`;
  } else if (habitType === 'break') {
    response += `**Breaking Bad Habits:**\n\n`;
    response += `**1. Identify the Cue**\n`;
    response += `- What triggers the habit?\n`;
    response += `- When/where does it happen?\n\n`;

    response += `**2. Add Friction**\n`;
    response += `- Make the bad habit harder to do\n`;
    response += `- Remove cues from your environment\n\n`;

    response += `**3. Find the Real Need**\n`;
    response += `- What need is this habit meeting?\n`;
    response += `- Can something else meet that need?\n\n`;

    response += `**4. Replace, Don't Just Remove**\n`;
    response += `- Swap the routine, keep the reward\n`;
    response += `- Nature abhors a vacuum\n\n`;
  } else {
    response += `**Habit Modification:**\n`;
    response += `- Often easier than starting fresh\n`;
    response += `- Keep the cue and reward, change the routine\n`;
    response += `- Gradual modification vs. cold turkey\n\n`;
  }

  response += `What habit would you like to work on?`;

  return response;
}

export function formatSleepSupport(issue?: string): string {
  let response = `**Sleep Support**\n\n`;

  response += `Sleep is foundational to everything else. Let's address this.\n\n`;

  if (issue) {
    response += `Your issue: ${issue}\n\n`;
  }

  response += `**Sleep Hygiene Essentials:**\n\n`;

  response += `**1. Consistent Schedule**\n`;
  response += `- Same wake time every day (yes, weekends too)\n`;
  response += `- This is more important than bedtime\n\n`;

  response += `**2. Light Exposure**\n`;
  response += `- Bright light in morning (go outside)\n`;
  response += `- Dim lights 2 hours before bed\n`;
  response += `- No screens in bed (or use warm/red modes)\n\n`;

  response += `**3. Temperature**\n`;
  response += `- Cool room (65-68°F / 18-20°C)\n`;
  response += `- Hot bath before bed can help (the cooling after induces sleepiness)\n\n`;

  response += `**4. Wind-Down Routine**\n`;
  response += `- Same routine signals to your brain it's time to sleep\n`;
  response += `- 30-60 minutes of calm activities\n`;
  response += `- No work, no stressful topics\n\n`;

  response += `**5. The Bed is for Sleep**\n`;
  response += `- Train your brain: bed = sleep\n`;
  response += `- If awake 20 min, get up and do something boring\n`;
  response += `- Return when sleepy\n\n`;

  response += `**6. Watch Your Inputs**\n`;
  response += `- No caffeine after noon (or earlier)\n`;
  response += `- Alcohol disrupts sleep quality\n`;
  response += `- Avoid big meals close to bedtime\n\n`;

  response += `What's the biggest obstacle to your sleep right now?`;

  return response;
}

export function formatAngerCoaching(trigger?: string): string {
  let response = `**Understanding Your Anger**\n\n`;

  response += `Anger is a valid emotion - it signals that something important to you is threatened or violated. The goal isn't to eliminate anger, but to express it in healthy ways.\n\n`;

  if (trigger) {
    response += `Your trigger: ${trigger}\n\n`;
  }

  response += `**The Anger Iceberg:**\n`;
  response += `Anger is often the visible tip. Underneath might be:\n`;
  response += `- Hurt or rejection\n`;
  response += `- Fear or anxiety\n`;
  response += `- Feeling disrespected\n`;
  response += `- Exhaustion or overwhelm\n`;
  response += `- Unmet needs\n\n`;

  response += `**In the Moment:**\n\n`;
  response += `**1. Notice the Signs**\n`;
  response += `- Tension, heat, racing heart\n`;
  response += `- The sooner you catch it, the more choice you have\n\n`;

  response += `**2. Create Space**\n`;
  response += `- "I need a moment" - take a break if possible\n`;
  response += `- Deep breaths (exhale longer than inhale)\n`;
  response += `- Don't engage when at peak intensity\n\n`;

  response += `**3. Physical Release**\n`;
  response += `- Walk, exercise, punch a pillow\n`;
  response += `- The body needs to release the energy\n\n`;

  response += `**After the Moment:**\n\n`;
  response += `- What was I really feeling beneath the anger?\n`;
  response += `- What boundary was crossed or need unmet?\n`;
  response += `- What do I actually need here?\n`;
  response += `- How can I communicate this effectively?\n\n`;

  response += `What's underneath your anger right now?`;

  return response;
}
