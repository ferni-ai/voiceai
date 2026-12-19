/**
 * Real-time conversation pacing score, dropped-call session recovery, and
 * human-like graceful error responses for Conversation Quality.
 *
 * @module intelligence/tracking/conversation-quality/pacing-and-recovery
 */

export interface ConversationPacingScore {
  overallScore: number;
  factors: {
    engagement: number;
    depth: number;
    rapport: number;
    progress: number;
  };
  assessment: 'excellent' | 'good' | 'okay' | 'needs_attention' | 'struggling';
  suggestions: string[];
}

export interface SessionRecoveryState {
  wasDisconnected: boolean;
  disconnectedAt: Date | null;
  lastTopic: string | null;
  lastUserMessage: string | null;
  recoveryGreeting: string;
}

export interface GracefulError {
  userMessage: string;
  internalError: string;
  recoverable: boolean;
}

const PERSONAL_TOPIC_SET = new Set(['family', 'fear', 'dreams', 'regret', 'loss', 'hope', 'love']);

const RECOVERY_GREETINGS: readonly string[] = [
  'Oh! We got cut off. <break time="200ms"/>Sorry about that. Where were we?',
  'Hey, I think we lost connection there. <break time="150ms"/>You still with me?',
  'Well, technology. <break time="200ms"/>I\'m back. What were you saying?',
  'Sorry about that—something happened with the connection. <break time="200ms"/>I\'m here now.',
];

const ERROR_RESPONSES: Record<string, { messages: string[]; recoverable: boolean }> = {
  api_timeout: {
    messages: [
      'Hmm, I\'m having a little trouble looking that up. <break time="200ms"/>Give me a second.',
      'The information isn\'t coming through right now. <break time="200ms"/>Let me try something else.',
      'Technology, you know? <break time="200ms"/>Can\'t get that data right now. But let me share what I know.',
    ],
    recoverable: true,
  },
  market_data: {
    messages: [
      "I can't get the live numbers right now, but you know—don't obsess over daily prices anyway.",
      "The market data isn't loading. <break time=\"200ms\"/>But here's what matters more than today's prices.",
      'Having trouble with the stock data. <break time="200ms"/>Want to talk about your strategy instead?',
    ],
    recoverable: true,
  },
  memory_error: {
    messages: [
      'My memory is being a little fuzzy. <break time="200ms"/>Can you remind me what we were discussing?',
      'I\'m having trouble recalling. <break time="200ms"/>Old age, you know. What was the question?',
      "Something's not connecting right. <break time=\"200ms\"/>Let's start fresh—what's on your mind?",
    ],
    recoverable: true,
  },
  calculation_error: {
    messages: [
      'Let me recalculate that. <break time="300ms"/>Actually, rough numbers: here\'s what I think.',
      "The math isn't cooperating. <break time=\"200ms\"/>But ballpark, here's how I'd think about it.",
      'Numbers are being stubborn today. <break time="200ms"/>Let me give you the principle instead.',
    ],
    recoverable: true,
  },
  general: {
    messages: [
      'Something\'s not quite working. <break time="200ms"/>But let\'s keep talking—what else is on your mind?',
      'Hit a little snag there. <break time="200ms"/>Anyway, where were we?',
      'Well, that didn\'t work. <break time="200ms"/>Let me try a different approach.',
    ],
    recoverable: true,
  },
  critical: {
    messages: [
      'I\'m really struggling here. <break time="300ms"/>Would you mind if we tried again in a moment?',
      'Something\'s wrong on my end. <break time="200ms"/>I want to help but I need a fresh start.',
    ],
    recoverable: false,
  },
};

function scoreEngagement(
  userMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
  suggestions: string[]
): number {
  if (userMessages.length < 3) return 50;
  const avgLength =
    userMessages.reduce((sum, m) => sum + m.content.length, 0) / userMessages.length;

  let engagement = 50;
  if (avgLength > 100) engagement = 85;
  else if (avgLength > 50) engagement = 70;
  else if (avgLength < 20) {
    engagement = 30;
    suggestions.push('User giving short responses - try asking an open-ended question');
  }

  const questionCount = userMessages.filter((m) => m.content.includes('?')).length;
  return engagement + questionCount * 5;
}

function scoreDepth(topicsDiscussed: string[], emotionalMoments: number): number {
  let depth = Math.min(100, 40 + topicsDiscussed.length * 10);
  if (emotionalMoments > 0) depth += emotionalMoments * 10;
  if (topicsDiscussed.some((t) => PERSONAL_TOPIC_SET.has(t.toLowerCase()))) {
    depth = Math.min(100, depth + 20);
  }
  return depth;
}

function scoreRapport(turnCount: number, fullConvo: string): number {
  if (turnCount < 5) return 50;
  let rapport = 60;
  if (turnCount > 15) rapport += 15;
  if (turnCount > 25) rapport += 10;
  if (/\b(thanks|appreciate|helpful|glad|enjoy)\b/i.test(fullConvo)) rapport += 15;
  return rapport;
}

function classifyPacingAssessment(
  overallScore: number,
  suggestions: string[]
): ConversationPacingScore['assessment'] {
  if (overallScore >= 80) return 'excellent';
  if (overallScore >= 65) return 'good';
  if (overallScore >= 50) return 'okay';
  if (overallScore >= 35) {
    suggestions.push('Try to re-engage - ask about them personally');
    return 'needs_attention';
  }
  suggestions.push('Consider offering to wrap up or change approach');
  return 'struggling';
}

/**
 * Calculate real-time conversation quality score.
 */
export function calculatePacingScore(
  recentMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
  turnCount: number,
  topicsDiscussed: string[],
  emotionalMoments: number,
  goalsReached: number
): ConversationPacingScore {
  const suggestions: string[] = [];
  const userMessages = recentMessages.filter((m) => m.role === 'user');
  const fullConvo = userMessages.map((m) => m.content).join(' ');

  const engagement = scoreEngagement(userMessages, suggestions);
  const depth = scoreDepth(topicsDiscussed, emotionalMoments);
  const rapport = scoreRapport(turnCount, fullConvo);

  let progress = 40 + goalsReached * 15;
  if (/\b(decided|will do|going to|plan to|makes sense)\b/i.test(fullConvo)) {
    progress += 20;
  }
  if (progress < 40 && turnCount > 15) {
    suggestions.push(
      'Conversation feels unfocused - consider summarizing or asking about next steps'
    );
  }

  const factors = { engagement, depth, rapport, progress };
  const overallScore = Math.round(
    engagement * 0.3 + depth * 0.25 + rapport * 0.25 + progress * 0.2
  );
  const assessment = classifyPacingAssessment(overallScore, suggestions);

  return { overallScore, factors, assessment, suggestions };
}

function generateRecoveryGreeting(lastTopic: string | null): string {
  let greeting = RECOVERY_GREETINGS[Math.floor(Math.random() * RECOVERY_GREETINGS.length)];
  if (lastTopic !== null && lastTopic !== '') {
    greeting += ` I think we were talking about ${lastTopic}?`;
  }
  return greeting;
}

/**
 * Generate session recovery state for dropped calls.
 */
export function createSessionRecoveryState(
  lastTopic: string | null,
  lastUserMessage: string | null
): SessionRecoveryState {
  return {
    wasDisconnected: true,
    disconnectedAt: new Date(),
    lastTopic,
    lastUserMessage,
    recoveryGreeting: generateRecoveryGreeting(lastTopic),
  };
}

/**
 * Check if session should attempt recovery.
 */
export function shouldAttemptRecovery(
  disconnectedAt: Date | null,
  maxRecoveryMinutes = 5
): boolean {
  if (!disconnectedAt) return false;
  const minutesSince = (Date.now() - disconnectedAt.getTime()) / (1000 * 60);
  return minutesSince <= maxRecoveryMinutes;
}

/**
 * Generate a human-like error response.
 */
export function getGracefulErrorResponse(errorType: string, context?: string): GracefulError {
  const errorConfig = ERROR_RESPONSES[errorType] ?? ERROR_RESPONSES.general;
  const message = errorConfig.messages[Math.floor(Math.random() * errorConfig.messages.length)];

  return {
    userMessage: message,
    internalError: `${errorType}: ${context ?? 'Unknown'}`,
    recoverable: errorConfig.recoverable,
  };
}
