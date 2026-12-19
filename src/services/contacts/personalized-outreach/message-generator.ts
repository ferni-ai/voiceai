/**
 * LLM prompt builder, template message generator, and personalization helpers.
 */

import type { OutreachContext, OutreachOccasion } from '../types.js';
import { OCCASION_TEMPLATES, TONE_STYLES } from './occasion-templates.js';

const OCCASION_DESCRIPTIONS: Record<OutreachOccasion, string> = {
  birthday: 'a warm, personal birthday message',
  christmas: 'a heartfelt Christmas greeting (no emojis)',
  new_year: 'a thoughtful New Year message with hopes for them',
  thanksgiving: 'a grateful Thanksgiving message',
  anniversary: 'a sincere anniversary congratulations',
  check_in: 'a genuine check-in to reconnect',
  thinking_of_you: 'a heartfelt "thinking of you" note',
  sympathy: 'a compassionate, supportive message',
  congratulations: 'an enthusiastic congratulations',
  memorial: 'a thoughtful, sensitive memorial message',
  custom: 'a personalized message',
};

function pickRandom(items: readonly string[]): string {
  return items[Math.floor(Math.random() * items.length)] ?? '';
}

export function buildMessagePrompt(context: OutreachContext): string {
  const relationshipContext: string[] = [];

  if (context.theirInterests.length > 0) {
    relationshipContext.push(`Their interests: ${context.theirInterests.slice(0, 3).join(', ')}`);
  }
  if (context.recentTopicsDiscussed.length > 0) {
    relationshipContext.push(
      `Recent topics you discussed: ${context.recentTopicsDiscussed.slice(0, 3).join(', ')}`
    );
  }
  if (context.sharedExperiences.length > 0) {
    relationshipContext.push(
      `Shared experiences: ${context.sharedExperiences.slice(0, 2).join(', ')}`
    );
  }
  if (context.lastContactedDays > 0) {
    relationshipContext.push(`Days since last contact: ${context.lastContactedDays}`);
  }
  relationshipContext.push(`Relationship: ${context.contact.relationship}`);

  const toneNote =
    context.tone === 'warm'
      ? 'friendly, personal'
      : context.tone === 'casual'
        ? 'relaxed, conversational'
        : 'respectful, sincere';

  return `Write ${OCCASION_DESCRIPTIONS[context.occasion]} for ${context.contact.name}.

CONTEXT:
${relationshipContext.length > 0 ? relationshipContext.join('\n') : 'First-time message, keep it warm but not too familiar.'}

TONE: ${context.tone} (${toneNote})

RULES:
- NO emojis (this is a Ferni brand requirement)
- Keep it genuine and personal, not generic
- 2-4 sentences max
- Reference their interests or recent topics if relevant
- Sound like a real person, not a template
- Don't be overly formal or stiff

Write the message directly, no quotes or labels:`;
}

export function cleanLLMMessage(message: string): string {
  return message
    .replace(/^["']|["']$/g, '')
    .replace(/^\*+|\*+$/g, '')
    .replace(/^Subject:.*\n/i, '')
    .replace(/^Message:\s*/i, '')
    .trim();
}

export function generatePersonalizedMessage(context: OutreachContext): string {
  const template = OCCASION_TEMPLATES[context.occasion];
  const style = TONE_STYLES[context.tone];
  const parts: string[] = [];

  const greeting = pickRandom(template.greetings);
  parts.push(
    style.formality === 'formal'
      ? `Dear ${context.contact.name},`
      : `${greeting}, ${context.contact.name}!`
  );

  if (context.occasion !== 'custom') {
    const occasionPhrase = pickRandom(template.occasionPhrases);
    if (occasionPhrase !== '') parts.push(occasionPhrase);
  }

  if (template.includePersonalContext && context.theirInterests.length > 0) {
    const interest = pickRandom(context.theirInterests);
    if (interest !== '' && context.occasion === 'check_in') {
      parts.push(`Hope ${interest} is going well.`);
    }
  }

  const recentTopic = context.recentTopicsDiscussed[0];
  if (
    template.includeRecentTopics &&
    recentTopic !== undefined &&
    recentTopic !== '' &&
    context.lastContactedDays > 14
  ) {
    parts.push(`Still thinking about what you shared about ${recentTopic}.`);
  }

  if (context.occasion === 'check_in' && context.lastContactedDays > 30) {
    parts.push("It's been too long since we last connected!");
  }

  parts.push(pickRandom(template.closings));

  if (template.includeQuestions) {
    parts.push("Would love to hear how you've been.");
  }

  return parts.join(' ');
}

export function personalizeBaseMessage(baseMessage: string, context: OutreachContext): string {
  const firstName = context.contact.name.split(' ')[0] ?? context.contact.name;
  let message = baseMessage
    .replace(/{name}/gi, context.contact.name)
    .replace(/{first_name}/gi, firstName);

  const firstInterest = context.theirInterests[0];
  if (firstInterest !== undefined && firstInterest !== '' && !message.includes(firstInterest)) {
    message += ` Hope ${firstInterest} is going well!`;
  }
  return message;
}

export function buildPersonalizationNotes(context: OutreachContext): string[] {
  const notes: string[] = [];
  if (context.lastContactedDays > 30) {
    notes.push(`Haven't connected in ${context.lastContactedDays} days`);
  }
  if (context.theirInterests.length > 0) {
    notes.push(`Interests: ${context.theirInterests.slice(0, 3).join(', ')}`);
  }
  if (context.recentTopicsDiscussed.length > 0) {
    notes.push(`Recent topics: ${context.recentTopicsDiscussed[0] ?? ''}`);
  }
  if (context.upcomingDates.length > 0) {
    notes.push(`Upcoming: ${context.upcomingDates[0]?.label ?? ''}`);
  }
  return notes;
}
