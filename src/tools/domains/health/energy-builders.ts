/**
 * Energy Assessment and Boost Response Builders
 *
 * Pure formatting helpers for energy level check-ins and time-boxed energy
 * recharge suggestions.
 *
 * @module tools/domains/health/energy-builders
 */

export function formatEnergyAssessmentResponse(params: {
  currentLevel: 'depleted' | 'low' | 'moderate' | 'good' | 'high';
  timeOfDay?: string;
  possibleFactors?: string[];
}): string {
  const { currentLevel, timeOfDay, possibleFactors } = params;
  let response = `**Energy Check-In**\n\n`;
  response += `Current level: **${currentLevel}**`;
  if (timeOfDay) response += ` (${timeOfDay})`;
  response += `\n\n`;

  if (currentLevel === 'depleted' || currentLevel === 'low') {
    response += `Low energy is frustrating. Let's think about what might help.\n\n`;
    response += `**Quick energy check - HALT:**\n`;
    response += `- **H**ungry? (Blood sugar dip?)\n`;
    response += `- **A**ngry/Anxious? (Emotions drain energy)\n`;
    response += `- **L**onely? (Social connection affects energy)\n`;
    response += `- **T**ired? (Sleep debt adds up)\n\n`;

    response += `**Common energy drains:**\n`;
    response += `- Poor sleep quality\n`;
    response += `- Dehydration\n`;
    response += `- Sedentary time (paradoxically, movement creates energy)\n`;
    response += `- Blood sugar swings\n`;
    response += `- Stress and mental load\n\n`;

    response += `Would you like suggestions for boosting your energy?`;
  } else if (currentLevel === 'good' || currentLevel === 'high') {
    response += `Great energy right now! Worth noting what's contributing:\n\n`;
    if (possibleFactors && possibleFactors.length > 0) {
      response += `You mentioned: ${possibleFactors.join(', ')}\n\n`;
    }
    response += `**Tracking what works:**\n`;
    response += `- How did you sleep last night?\n`;
    response += `- What have you eaten today?\n`;
    response += `- Did you move your body?\n`;
    response += `- What's your stress level?\n\n`;
    response += `Noticing these patterns helps you recreate good energy days.`;
  } else {
    response += `Moderate energy - you're getting by but not thriving.\n\n`;
    response += `Sometimes small interventions help:\n`;
    response += `- 5-minute walk\n`;
    response += `- Glass of water\n`;
    response += `- Healthy snack\n`;
    response += `- 5 deep breaths\n`;
    response += `- Brief sun exposure\n\n`;
    response += `Would any of these work for you right now?`;
  }

  return response;
}

export function formatEnergyBoostResponse(
  availableTime: '1-minute' | '5-minutes' | '15-minutes' | '30-plus'
): string {
  let response = `**Energy Boosters** (${availableTime} available)\n\n`;

  switch (availableTime) {
    case '1-minute':
      response += `**Quick energy hits:**\n`;
      response += `- 10 deep breaths (breath of fire or just slow, deep breaths)\n`;
      response += `- Stand up and stretch your arms overhead\n`;
      response += `- Splash cold water on your face\n`;
      response += `- Step outside and take 3 deep breaths\n`;
      response += `- Do 10 jumping jacks\n`;
      break;

    case '5-minutes':
      response += `**5-minute recharge:**\n`;
      response += `- Walk around the block or building\n`;
      response += `- Do a quick stretching routine\n`;
      response += `- Drink a full glass of water\n`;
      response += `- Step outside into natural light\n`;
      response += `- Do a body scan meditation\n`;
      response += `- 20 squats or 10 pushups\n`;
      break;

    case '15-minutes':
      response += `**15-minute energy reset:**\n`;
      response += `- Brisk walk outside\n`;
      response += `- Short yoga or stretching video\n`;
      response += `- Power nap (set alarm! 10-15 min max)\n`;
      response += `- Healthy snack + water + 5-min walk\n`;
      response += `- Brief meditation\n`;
      break;

    case '30-plus':
      response += `**30+ minute energy investment:**\n`;
      response += `- Full workout (even moderate intensity helps)\n`;
      response += `- 30-minute walk, ideally outside\n`;
      response += `- Yoga class or video\n`;
      response += `- Nutritious meal (not too heavy)\n`;
      response += `- Social connection (call a friend, have coffee with someone)\n`;
      break;
  }

  response += `\n**Avoid these energy traps:**\n`;
  response += `- Sugar crash from candy/soda (short spike, worse crash)\n`;
  response += `- More caffeine if already caffeinated (diminishing returns)\n`;
  response += `- Just pushing through (builds sleep debt)\n\n`;

  response += `What appeals to you?`;
  return response;
}
