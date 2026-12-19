/**
 * Exercise and Nutrition Response Builders
 *
 * Pure formatting helpers for exercise logging, workout suggestions, fitness
 * goal coaching, nutrition guidance, and hydration tracking.
 *
 * @module tools/domains/health/exercise-and-nutrition-builders
 */

import { EXERCISE_ENCOURAGEMENT, WORKOUT_SUGGESTIONS } from './health-wisdom.js';

export function formatLogExerciseResponse(params: {
  activityType: string;
  activityName?: string;
  durationMinutes?: number;
  intensity?: 'light' | 'moderate' | 'vigorous';
  howTheyFeel?: string;
  notes?: string;
}): string {
  const { activityType, activityName, durationMinutes, intensity, howTheyFeel, notes } = params;
  const encouragement =
    EXERCISE_ENCOURAGEMENT[Math.floor(Math.random() * EXERCISE_ENCOURAGEMENT.length)];

  let response = `**Exercise Logged!** ✅\n\n`;
  response += `**Activity:** ${activityName || activityType}\n`;
  if (durationMinutes) response += `**Duration:** ${durationMinutes} minutes\n`;
  if (intensity) response += `**Intensity:** ${intensity}\n`;
  if (howTheyFeel) response += `**How you feel:** ${howTheyFeel}\n`;
  if (notes) response += `**Notes:** ${notes}\n`;

  response += `\n---\n\n`;
  response += `${encouragement}\n\n`;

  // Calculate rough calorie estimate for fun (not medical)
  if (durationMinutes && intensity) {
    const calMultiplier = intensity === 'light' ? 4 : intensity === 'moderate' ? 7 : 10;
    const roughCals = Math.round(durationMinutes * calMultiplier);
    response += `_Approximate energy expenditure: ~${roughCals} calories_\n\n`;
  }

  response += `Would you like to set a fitness goal or see your recent activity?`;
  return response;
}

export function formatWorkoutSuggestionsResponse(params: {
  energyLevel: 'low' | 'moderate' | 'high';
  availableMinutes?: number;
  goal?: string;
}): string {
  const { energyLevel, availableMinutes, goal } = params;
  const energyKey =
    energyLevel === 'low'
      ? 'low_energy'
      : energyLevel === 'high'
        ? 'high_energy'
        : 'moderate_energy';

  const suggestions = WORKOUT_SUGGESTIONS[energyKey];

  let response = `**Workout Suggestions for Your Energy Level**\n\n`;

  if (energyLevel === 'low') {
    response += `Your energy is low, and that's okay. Movement doesn't have to be intense to be beneficial. Here are some gentle options:\n\n`;
  } else if (energyLevel === 'high') {
    response += `Great energy! Let's channel that into a solid workout:\n\n`;
  } else {
    response += `Here are some options that match your current energy:\n\n`;
  }

  suggestions.forEach((workout, i) => {
    response += `**${i + 1}. ${workout.name}** (${workout.duration})\n`;
    response += `   ${workout.description}\n\n`;
  });

  if (availableMinutes && availableMinutes < 20) {
    response += `---\n\n`;
    response += `**Short on time?** Even 10 minutes counts:\n`;
    response += `- 10 minute walk\n`;
    response += `- Quick stretching routine\n`;
    response += `- 7-minute bodyweight circuit\n\n`;
    response += `Something is always better than nothing.`;
  }

  if (goal === 'stress-relief') {
    response += `\n\n**For stress relief:** Consider yoga, swimming, or a nature walk. Movement that connects breath and body is especially calming.`;
  }

  response += `\n\nWhat sounds good to you?`;
  return response;
}

export function formatFitnessGoalResponse(params: {
  action: 'set' | 'check' | 'update' | 'celebrate';
  goalDescription?: string;
  currentProgress?: string;
}): string {
  const { action, goalDescription, currentProgress } = params;

  if (action === 'set') {
    let response = `**Setting a Fitness Goal**\n\n`;
    response += `Great goals are SMART: Specific, Measurable, Achievable, Relevant, Time-bound.\n\n`;
    response += `**Examples by type:**\n\n`;
    response += `- **Frequency:** "Exercise 3 times per week for the next month"\n`;
    response += `- **Strength:** "Do 10 pushups without stopping by end of month"\n`;
    response += `- **Endurance:** "Run a 5K in 8 weeks"\n`;
    response += `- **Flexibility:** "Touch my toes within 6 weeks"\n\n`;

    if (goalDescription) {
      response += `Your goal: "${goalDescription}"\n\n`;
      response += `This is a great goal! Let's make it specific:\n`;
      response += `- What exactly will success look like?\n`;
      response += `- By when do you want to achieve this?\n`;
      response += `- How will you track progress?`;
    } else {
      response += `What fitness goal would you like to set?`;
    }
    return response;
  }

  if (action === 'check') {
    let response = `**Checking Your Fitness Progress**\n\n`;
    if (currentProgress) {
      response += `Current progress: ${currentProgress}\n\n`;
    }
    response += `How are you feeling about your progress? Remember:\n`;
    response += `- Progress isn't always linear\n`;
    response += `- Small improvements add up\n`;
    response += `- Showing up consistently matters more than any single workout\n\n`;
    response += `Would you like to update your goal or log recent activity?`;
    return response;
  }

  if (action === 'celebrate') {
    let response = `**🎉 Goal Achievement!**\n\n`;
    response += `You did it! This is a moment to really acknowledge.\n\n`;
    response += `Think about what got you here:\n`;
    response += `- The days you showed up even when you didn't feel like it\n`;
    response += `- The small choices that added up\n`;
    response += `- Your commitment to yourself\n\n`;
    response += `What's your next goal? Or do you want to maintain this achievement for a while?`;
    return response;
  }

  return `Let me help you with your fitness goals. Would you like to set a new goal, check progress on an existing one, or celebrate an achievement?`;
}

export function formatNutritionCoachingResponse(topic: string, specificQuestion?: string): string {
  let response: string;

  switch (topic) {
    case 'general-eating':
      response = `**Foundations of Healthy Eating**\n\n`;
      response += `Rather than strict rules, consider these principles:\n\n`;
      response += `🥗 **Variety** - Eat a rainbow of foods. Different colors = different nutrients.\n\n`;
      response += `🍽️ **Mostly whole foods** - Foods that look like they came from nature rather than a factory.\n\n`;
      response += `⚖️ **Balance** - Include protein, healthy fats, and complex carbs at meals.\n\n`;
      response += `🧘 **Moderation, not deprivation** - Restrictive diets often backfire. Allow yourself to enjoy food.\n\n`;
      response += `💧 **Stay hydrated** - Often we think we're hungry when we're actually thirsty.\n\n`;
      response += `The best diet is one you can sustain long-term while feeling good.`;
      break;

    case 'mindful-eating':
      response = `**Mindful Eating Practice**\n\n`;
      response += `Mindful eating is about being present with food, not following rules.\n\n`;
      response += `**Before eating:**\n`;
      response += `- Am I actually hungry, or something else (bored, stressed, tired)?\n`;
      response += `- What am I hungry for? What would satisfy me?\n\n`;
      response += `**While eating:**\n`;
      response += `- Slow down. Put your fork down between bites.\n`;
      response += `- Notice the taste, texture, temperature.\n`;
      response += `- Check in halfway: Am I still hungry?\n\n`;
      response += `**After eating:**\n`;
      response += `- How do I feel? Satisfied? Overstuffed? Still hungry?\n`;
      response += `- No judgment, just noticing.\n\n`;
      response += `This isn't about eating "perfectly." It's about reconnecting with your body's signals.`;
      break;

    case 'emotional-eating':
      response = `**Understanding Emotional Eating**\n\n`;
      response += `Emotional eating is incredibly common. It's not a character flaw.\n\n`;
      response += `**The pattern:**\n`;
      response += `Emotion → Food → Temporary comfort → (Often) guilt → More difficult emotion\n\n`;
      response += `**Breaking the cycle:**\n\n`;
      response += `1. **Pause** - When you feel pulled to eat, wait 5-10 minutes\n`;
      response += `2. **Identify** - What am I actually feeling? (HALT: Hungry, Angry, Lonely, Tired?)\n`;
      response += `3. **Explore alternatives** - What else might address this feeling?\n`;
      response += `4. **Choose** - If you still want to eat, do so mindfully without judgment\n\n`;
      response += `**Remember:** Sometimes eating for comfort is okay. The goal is awareness and choice, not perfection.`;
      break;

    case 'hydration':
      response = `**Staying Hydrated**\n\n`;
      response += `**How much?** A general guideline is half your body weight (in pounds) in ounces of water.\n`;
      response += `Example: 160 lbs → ~80 oz water/day\n\n`;
      response += `**Signs you might need more water:**\n`;
      response += `- Dark urine\n`;
      response += `- Feeling tired\n`;
      response += `- Headaches\n`;
      response += `- Difficulty concentrating\n`;
      response += `- Mistaking thirst for hunger\n\n`;
      response += `**Tips:**\n`;
      response += `- Start your day with a glass of water\n`;
      response += `- Keep water visible and accessible\n`;
      response += `- Flavor with fruit if plain water is boring\n`;
      response += `- Check your urine color - pale yellow is ideal`;
      break;

    case 'energy-foods':
      response = `**Foods for Sustained Energy**\n\n`;
      response += `**For lasting energy (complex carbs + protein + healthy fat):**\n`;
      response += `- Oatmeal with nuts and fruit\n`;
      response += `- Eggs with whole grain toast and avocado\n`;
      response += `- Greek yogurt with berries and seeds\n`;
      response += `- Hummus with vegetables and whole grain crackers\n\n`;
      response += `**Quick energy that won't crash:**\n`;
      response += `- Apple with almond butter\n`;
      response += `- Handful of nuts\n`;
      response += `- Banana with peanut butter\n\n`;
      response += `**Avoid for energy:**\n`;
      response += `- Sugary snacks (spike and crash)\n`;
      response += `- Large heavy meals (redirect blood to digestion)\n`;
      response += `- Alcohol (depressant effect)`;
      break;

    case 'sleep-foods':
      response = `**Foods That Support Sleep**\n\n`;
      response += `**Sleep-promoting foods (contain tryptophan, magnesium, or melatonin):**\n`;
      response += `- Tart cherry juice (natural melatonin)\n`;
      response += `- Turkey, chicken\n`;
      response += `- Nuts (especially almonds and walnuts)\n`;
      response += `- Warm milk\n`;
      response += `- Kiwi\n`;
      response += `- Fatty fish (salmon, tuna)\n\n`;
      response += `**Avoid before bed:**\n`;
      response += `- Caffeine (6+ hours before bed)\n`;
      response += `- Alcohol (disrupts sleep cycles)\n`;
      response += `- Large meals (digestion interferes with sleep)\n`;
      response += `- Spicy foods (can cause discomfort)\n`;
      response += `- Too much liquid (bathroom trips)`;
      break;

    default:
      response = `What nutrition topic would you like to explore? I can help with general healthy eating, mindful eating, hydration, foods for energy or sleep, and emotional eating.`;
  }

  if (specificQuestion) {
    response += `\n\n---\n\nYou asked: "${specificQuestion}"\n`;
    response += `For specific dietary needs or health conditions, I'd recommend consulting with a registered dietitian or your doctor. I can share general principles, but personalized nutrition advice should come from a professional.`;
  }

  return response;
}

export function formatHydrationResponse(
  action: 'log' | 'check' | 'remind' | 'tips',
  amount?: number
): string {
  if (action === 'log' && amount) {
    let response = `**Hydration Logged!** 💧\n\n`;
    response += `Added: ${amount} oz\n\n`;
    response += `Great job staying hydrated! Water supports:\n`;
    response += `- Energy levels\n`;
    response += `- Cognitive function\n`;
    response += `- Metabolism\n`;
    response += `- Skin health\n\n`;
    response += `Keep it up!`;
    return response;
  }

  if (action === 'remind') {
    let response = `**Hydration Reminder** 💧\n\n`;
    response += `Have you had water recently? Take a moment to drink some water right now if you can.\n\n`;
    response += `Signs you might need more water:\n`;
    response += `- Feeling tired or sluggish\n`;
    response += `- Difficulty concentrating\n`;
    response += `- Headache\n`;
    response += `- Dark urine`;
    return response;
  }

  if (action === 'tips') {
    let response = `**Hydration Tips** 💧\n\n`;
    response += `**Make it easy:**\n`;
    response += `- Keep a water bottle visible at all times\n`;
    response += `- Drink a glass first thing in the morning\n`;
    response += `- Set phone reminders if needed\n\n`;
    response += `**Make it interesting:**\n`;
    response += `- Add fruit, cucumber, or mint\n`;
    response += `- Try sparkling water\n`;
    response += `- Herbal tea counts too\n\n`;
    response += `**Track progress:**\n`;
    response += `- Use a marked water bottle\n`;
    response += `- Note how you feel when well-hydrated`;
    return response;
  }

  return `What would you like to do? I can log water intake, give you a reminder, or share tips for staying hydrated.`;
}
