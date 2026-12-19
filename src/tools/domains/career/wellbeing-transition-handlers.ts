/**
 * Work-life balance, burnout assessment, boundaries, and career transition formatters.
 */

import { BURNOUT_ASSESSMENT } from './career-wisdom-data.js';

type BurnoutSymptom = keyof typeof BURNOUT_ASSESSMENT.symptoms;

export function formatAssessBurnout(
  symptoms: BurnoutSymptom[],
  duration: 'days' | 'weeks' | 'months',
  workHours?: number
): string {
  let score = 0;
  symptoms.forEach((s) => {
    const symptomData = BURNOUT_ASSESSMENT.symptoms[s];
    if (symptomData) score += symptomData.weight;
  });

  if (duration === 'weeks') score *= 1.2;
  if (duration === 'months') score *= 1.5;

  let response = `**Burnout Assessment**\n\n`;
  response += `**Symptoms identified:**\n`;
  symptoms.forEach((s) => {
    const symptomData = BURNOUT_ASSESSMENT.symptoms[s];
    if (symptomData) {
      response += `- ${s}: ${symptomData.description}\n`;
    }
  });
  response += `\nDuration: ${duration}\n`;
  if (workHours) response += `Work hours: ${workHours}/week\n`;

  response += `\n---\n\n`;

  let level: 'mild' | 'moderate' | 'severe';
  if (score >= BURNOUT_ASSESSMENT.levels.severe.threshold) {
    level = 'severe';
  } else if (score >= BURNOUT_ASSESSMENT.levels.moderate.threshold) {
    level = 'moderate';
  } else {
    level = 'mild';
  }

  const levelData = BURNOUT_ASSESSMENT.levels[level];
  response += `**Assessment: ${level.toUpperCase()} burnout indicators**\n`;
  response += `${levelData.description}\n\n`;

  response += `**Recommendations:**\n`;
  levelData.recommendations.forEach((r) => {
    response += `- ${r}\n`;
  });

  if (level === 'severe') {
    response += `\n⚠️ **Important:** Severe burnout is a serious health concern. Please consider talking to a healthcare provider or mental health professional.`;
  }

  if (workHours && workHours > 50) {
    response += `\n\n**Note on your hours:** Working ${workHours} hours/week is likely unsustainable long-term. What's driving this?`;
  }

  response += `\n\n---\n\nWhat feels most important to address first?`;

  return response;
}

export function formatSetWorkBoundary(
  boundaryArea: string,
  currentSituation?: string,
  fear?: string
): string {
  let response = `**Setting a Work Boundary: ${boundaryArea}**\n\n`;

  if (currentSituation) {
    response += `Current situation: ${currentSituation}\n\n`;
  }

  const boundaryAdvice: Record<string, string> = {
    hours:
      `**Setting Hours Boundaries:**\n\n` +
      `- Define your work hours and communicate them\n` +
      `- Set a firm stop time and create a shutdown ritual\n` +
      `- Remove work apps from personal phone (or use Focus modes)\n` +
      `- Don't check email before bed or first thing in morning\n` +
      `- Take your full lunch break\n\n` +
      `**Script:** "I'm generally available [hours]. For anything outside those hours, I'll respond the next business day unless it's truly urgent."`,

    availability:
      `**Setting Availability Boundaries:**\n\n` +
      `- You don't need to be always-on\n` +
      `- Set response time expectations (e.g., 24 hours for email)\n` +
      `- Use calendar blocks for focus time\n` +
      `- It's okay to not respond immediately\n\n` +
      `**Script:** "I batch my email twice a day so I can focus on deep work. I'll get back to you within 24 hours, or call if it's urgent."`,

    workload:
      `**Setting Workload Boundaries:**\n\n` +
      `- You can say no, or "not now"\n` +
      `- Ask for priorities when everything is "urgent"\n` +
      `- Negotiate deadlines\n` +
      `- Push back on scope creep\n\n` +
      `**Scripts:**\n` +
      `- "I can take this on. What should I deprioritize to make room?"\n` +
      `- "Given my current workload, I can do this by [realistic date]. Does that work?"\n` +
      `- "I don't have capacity for this right now. Let's discuss priorities."`,

    meetings:
      `**Setting Meeting Boundaries:**\n\n` +
      `- Not every meeting needs you\n` +
      `- Block focus time on your calendar\n` +
      `- Ask for agendas before accepting\n` +
      `- Decline meetings without guilt\n\n` +
      `**Scripts:**\n` +
      `- "What's the goal of this meeting? Do you need me specifically?"\n` +
      `- "I have a conflict but happy to be looped in via notes."\n` +
      `- "I block [day/time] for focus work. Can we find another slot?"`,

    communication:
      `**Setting Communication Boundaries:**\n\n` +
      `- Different channels for different urgencies\n` +
      `- Set expectations for response times\n` +
      `- Protect off-hours from work communication\n\n` +
      `**Framework:**\n` +
      `- Urgent & time-sensitive: Call/text\n` +
      `- Same-day: Slack/Teams\n` +
      `- Not urgent: Email`,

    emotional:
      `**Setting Emotional Boundaries:**\n\n` +
      `- Not everyone's emotions are your responsibility\n` +
      `- It's okay to not absorb others' stress\n` +
      `- Your manager's mood isn't your job to manage\n` +
      `- Venting has limits - you don't have to be everyone's therapist\n\n` +
      `- Take mental health seriously\n` +
      `- It's okay to say "I'm not in a place to help with this right now"`,
  };

  response += boundaryAdvice[boundaryArea] || '';

  if (fear) {
    response += `\n\n---\n\n**About your fear:** "${fear}"\n\n`;
    response += `This fear is valid. And here's what's also true:\n`;
    response += `- Boundaries often improve relationships and respect\n`;
    response += `- Sustainable performance requires boundaries\n`;
    response += `- The best employees have boundaries\n`;
    response += `- If a workplace punishes reasonable boundaries, that's information\n`;
  }

  response += `\n\n---\n\nWhat boundary feels most urgent to set?`;

  return response;
}

export function formatPlanCareerTransition(
  transitionType: string,
  currentState?: string,
  targetState?: string,
  timeline?: string
): string {
  let response = `**Career Transition Planning**\n\n`;
  response += `Transition type: ${transitionType}\n`;
  if (currentState) response += `From: ${currentState}\n`;
  if (targetState) response += `To: ${targetState}\n`;
  if (timeline) response += `Timeline: ${timeline}\n`;
  response += `\n---\n\n`;

  response += `**Career transitions are possible.** Many successful people have reinvented themselves. It takes planning, patience, and action.\n\n`;

  if (transitionType === 'new-industry' || transitionType === 'new-function') {
    response += `**Transition Framework:**\n\n`;
    response += `**1. Research Phase**\n`;
    response += `- Informational interviews with people in target field\n`;
    response += `- Understand day-to-day reality, not just the idea\n`;
    response += `- Identify what skills transfer and what gaps exist\n\n`;
    response += `**2. Bridge Building**\n`;
    response += `- Get relevant certifications or training\n`;
    response += `- Take on projects that build new skills\n`;
    response += `- Volunteer or freelance in the new area\n`;
    response += `- Create a portfolio of relevant work\n\n`;
    response += `**3. Story Crafting**\n`;
    response += `- Develop a compelling narrative for why you're transitioning\n`;
    response += `- Frame your background as an asset, not a detour\n`;
    response += `- Practice your transition story\n\n`;
    response += `**4. Strategic Job Search**\n`;
    response += `- Target "bridge" roles that value your background\n`;
    response += `- Network heavily in the new field\n`;
    response += `- Consider stepping stones vs. direct moves\n`;
  } else if (transitionType === 'entrepreneurship') {
    response += `**Transition to Entrepreneurship:**\n\n`;
    response += `**Before you leap:**\n`;
    response += `- Validate your idea with potential customers\n`;
    response += `- Build runway (6-12 months expenses ideally)\n`;
    response += `- Start building on the side if possible\n`;
    response += `- Understand your risk tolerance\n\n`;
    response += `**Key questions:**\n`;
    response += `- What problem are you solving?\n`;
    response += `- Who will pay for this solution?\n`;
    response += `- Can you start small to test?\n`;
    response += `- What's your minimum viable approach?\n`;
  } else if (transitionType === 'return-to-workforce') {
    response += `**Returning to the Workforce:**\n\n`;
    response += `**Address the gap proactively:**\n`;
    response += `- Be confident, not apologetic about your time away\n`;
    response += `- Highlight skills maintained or developed\n`;
    response += `- Consider returnship programs designed for career re-entry\n\n`;
    response += `**Refresh your skills:**\n`;
    response += `- Update certifications if relevant\n`;
    response += `- Take courses to get current\n`;
    response += `- Volunteer or freelance to rebuild recent experience\n\n`;
    response += `**Leverage your network:**\n`;
    response += `- Former colleagues may be your best path back\n`;
    response += `- Be clear about what you're looking for\n`;
  } else if (transitionType === 'downshift') {
    response += `**Downshifting Your Career:**\n\n`;
    response += `Choosing less intensity is valid. It's not failure.\n\n`;
    response += `**Consider:**\n`;
    response += `- What are you optimizing for now?\n`;
    response += `- Financial implications and planning\n`;
    response += `- How to position this to employers\n`;
    response += `- Part-time, consulting, or flexible options\n\n`;
    response += `**Reframe:**\n`;
    response += `- "Stepping back" → "Optimizing for [priority]"\n`;
    response += `- Career success isn't one direction\n`;
  }

  response += `\n---\n\nWhat aspect of your transition would you like to explore more deeply?`;

  return response;
}
