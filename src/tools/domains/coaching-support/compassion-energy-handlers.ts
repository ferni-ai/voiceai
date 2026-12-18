/**
 * Self-compassion, self-worth, perfectionism, burnout recovery, and energy restoration formatters.
 *
 * @module tools/domains/coaching-support/compassion-energy-handlers
 */

export function formatSelfCompassionCoaching(situation?: string, innerCritic?: string): string {
  let response = `**Self-Compassion Practice**\n\n`;

  response += `Self-compassion isn't self-indulgence - it's treating yourself with the same kindness you'd show a good friend.\n\n`;

  response += `**The Three Components:**\n\n`;

  response += `**1. Self-Kindness** (vs. Self-Judgment)\n`;
  response += `- Talk to yourself like you'd talk to a friend\n`;
  response += `- "This is hard" instead of "I'm failing"\n`;
  response += `- Allow imperfection\n\n`;

  response += `**2. Common Humanity** (vs. Isolation)\n`;
  response += `- Everyone struggles - this is part of being human\n`;
  response += `- You're not uniquely flawed\n`;
  response += `- Suffering connects us all\n\n`;

  response += `**3. Mindfulness** (vs. Over-Identification)\n`;
  response += `- Notice difficult feelings without drowning in them\n`;
  response += `- "I'm having the thought that..." not "I am..."\n`;
  response += `- Observe without judgment\n\n`;

  if (innerCritic) {
    response += `---\n\n**Your inner critic says:** "${innerCritic}"\n\n`;
    response += `**Compassionate reframe:**\n`;
    response += `What would you say to a friend who told you they felt this way about themselves?\n\n`;
  }

  if (situation) {
    response += `**For your situation:** ${situation}\n\n`;
  }

  response += `**Self-Compassion Break:**\n`;
  response += `1. "This is a moment of suffering" (mindfulness)\n`;
  response += `2. "Suffering is part of life" (common humanity)\n`;
  response += `3. "May I be kind to myself" (self-kindness)\n\n`;

  response += `What's making it hard to be compassionate with yourself right now?`;

  return response;
}

export function formatAffirmWorth(struggle?: string): string {
  let response = `**Your Inherent Worth**\n\n`;

  if (struggle) {
    response += `I hear you're struggling with: ${struggle}\n\n`;
  }

  response += `Here's what I want you to know:\n\n`;

  response += `**Your worth is not:**\n`;
  response += `- Based on your productivity\n`;
  response += `- Determined by others' opinions\n`;
  response += `- Dependent on your achievements\n`;
  response += `- Conditional on being "enough"\n`;
  response += `- Something you need to earn\n\n`;

  response += `**Your worth is:**\n`;
  response += `- Inherent - you were born with it\n`;
  response += `- Unchanging - it doesn't fluctuate with circumstances\n`;
  response += `- Unconditional - no strings attached\n`;
  response += `- Already complete - nothing to prove\n\n`;

  response += `**Reflection:**\n`;
  response += `Think of a child you love. Their worth isn't conditional on what they do or achieve. They are worthy simply because they exist.\n\n`;
  response += `You are the same. You always have been.\n\n`;

  response += `**Today's Practice:**\n`;
  response += `Place your hand on your heart and say: "I am worthy of love and belonging, exactly as I am."\n\n`;

  response += `What makes it hard to believe this about yourself?`;

  return response;
}

export function formatAddressPerfectionism(area?: string): string {
  let response = `**Understanding Your Perfectionism**\n\n`;

  if (area) {
    response += `Area: ${area}\n\n`;
  }

  response += `Perfectionism isn't about high standards - it's about fear. Fear of failure, judgment, or not being "enough."\n\n`;

  response += `**Perfectionism vs. Excellence:**\n\n`;
  response += `| Perfectionism | Excellence |\n`;
  response += `| Fear-driven | Growth-driven |\n`;
  response += `| All-or-nothing | Progress-focused |\n`;
  response += `| Focused on avoiding failure | Focused on learning |\n`;
  response += `| Never satisfied | Celebrates wins |\n`;
  response += `| Paralyzing | Energizing |\n\n`;

  response += `**Strategies for Perfectionism:**\n\n`;

  response += `**1. Embrace "Good Enough"**\n`;
  response += `- Done is better than perfect\n`;
  response += `- Ask: "What's the minimum viable version?"\n`;
  response += `- Set a "completion point" and stop there\n\n`;

  response += `**2. Redefine Failure**\n`;
  response += `- Failure is data, not identity\n`;
  response += `- Every expert was once a beginner\n`;
  response += `- Mistakes are required for growth\n\n`;

  response += `**3. Check Your Standards**\n`;
  response += `- Would you hold a friend to this standard?\n`;
  response += `- Who says it needs to be this way?\n`;
  response += `- What would happen if it were 80% instead of 100%?\n\n`;

  response += `**4. Befriend Your Inner Critic**\n`;
  response += `- It's trying to protect you (but it's misguided)\n`;
  response += `- Thank it and choose a different response\n\n`;

  response += `What would you do if you weren't afraid of doing it imperfectly?`;

  return response;
}

export function formatBurnoutCoaching(severity?: string, mainSymptom?: string): string {
  let response = `**Burnout Recovery Support**\n\n`;

  if (severity) {
    response += `Stage: ${severity}\n\n`;
  }

  response += `Burnout is your body's way of saying "this is not sustainable." It's a message, not a moral failing.\n\n`;

  response += `**Understanding Burnout:**\n\n`;
  response += `Burnout has three components:\n`;
  response += `1. **Exhaustion** - Physical and emotional depletion\n`;
  response += `2. **Cynicism** - Detachment and negativity\n`;
  response += `3. **Inefficacy** - Feeling ineffective or that nothing matters\n\n`;

  if (severity === 'early-signs') {
    response += `**Early Intervention (You caught it early!):**\n`;
    response += `- Set boundaries NOW before it gets worse\n`;
    response += `- Protect your sleep aggressively\n`;
    response += `- Schedule recovery activities\n`;
    response += `- Identify what's draining you most\n\n`;
  } else if (severity === 'moderate' || severity === 'severe') {
    response += `**Recovery Steps:**\n\n`;
    response += `**1. Stop the Bleeding**\n`;
    response += `- What can you remove or delegate immediately?\n`;
    response += `- Take time off if at all possible\n`;
    response += `- Lower expectations temporarily\n\n`;

    response += `**2. Restore Basics**\n`;
    response += `- Sleep: This is non-negotiable\n`;
    response += `- Movement: Even a short walk helps\n`;
    response += `- Connection: Be with people who restore you\n`;
    response += `- Nutrition: Fuel your recovery\n\n`;

    response += `**3. Address Root Causes**\n`;
    response += `- What's unsustainable about your situation?\n`;
    response += `- What needs to change long-term?\n`;
    response += `- What conversations need to happen?\n\n`;

    if (severity === 'severe') {
      response += `⚠️ **Severe burnout is a serious health concern.** Please consider talking to a healthcare provider or therapist.\n\n`;
    }
  } else if (severity === 'recovering') {
    response += `**Maintaining Recovery:**\n`;
    response += `- Recovery isn't linear - expect ups and downs\n`;
    response += `- Build in buffers to prevent relapse\n`;
    response += `- Stay connected to what matters\n`;
    response += `- Create systems that protect you\n\n`;
  }

  if (mainSymptom) {
    response += `---\n\nYour main symptom: ${mainSymptom}\n`;
  }

  response += `What feels most urgent to address right now?`;

  return response;
}

export function formatRestoreEnergy(energyLevel?: string, timeAvailable?: string): string {
  let response = `**Energy Restoration**\n\n`;

  if (energyLevel) {
    response += `Current level: ${energyLevel}\n\n`;
  }

  response += `**Quick Wins (5-15 minutes):**\n`;
  response += `- Step outside - fresh air and nature reset\n`;
  response += `- Cold water on face - activates alertness\n`;
  response += `- Brief movement - walk, stretch, shake it out\n`;
  response += `- Breathwork - 4-7-8 breathing calms the nervous system\n`;
  response += `- Power nap - 10-20 minutes max\n\n`;

  response += `**Medium Investments (30-60 minutes):**\n`;
  response += `- Exercise - especially outdoors\n`;
  response += `- Social connection with someone who energizes you\n`;
  response += `- Something creative or playful\n`;
  response += `- A proper meal (not at your desk)\n\n`;

  response += `**Deeper Restoration:**\n`;
  response += `- Quality sleep is the foundation\n`;
  response += `- Unstructured time (no agenda)\n`;
  response += `- Activities that create "flow"\n`;
  response += `- Time in nature\n`;
  response += `- Saying no to drain activities\n\n`;

  response += `**Know Your Energy Patterns:**\n`;
  response += `- When is your natural peak energy?\n`;
  response += `- What activities restore vs. drain you?\n`;
  response += `- Who energizes vs. exhausts you?\n\n`;

  if (timeAvailable) {
    response += `---\n\nWith ${timeAvailable}, here's what I'd suggest...\n`;
  }

  response += `What type of energy restoration feels most needed right now?`;

  return response;
}
