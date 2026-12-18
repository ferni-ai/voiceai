/**
 * Job search strategy, interview practice, and salary negotiation formatters.
 */

import { INTERVIEW_QUESTIONS, SALARY_NEGOTIATION_TIPS } from './career-wisdom-data.js';

export function formatJobSearchStrategy(
  currentStatus: string,
  urgency: string,
  challenge?: string
): string {
  let response = `**Job Search Strategy**\n\n`;
  response += `Status: ${currentStatus} | Urgency: ${urgency}\n\n`;

  if (challenge === 'not-getting-interviews') {
    response += `**Not Getting Interviews? Focus on:**\n\n`;
    response += `1. **Resume optimization**\n`;
    response += `   - Is it ATS-friendly (applicant tracking systems)?\n`;
    response += `   - Does it highlight achievements, not just duties?\n`;
    response += `   - Is it customized for each application?\n\n`;
    response += `2. **Application quality over quantity**\n`;
    response += `   - Tailor cover letters to each role\n`;
    response += `   - Use keywords from the job description\n`;
    response += `   - Follow application instructions exactly\n\n`;
    response += `3. **Network activation**\n`;
    response += `   - Employee referrals dramatically increase interview rates\n`;
    response += `   - Reach out to connections at target companies\n`;
    response += `   - Inform your network you're looking\n\n`;
  } else if (challenge === 'not-getting-offers') {
    response += `**Getting Interviews But Not Offers? Focus on:**\n\n`;
    response += `1. **Interview performance**\n`;
    response += `   - Are you preparing thoroughly for each interview?\n`;
    response += `   - Practice common questions out loud\n`;
    response += `   - Have strong STAR stories ready\n\n`;
    response += `2. **Ask for feedback**\n`;
    response += `   - Request feedback after rejections\n`;
    response += `   - Look for patterns across interviews\n\n`;
    response += `3. **Cultural fit**\n`;
    response += `   - Are you targeting companies aligned with your values?\n`;
    response += `   - Are you being authentic in interviews?\n\n`;
  } else if (challenge === 'changing-fields') {
    response += `**Changing Fields Strategy:**\n\n`;
    response += `1. **Bridge the gap**\n`;
    response += `   - Identify transferable skills\n`;
    response += `   - Consider stepping stone roles\n`;
    response += `   - Get relevant certifications or training\n\n`;
    response += `2. **Build credibility**\n`;
    response += `   - Projects, freelance work, volunteering in new field\n`;
    response += `   - Create a portfolio if applicable\n`;
    response += `   - Write about your new field\n\n`;
    response += `3. **Network intensively**\n`;
    response += `   - Informational interviews with people in target field\n`;
    response += `   - Join relevant communities and associations\n`;
    response += `   - Find mentors who have made similar transitions\n\n`;
  } else {
    response += `**General Job Search Strategy:**\n\n`;
    response += `**1. Prepare Your Foundation**\n`;
    response += `- Updated resume with achievements\n`;
    response += `- LinkedIn profile optimization\n`;
    response += `- Clear elevator pitch\n`;
    response += `- List of target companies\n\n`;
    response += `**2. Multi-Channel Approach**\n`;
    response += `- Job boards (LinkedIn, Indeed, specialized)\n`;
    response += `- Company career pages directly\n`;
    response += `- Recruiters and staffing agencies\n`;
    response += `- Networking (most effective!)\n\n`;
    response += `**3. Stay Organized**\n`;
    response += `- Track every application\n`;
    response += `- Set follow-up reminders\n`;
    response += `- Prepare before every interview\n`;
    response += `- Send thank-you notes\n\n`;
  }

  if (urgency === 'urgent') {
    response += `---\n\n**Given your urgency:**\n`;
    response += `- Apply more broadly initially, then narrow\n`;
    response += `- Consider contract or temp roles as a bridge\n`;
    response += `- Activate your network immediately\n`;
    response += `- Apply for unemployment if eligible`;
  }

  response += `\n\nWhat aspect would you like to dive deeper into?`;

  return response;
}

export function formatPracticeInterview(
  interviewType: string,
  role: string | undefined,
  mode: string,
  previousAnswer?: string
): string {
  if (mode === 'feedback' && previousAnswer) {
    let response = `**Feedback on Your Answer:**\n\n`;
    response += `Your answer: "${previousAnswer.substring(0, 200)}..."\n\n`;
    response += `**What worked:**\n`;
    response += `- You provided a response (showing up is step one!)\n\n`;
    response += `**To strengthen it, consider:**\n\n`;
    response += `**STAR Format Check:**\n`;
    response += `- **Situation:** Did you set the context clearly?\n`;
    response += `- **Task:** Did you explain your specific responsibility?\n`;
    response += `- **Action:** Did you describe what YOU did (not the team)?\n`;
    response += `- **Result:** Did you quantify the outcome if possible?\n\n`;
    response += `**Other tips:**\n`;
    response += `- Keep it concise (2-3 minutes max)\n`;
    response += `- Focus on the most impressive parts\n`;
    response += `- End with what you learned or would do differently\n\n`;
    response += `Would you like to try again or practice a different question?`;
    return response;
  }

  const questions =
    INTERVIEW_QUESTIONS[
      interviewType === 'behavioral'
        ? 'behavioral'
        : interviewType === 'culture-fit'
          ? 'culture_fit'
          : 'technical'
    ];
  const randomQ = questions[Math.floor(Math.random() * questions.length)];

  let response = `**Interview Practice: ${interviewType}**\n\n`;
  if (role) response += `Role: ${role}\n\n`;
  response += `---\n\n`;
  response += `**Question:**\n`;
  response += `"${randomQ.question}"\n\n`;
  response += `---\n\n`;
  response += `_Hint: ${randomQ.hint}_\n\n`;
  response += `Take a moment to think, then share your answer. I'll give you feedback.\n\n`;
  response += `Remember the STAR format:\n`;
  response += `- **S**ituation: Set the scene\n`;
  response += `- **T**ask: Your responsibility\n`;
  response += `- **A**ction: What you did\n`;
  response += `- **R**esult: The outcome`;
  return response;
}

export function formatPrepareSTARStories(storyType: string, roughIdea?: string): string {
  let response = `**Developing Your ${storyType.charAt(0).toUpperCase() + storyType.slice(1)} Story**\n\n`;

  const prompts: Record<string, string> = {
    leadership:
      'Think of a time you led others - formally or informally. This could be leading a project, mentoring someone, or rallying a team around a goal.',
    challenge:
      'Recall a significant professional challenge you faced. What obstacle seemed difficult or impossible?',
    conflict:
      'Think of a time you navigated disagreement or conflict with a colleague. How did you handle it?',
    failure:
      'Remember a time you failed or made a significant mistake. What happened and what did you learn?',
    achievement:
      "What's your proudest professional accomplishment? What did you achieve that had real impact?",
    teamwork:
      'Think of a successful team effort where your contribution was important. What was your role?',
    influence: "When did you persuade someone or change someone's mind? What was your approach?",
    initiative:
      'When did you go beyond your job description or see something that needed doing and do it?',
  };

  response += `${prompts[storyType]}\n\n`;

  if (roughIdea) {
    response += `Your idea: "${roughIdea}"\n\n`;
    response += `Let's develop this using STAR:\n\n`;
  }

  response += `**S - Situation** (15-20 seconds)\n`;
  response += `Set the scene briefly:\n`;
  response += `- Where were you working?\n`;
  response += `- What was the context?\n`;
  response += `- Why does this matter?\n\n`;

  response += `**T - Task** (10-15 seconds)\n`;
  response += `Your specific responsibility:\n`;
  response += `- What were YOU accountable for?\n`;
  response += `- What was the goal or expectation?\n\n`;

  response += `**A - Action** (60-90 seconds - THE KEY PART)\n`;
  response += `What YOU did (not the team):\n`;
  response += `- Be specific about your actions\n`;
  response += `- Explain your reasoning\n`;
  response += `- Show your skills and judgment\n\n`;

  response += `**R - Result** (15-20 seconds)\n`;
  response += `The outcome:\n`;
  response += `- Quantify if possible (%, $, time saved)\n`;
  response += `- What changed because of your actions?\n`;
  response += `- What did you learn?\n\n`;

  response += `---\n\n`;
  response += `Would you like to walk through your story with me? Share each part and I'll help you strengthen it.`;

  return response;
}

export function formatResearchSalary(
  role?: string,
  location?: string,
  yearsExperience?: number,
  currentSalary?: number
): string {
  let response = `**Salary Research Guide**\n\n`;

  if (role) response += `Role: ${role}\n`;
  if (location) response += `Location: ${location}\n`;
  if (yearsExperience) response += `Experience: ${yearsExperience} years\n`;
  response += `\n`;

  response += `**Research Resources:**\n\n`;
  response += `📊 **Data Sources:**\n`;
  response += `- Glassdoor (glassdoor.com) - Company-specific data\n`;
  response += `- Levels.fyi - Tech industry compensation\n`;
  response += `- LinkedIn Salary - Based on member data\n`;
  response += `- Payscale - General salary data\n`;
  response += `- Bureau of Labor Statistics - Government data\n\n`;

  response += `📋 **What to research:**\n`;
  response += `- Base salary range for your exact title\n`;
  response += `- Total compensation (base + bonus + equity)\n`;
  response += `- Benefits value (healthcare, retirement match)\n`;
  response += `- Geographic adjustment (cost of living)\n`;
  response += `- Company size and stage (startup vs. established)\n\n`;

  response += `**Building Your Range:**\n\n`;
  response += `1. Find the typical range for your role/location/experience\n`;
  response += `2. Your target should be 75th percentile or higher\n`;
  response += `3. Have three numbers ready:\n`;
  response += `   - **Walk-away number** (minimum acceptable)\n`;
  response += `   - **Target number** (what you'd be happy with)\n`;
  response += `   - **Reach number** (best-case scenario)\n\n`;

  if (currentSalary) {
    response += `---\n\nYour current salary: $${currentSalary.toLocaleString()}\n`;
    response += `A typical increase when changing jobs is 10-20%+.\n`;
    response += `Don't let your current salary anchor the negotiation - focus on market rate for the new role.\n`;
  }

  response += `\n---\n\nWould you like to practice salary negotiation once you have your numbers?`;

  return response;
}

export function formatRolePlayNegotiation(
  scenario: string,
  theirOffer?: number,
  theirTarget?: number
): string {
  if (scenario === 'tips-only') {
    let response = `**Salary Negotiation Tips**\n\n`;
    SALARY_NEGOTIATION_TIPS.forEach((tip, i) => {
      response += `${i + 1}. ${tip}\n`;
    });
    response += `\n---\n\nWould you like to practice a specific scenario?`;
    return response;
  }

  if (scenario === 'initial-offer') {
    let response = `**Scenario: You've Received an Initial Offer**\n\n`;
    if (theirOffer) {
      response += `The offer: $${theirOffer.toLocaleString()}\n`;
      if (theirTarget) response += `Your target: $${theirTarget.toLocaleString()}\n`;
    }
    response += `\n---\n\n`;
    response += `**Step 1: Express Enthusiasm**\n`;
    response += `"I'm really excited about this opportunity. I've enjoyed learning about the team and I can see myself making a real impact here."\n\n`;
    response += `**Step 2: Ask for Time**\n`;
    response += `"I'd like to take a couple of days to review the full offer. When do you need a decision by?"\n\n`;
    response += `**Step 3: Counter (after reviewing)**\n`;
    response += `"I'm very interested in this role. Based on my research and experience, I was targeting [your number]. Is there flexibility in the base salary?"\n\n`;
    response += `**Key points:**\n`;
    response += `- ALWAYS negotiate. Most offers have room.\n`;
    response += `- Express enthusiasm AND ask for more. Both are true.\n`;
    response += `- Counter 10-20% above the offer (or to your researched target)\n`;
    response += `- If base is firm, negotiate bonus, equity, start date, vacation, etc.\n\n`;
    response += `Would you like to practice what you'd say?`;
    return response;
  }

  if (scenario === 'counter-offer') {
    let response = `**Scenario: Responding to Their Counter**\n\n`;
    response += `They've come back with a number. Now what?\n\n`;
    response += `**Options:**\n\n`;
    response += `**1. Accept with enthusiasm** (if it meets your target)\n`;
    response += `"I appreciate you working with me on this. I'm excited to accept and join the team."\n\n`;
    response += `**2. One more push** (if close but not quite)\n`;
    response += `"I appreciate you moving. To make this work, I'd need [specific number]. Can we meet there?"\n\n`;
    response += `**3. Negotiate non-salary** (if base is firm)\n`;
    response += `"If the base is firm, would you be able to [signing bonus / extra vacation / earlier review / work from home]?"\n\n`;
    response += `**4. Walk away** (if below your minimum)\n`;
    response += `"I really appreciate the offer, but I won't be able to make the economics work. I hope we can work together in the future."\n\n`;
    response += `What situation are you facing?`;
    return response;
  }

  let response = `**Negotiation Practice**\n\n`;
  response += `Let me play the hiring manager. Share your situation and we'll practice the conversation.\n\n`;
  response += `What would you like to practice?`;
  return response;
}
