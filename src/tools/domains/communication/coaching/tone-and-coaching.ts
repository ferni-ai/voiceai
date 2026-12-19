/**
 * Tone Detection, Transformation, Assertiveness & Follow-Up Helpers
 *
 * Pure coaching utilities for tone checks, tone transformations, concern/fear
 * reframing, assertive scripts, and follow-up cadence recommendations.
 *
 * @module tools/domains/communication/coaching/tone-and-coaching
 */

import { applyAssertionFramework } from './draft-generators.js';

export function detectTone(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes('urgent') || lower.includes('immediately') || lower.includes('asap')) {
    return 'Urgent/Pressing';
  }
  if (lower.includes('please') && lower.includes('thank')) {
    return 'Polite and professional';
  }
  if (lower.includes('!') && !lower.includes('urgent')) {
    return 'Friendly and enthusiastic';
  }
  if (lower.includes('disappointed') || lower.includes('concerned')) {
    return 'Serious/Concerned';
  }
  if (lower.includes('sorry') || lower.includes('apologize')) {
    return 'Apologetic';
  }

  return 'Neutral/Professional';
}

export function transformMessage(message: string, targetTone: string): string {
  switch (targetTone) {
    case 'more_direct':
      return message
        .replace(/I was wondering if/gi, '')
        .replace(/Would it be possible to/gi, 'Please')
        .replace(/I think maybe/gi, '')
        .replace(/just/gi, '')
        .trim();

    case 'softer':
      return `I wanted to reach out about this. ${message} I appreciate your time.`;

    case 'more_formal':
      return message
        .replace(/Hey/gi, 'Dear')
        .replace(/Thanks!/gi, 'Thank you for your consideration.')
        .replace(/!/g, '.');

    case 'more_casual':
      return message
        .replace(/Dear/gi, 'Hey')
        .replace(/Thank you for your consideration/gi, 'Thanks!')
        .replace(/\./g, '!');

    case 'warmer':
      return `I hope this finds you well! ${message} Really appreciate you.`;

    case 'more_assertive':
      return message
        .replace(/I think/gi, 'I believe')
        .replace(/maybe/gi, '')
        .replace(/I was hoping/gi, 'I need')
        .replace(/if possible/gi, '');

    default:
      return message;
  }
}

export function addressConcern(_message: string, concern: string): string {
  const lowerConcern = concern.toLowerCase();

  if (lowerConcern.includes('harsh') || lowerConcern.includes('mean')) {
    return "It doesn't read as harsh to me - it's direct, which is respectful. If you're worried, you could add 'I value our relationship' somewhere to signal good intent.";
  }

  if (lowerConcern.includes('weak') || lowerConcern.includes('pushover')) {
    return "It's clear and professional. If you want more strength, remove any 'just' or 'maybe' words and make your ask more specific.";
  }

  if (lowerConcern.includes('long')) {
    return 'Fair point - shorter is usually better. Try cutting the middle paragraph and see if the meaning survives.';
  }

  return 'Trust your instincts here. If something feels off, that feeling is worth exploring. What specifically is bothering you?';
}

export function addressFear(fear: string): string {
  const lowerFear = fear.toLowerCase();

  if (lowerFear.includes('upset') || lowerFear.includes('angry')) {
    return 'Most people respect clear communication more than they resent it. Their momentary discomfort is better than ongoing resentment from unspoken issues.';
  }

  if (lowerFear.includes('fired') || lowerFear.includes('trouble')) {
    return 'Setting reasonable boundaries professionally is not a fireable offense. If it were, that would tell you something important about the environment.';
  }

  if (lowerFear.includes('relationship') || lowerFear.includes('like me')) {
    return 'Healthy relationships can handle honest communication. If being clear damages the relationship, the relationship was already fragile.';
  }

  return 'Fear is natural. But ask yourself: is this fear protecting you from actual harm, or just from discomfort? Discomfort is temporary.';
}

export function generateAssertiveScript(_situation: string, whatUserWants: string): string {
  return applyAssertionFramework({
    acknowledgment: "I understand where you're coming from, and I want to find a solution.",
    statement: `Here's what I need: ${whatUserWants}.`,
    invitation: 'How can we make this work for both of us?',
  });
}

export function generateFollowUpStrategy(
  daysSince: number,
  previousFollowUps: number,
  _urgency: string
): {
  action: string;
  script: string;
  timing: string;
  tip: string;
} {
  if (previousFollowUps === 0 && daysSince >= 2) {
    return {
      action: 'Send first follow-up',
      script:
        "Hi! Wanted to make sure this didn't get buried. Let me know if you need anything from me to move forward.",
      timing: 'Send today',
      tip: "Keep it light - don't assume they're ignoring you.",
    };
  }

  if (previousFollowUps === 1 && daysSince >= 5) {
    return {
      action: 'Send second follow-up',
      script:
        'Circling back on this. Is there a better time to discuss, or anything I can clarify?',
      timing: 'Send today or tomorrow',
      tip: 'Add value - offer clarification or new information.',
    };
  }

  if (previousFollowUps >= 2) {
    return {
      action: 'Send graceful exit',
      script:
        "I know things get busy. I'll assume the timing isn't right now. Feel free to reach out when it works better—happy to help whenever.",
      timing: 'Send within the next few days',
      tip: 'This releases pressure while leaving the door open. Often prompts a response.',
    };
  }

  return {
    action: 'Wait a bit longer',
    script: '',
    timing: `Wait ${3 - daysSince} more days before following up`,
    tip: "Patience signals confidence. Don't crowd them.",
  };
}

export function analyzeMessage(message: string): {
  strengths: string[];
  suggestions: string[];
  tone: string;
  clarity: number;
  reception: string;
} {
  const strengths: string[] = [];
  const suggestions: string[] = [];

  if (message.length < 500) {
    strengths.push('Good length - concise and respectful of their time');
  } else {
    suggestions.push('Consider trimming - shorter messages get better response rates');
  }

  if (message.includes('?')) {
    strengths.push('Clear call to action with a question');
  } else {
    suggestions.push('Consider ending with a clear question or next step');
  }

  if (message.toLowerCase().includes('sorry') || message.toLowerCase().includes('apologize')) {
    suggestions.push(
      'Watch for over-apologizing - only apologize if you actually did something wrong'
    );
  }

  const hedgeWords = ['just', 'maybe', 'kind of', 'sort of', 'i think', 'i feel like'];
  const hasHedging = hedgeWords.some((word) => message.toLowerCase().includes(word));
  if (hasHedging) {
    suggestions.push("Consider removing hedge words ('just', 'maybe') for more confidence");
  } else {
    strengths.push('Confident tone - no excessive hedging');
  }

  if (message.includes('ASAP') || message.includes('soon') || message.includes('whenever')) {
    suggestions.push("Replace vague timing ('ASAP', 'soon') with specific dates");
  }

  let tone = 'Professional and clear';
  if (message.includes('!')) {
    tone = 'Enthusiastic and friendly';
  }
  if (message.toLowerCase().includes('urgent') || message.toLowerCase().includes('immediately')) {
    tone = 'Urgent and direct';
  }

  const clarity = 10 - suggestions.length;
  let reception = 'Should land well - professional and clear';
  if (suggestions.length > 2) {
    reception = 'Might be misunderstood - consider revising';
  }

  return { strengths, suggestions, tone, clarity, reception };
}
