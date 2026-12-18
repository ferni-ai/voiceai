/**
 * Career assessment and job search response formatters.
 */

export function formatCareerSatisfaction(
  currentRole?: string,
  yearsInRole?: number,
  specificConcern?: string
): string {
  let response = `**Career Satisfaction Assessment**\n\n`;

  if (currentRole) {
    response += `Current role: ${currentRole}`;
    if (yearsInRole) response += ` (${yearsInRole} years)`;
    response += `\n\n`;
  }

  response += `Let's look at different dimensions of career satisfaction:\n\n`;

  response += `**1. Work Itself**\n`;
  response += `- Do you find your day-to-day work interesting?\n`;
  response += `- Does it use your strengths?\n`;
  response += `- Does it challenge you appropriately?\n\n`;

  response += `**2. Growth & Learning**\n`;
  response += `- Are you learning and developing?\n`;
  response += `- Is there a path forward (or do you feel stuck)?\n`;
  response += `- Are you building skills that matter for your future?\n\n`;

  response += `**3. Compensation & Recognition**\n`;
  response += `- Do you feel fairly compensated?\n`;
  response += `- Is your work recognized and valued?\n`;
  response += `- Are there opportunities for advancement?\n\n`;

  response += `**4. Culture & People**\n`;
  response += `- Do you respect your manager and colleagues?\n`;
  response += `- Is the culture aligned with your values?\n`;
  response += `- Do you feel you belong?\n\n`;

  response += `**5. Work-Life Integration**\n`;
  response += `- Is the workload sustainable?\n`;
  response += `- Do you have flexibility when needed?\n`;
  response += `- Does work support or detract from your life outside work?\n\n`;

  response += `**6. Meaning & Purpose**\n`;
  response += `- Does your work feel meaningful?\n`;
  response += `- Are you proud of what you do?\n`;
  response += `- Does it align with your values?\n\n`;

  if (specificConcern) {
    response += `---\n\nYou mentioned: "${specificConcern}"\n`;
    response += `Let's explore that. What specifically feels off about this area?`;
  } else {
    response += `---\n\nWhich of these dimensions feels most important to address? Or would you like to rate your satisfaction in each area?`;
  }

  return response;
}

export function formatClarifyCareerGoals(
  timeHorizon: '1-year' | '3-year' | '5-year' | '10-year' | 'unsure',
  clarity: 'no-idea' | 'vague' | 'somewhat-clear' | 'clear',
  values?: string[]
): string {
  let response = `**Clarifying Your Career Goals**\n\n`;

  if (clarity === 'no-idea' || clarity === 'vague') {
    response += `Not having clear career goals is more common than you might think. Let's explore.\n\n`;
    response += `**Start with what you know:**\n\n`;
    response += `1. **What do you enjoy doing?** Not what you think you should enjoy - what actually energizes you?\n\n`;
    response += `2. **What are you naturally good at?** What do people come to you for?\n\n`;
    response += `3. **What matters to you?** Money? Impact? Flexibility? Autonomy? Recognition?\n\n`;
    response += `4. **What would you regret NOT doing?** Career paths you're curious about?\n\n`;
    response += `5. **What do you want your life to look like?** Career is one piece - what life do you want it to support?\n\n`;
  } else {
    response += `You have some sense of direction. Let's sharpen it.\n\n`;
  }

  if (values && values.length > 0) {
    response += `**Your stated values:** ${values.join(', ')}\n\n`;
    response += `These values should guide your goals. A goal that conflicts with your values won't be sustainable.\n\n`;
  }

  response += `**Goal-Setting Framework:**\n\n`;

  if (timeHorizon === '1-year') {
    response += `In 1 year, you can:\n`;
    response += `- Develop a new skill\n`;
    response += `- Build key relationships\n`;
    response += `- Achieve a promotion or role change\n`;
    response += `- Increase compensation\n`;
    response += `- Improve work-life balance\n\n`;
    response += `What would make the biggest difference in the next year?`;
  } else if (timeHorizon === '3-year' || timeHorizon === '5-year') {
    response += `In ${timeHorizon}, you can:\n`;
    response += `- Make a significant career pivot\n`;
    response += `- Achieve a leadership role\n`;
    response += `- Build expertise in a new area\n`;
    response += `- Start something of your own\n`;
    response += `- Create a completely different lifestyle\n\n`;
    response += `Where do you want to be?`;
  } else {
    response += `Long-term vision questions:\n`;
    response += `- What would you want to be known for?\n`;
    response += `- What would make you proud looking back?\n`;
    response += `- What impact do you want to have?\n`;
    response += `- What lifestyle do you want your career to enable?`;
  }

  return response;
}

export function formatExploreGrowthAreas(
  currentRole?: string,
  targetRole?: string,
  currentSkills?: string[]
): string {
  let response = `**Growth Exploration**\n\n`;

  if (currentRole && targetRole) {
    response += `Current: ${currentRole} → Target: ${targetRole}\n\n`;
  }

  response += `**Areas to explore for your growth:**\n\n`;

  response += `**1. Technical Skills**\n`;
  response += `- What technical abilities does your target role require?\n`;
  response += `- Which of these do you already have? Which need development?\n`;
  response += `- Are there certifications that would help?\n\n`;

  response += `**2. Leadership & Management Skills**\n`;
  response += `- Does your target involve leading people or projects?\n`;
  response += `- Can you demonstrate experience managing, mentoring, or leading?\n`;
  response += `- Do you have experience with budgets, strategy, cross-functional work?\n\n`;

  response += `**3. Communication Skills**\n`;
  response += `- Written communication (reports, proposals, emails)\n`;
  response += `- Presentation and public speaking\n`;
  response += `- Influencing and persuasion\n`;
  response += `- Executive presence\n\n`;

  response += `**4. Domain Knowledge**\n`;
  response += `- What industry or functional knowledge is required?\n`;
  response += `- Are there gaps in your understanding of the business?\n\n`;

  response += `**5. Network & Relationships**\n`;
  response += `- Do you know people in your target area?\n`;
  response += `- Do you have sponsors and advocates?\n`;
  response += `- Is your network strong enough to support a transition?\n\n`;

  if (currentSkills && currentSkills.length > 0) {
    response += `---\n\n**Your current skills:** ${currentSkills.join(', ')}\n\n`;
    response += `Looking at your target, what skills are you missing?`;
  } else {
    response += `---\n\nWhat skills do you think you need to develop? Or would you like help researching what your target role typically requires?`;
  }

  return response;
}

export function formatTrackJobApplication(
  action: 'add' | 'update' | 'review' | 'stats',
  company?: string,
  role?: string,
  status?: string,
  notes?: string
): string {
  if (action === 'add') {
    let response = `**Application Logged** ✅\n\n`;
    response += `**Company:** ${company || 'Not specified'}\n`;
    response += `**Role:** ${role || 'Not specified'}\n`;
    response += `**Status:** ${status || 'applied'}\n`;
    if (notes) response += `**Notes:** ${notes}\n`;
    response += `\n---\n\n`;
    response += `**Next steps to consider:**\n`;
    response += `- Set a follow-up reminder for 1-2 weeks if no response\n`;
    response += `- Research the company more deeply for interviews\n`;
    response += `- Connect with current employees on LinkedIn\n\n`;
    response += `Good luck! Would you like to prepare for a potential interview?`;
    return response;
  }

  if (action === 'update') {
    let response = `**Application Updated**\n\n`;
    if (company) response += `**Company:** ${company}\n`;
    if (status) response += `**New Status:** ${status}\n`;
    if (notes) response += `**Notes:** ${notes}\n`;

    if (status === 'interview-scheduled' || status === 'phone-screen') {
      response += `\n---\n\n`;
      response += `🎉 Great news! Would you like to:\n`;
      response += `- Practice interview questions?\n`;
      response += `- Research the company together?\n`;
      response += `- Prepare your STAR stories?\n`;
    } else if (status === 'offer') {
      response += `\n---\n\n`;
      response += `🎉 Congratulations on the offer! Would you like help:\n`;
      response += `- Evaluating the offer?\n`;
      response += `- Preparing for negotiation?\n`;
    } else if (status === 'rejected') {
      response += `\n---\n\n`;
      response += `Rejection is disappointing, but it's part of the process. Every "no" brings you closer to the right "yes."\n\n`;
      response += `Consider:\n`;
      response += `- Asking for feedback if appropriate\n`;
      response += `- Reflecting on what you could improve\n`;
      response += `- Keeping the door open for future opportunities\n`;
    }
    return response;
  }

  if (action === 'review') {
    let response = `**Application Review**\n\n`;
    response += `I'd be happy to review your applications. What would you like to know?\n\n`;
    response += `- Status of a specific application?\n`;
    response += `- Applications needing follow-up?\n`;
    response += `- Overall application statistics?\n`;
    return response;
  }

  let response = `**Job Search Statistics**\n\n`;
  response += `Let me help you track your progress.\n\n`;
  response += `**Typical job search metrics:**\n`;
  response += `- Applications to interviews: ~10-20%\n`;
  response += `- Interviews to offers: ~10-25%\n`;
  response += `- This means ~40-100 applications for an offer (varies by field)\n\n`;
  response += `Job searching is a numbers game, but quality matters too. Are you customizing applications or applying broadly?`;
  return response;
}
