/**
 * Message & Communication Pattern Analyzers
 *
 * Pure heuristics for analyzing incoming messages, generating structured
 * draft replies, reviewing outgoing drafts, and spotting communication patterns.
 *
 * @module tools/domains/communication/coaching/message-analysis
 */

export interface IncomingAnalysis {
  senderTone: string;
  likelyIntent: string;
  urgency: string;
  keyPoints: string[];
  subtext: string | null;
  recommendedResponseTone: string;
  responsePriority: string;
  mustAddress: string[];
}

function detectIncomingTone(lower: string): string {
  if (lower.includes('urgent') || lower.includes('asap') || lower.includes('immediately')) {
    return 'Urgent/Pressing';
  }
  if (
    lower.includes('disappointed') ||
    lower.includes('concerned') ||
    lower.includes('frustrated')
  ) {
    return 'Concerned/Frustrated';
  }
  if (lower.includes('thank') || lower.includes('appreciate') || lower.includes('grateful')) {
    return 'Appreciative/Warm';
  }
  if (
    lower.includes('!') &&
    (lower.includes('great') || lower.includes('excited') || lower.includes('love'))
  ) {
    return 'Enthusiastic/Positive';
  }
  if (lower.includes('unfortunately') || lower.includes('regret') || lower.includes('unable')) {
    return 'Apologetic/Delivering bad news';
  }
  return 'Neutral/Professional';
}

function detectIncomingSubtext(lower: string): string | null {
  let subtext: string | null = null;
  if (lower.includes('just checking') || lower.includes('wanted to follow up')) {
    subtext = 'They may be frustrated about lack of response—consider acknowledging the delay.';
  }
  if (lower.includes('when you get a chance') && lower.includes('?')) {
    subtext =
      "Despite the soft language, they likely need this soon. Don't let the softness fool you.";
  }
  if (lower.includes("i understand you're busy")) {
    subtext = "They're being polite, but this likely matters to them. Prioritize accordingly.";
  }
  return subtext;
}

export function analyzeIncomingContent(message: string): IncomingAnalysis {
  const lower = message.toLowerCase();
  const keyPoints: string[] = [];
  const mustAddress: string[] = [];

  const senderTone = detectIncomingTone(lower);

  let likelyIntent = 'Information sharing';
  if (
    lower.includes('?') ||
    lower.includes('could you') ||
    lower.includes('can you') ||
    lower.includes('would you')
  ) {
    likelyIntent = 'Request/Asking for something';
    mustAddress.push('Their request');
  }
  if (lower.includes('let me know') || lower.includes('thoughts') || lower.includes('feedback')) {
    likelyIntent = 'Seeking input/feedback';
    mustAddress.push('Provide your perspective');
  }
  if (
    lower.includes('following up') ||
    lower.includes('checking in') ||
    lower.includes('any update')
  ) {
    likelyIntent = 'Following up on something';
    mustAddress.push('Status update');
  }
  if (lower.includes('concern') || lower.includes('issue') || lower.includes('problem')) {
    likelyIntent = 'Raising a concern';
    mustAddress.push('Acknowledge the concern');
  }

  let urgency = 'Normal';
  if (
    lower.includes('urgent') ||
    lower.includes('asap') ||
    lower.includes('today') ||
    lower.includes('immediately')
  ) {
    urgency = 'High';
  } else if (
    lower.includes('when you get a chance') ||
    lower.includes('no rush') ||
    lower.includes('whenever')
  ) {
    urgency = 'Low';
  }

  const sentences = message.split(/[.!?]+/).filter((s) => s.trim().length > 10);
  for (const sentence of sentences.slice(0, 3)) {
    if (
      sentence.includes('?') ||
      sentence.toLowerCase().includes('please') ||
      sentence.toLowerCase().includes('need')
    ) {
      keyPoints.push(sentence.trim());
    }
  }
  if (keyPoints.length === 0 && sentences.length > 0) {
    keyPoints.push(sentences[0].trim());
  }

  const subtext = detectIncomingSubtext(lower);

  let recommendedResponseTone = 'Professional and clear';
  let responsePriority = 'Normal - respond within 24 hours';

  if (senderTone === 'Concerned/Frustrated') {
    recommendedResponseTone = 'Empathetic and solution-focused';
    responsePriority = 'High - respond same day';
    mustAddress.push('Acknowledge their frustration');
  } else if (senderTone === 'Urgent/Pressing') {
    recommendedResponseTone = 'Direct and efficient';
    responsePriority = 'Urgent - respond ASAP';
  } else if (senderTone === 'Appreciative/Warm') {
    recommendedResponseTone = 'Warm and gracious';
  }

  if (mustAddress.length === 0) {
    mustAddress.push('Acknowledge receipt');
    mustAddress.push('Provide relevant information');
  }

  return {
    senderTone,
    likelyIntent,
    urgency,
    keyPoints,
    subtext,
    recommendedResponseTone,
    responsePriority,
    mustAddress,
  };
}

export function generateResponseToMessage(
  _incoming: string,
  sender: string,
  _userGoal: string,
  analysis: IncomingAnalysis
): string {
  const senderName = sender.split(' ')[0];

  let response = `Hi ${senderName},\n\n`;

  if (analysis.senderTone === 'Concerned/Frustrated') {
    response += `Thank you for bringing this to my attention. I understand your concern.\n\n`;
  } else if (analysis.senderTone === 'Appreciative/Warm') {
    response += `Thank you so much for your kind words!\n\n`;
  } else if (analysis.likelyIntent === 'Following up on something') {
    response += `Thanks for following up on this.\n\n`;
  } else {
    response += `Thanks for reaching out.\n\n`;
  }

  response += `[Address their main point: ${analysis.keyPoints[0] || 'their message'}]\n\n`;

  if (analysis.likelyIntent.includes('Request')) {
    response += `[Your response to their request]\n\n`;
  } else if (analysis.likelyIntent.includes('feedback')) {
    response += `Here's my perspective: [Your thoughts]\n\n`;
  }

  if (analysis.urgency === 'High') {
    response += `Let me know if you need anything else—I'm on it.`;
  } else {
    response += `Let me know if you have any questions.`;
  }

  response += `\n\nBest,\n[Your name]`;

  return response;
}

export function analyzePatterns(messages: string): {
  observed: string[];
  strengths: string[];
  growthAreas: string[];
  recommendations: string[];
  exercise: string;
} {
  const lower = messages.toLowerCase();
  const observed: string[] = [];
  const strengths: string[] = [];
  const growthAreas: string[] = [];
  const recommendations: string[] = [];

  const hedgeCount = (lower.match(/just|maybe|kind of|sort of|i think|i feel like/g) || []).length;
  if (hedgeCount > 3) {
    observed.push(`High use of hedging language (${hedgeCount} instances)`);
    growthAreas.push('Reducing unnecessary hedging to project more confidence');
    recommendations.push("Replace 'I think' with 'I believe' or just state your point directly");
  } else if (hedgeCount === 0) {
    strengths.push('Confident, direct language');
  }

  const sorryCount = (lower.match(/sorry|apologize/g) || []).length;
  if (sorryCount > 2) {
    observed.push(`Frequent apologizing (${sorryCount} instances)`);
    growthAreas.push('Reserving apologies for when you actually did something wrong');
    recommendations.push("Replace 'Sorry for the delay' with 'Thanks for your patience'");
  }

  const questionCount = (messages.match(/\?/g) || []).length;
  if (questionCount > 0) {
    strengths.push('Clear questions and calls to action');
  } else {
    observed.push('No clear questions or calls to action');
    growthAreas.push('Ending messages with specific questions or next steps');
    recommendations.push('Every message should end with a clear ask or next step');
  }

  const avgLength = messages.length / Math.max((messages.match(/\n\n/g) || []).length, 1);
  if (avgLength > 500) {
    observed.push('Tendency toward longer messages');
    growthAreas.push('Brevity - could the same point be made in fewer words?');
    recommendations.push('Try the "three sentence challenge" - can you say it in three sentences?');
  } else if (avgLength < 100) {
    strengths.push('Concise communication');
  }

  if (lower.includes('asap') || lower.includes('soon') || lower.includes('whenever')) {
    observed.push('Vague timing language');
    growthAreas.push("Replacing 'ASAP' and 'soon' with specific dates");
    recommendations.push('Always give specific deadlines: "by Friday at 5pm" instead of "soon"');
  }

  if (observed.length === 0) {
    observed.push('Generally professional communication style');
    strengths.push('Clear and appropriate messaging');
  }

  let exercise =
    'Take your next important email and try removing every hedge word. Read it aloud. Does it still sound like you?';
  if (growthAreas.includes('Brevity')) {
    exercise =
      'Take your last email and cut it in half. What got lost? Probably nothing important.';
  }
  if (sorryCount > 2) {
    exercise =
      "For the next week, notice every time you're about to apologize. Ask: did I actually do something wrong? If not, rephrase.";
  }

  return { observed, strengths, growthAreas, recommendations, exercise };
}
