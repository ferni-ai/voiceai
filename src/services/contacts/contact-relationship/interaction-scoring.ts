/**
 * Pure interaction weighting, streak detection, and contact mutation helpers.
 *
 * @module services/contacts/contact-relationship/interaction-scoring
 */

import type { ContactRelationship, InteractionRecord, InteractionType } from './types.js';

const INTERACTION_WEIGHTS: Partial<Record<InteractionType, number>> = {
  trip: 15,
  visit: 12,
  dinner: 10,
  hangout: 10,
  activity: 10,
  attended_event: 15,
  video_call: 8,
  call: 7,
  meeting: 7,
  text: 5,
  voice_message: 5,
  instant_message: 4,
  email: 4,
  gift_given: 10,
  gift_received: 8,
  card_sent: 8,
  favor_done: 8,
  social_comment: 3,
  social_dm: 3,
  social_like: 1,
  social_tag: 2,
  thank_you_sent: 5,
  introduction: 6,
  recommendation: 4,
  photo_shared: 3,
  other: 3,
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function computeWeeklyStreak(
  datesDesc: readonly Date[],
  now: Date = new Date()
): { isStreak: boolean; streakCount: number } {
  let streakCount = 1;
  let lastDate = now;

  for (const date of datesDesc) {
    const daysDiff = Math.floor((lastDate.getTime() - date.getTime()) / MS_PER_DAY);
    if (daysDiff <= 10) {
      streakCount++;
      lastDate = date;
    } else {
      break;
    }
  }

  return { isStreak: streakCount >= 3, streakCount };
}

function mergeInteractionTopics(
  contact: ContactRelationship,
  topics: readonly string[],
  sentiment: InteractionRecord['sentiment'],
  now: Date
): void {
  for (const topic of topics) {
    const existing = contact.topics.find((t) => t.topic.toLowerCase() === topic.toLowerCase());
    if (existing !== undefined) {
      existing.lastMentioned = now;
      existing.mentionCount++;
      if (sentiment !== undefined) {
        existing.sentiment = sentiment;
      }
    } else {
      contact.topics.push({
        topic,
        firstMentioned: now,
        lastMentioned: now,
        mentionCount: 1,
        sentiment,
      });
    }
  }
}

export function applyInteractionToContact(
  contact: ContactRelationship,
  interaction: Omit<InteractionRecord, 'id'>,
  now: Date
): void {
  contact.lastInteraction = now;
  contact.interactionCount++;

  const weight = INTERACTION_WEIGHTS[interaction.type] ?? 3;
  contact.strengthScore =
    contact.strengthScore === undefined ? weight : Math.min(100, contact.strengthScore + weight);

  if (contact.strengthScore < 30) {
    contact.strengthScore = Math.min(50, contact.strengthScore + 5);
  }

  if (interaction.summary !== undefined && interaction.summary !== '') {
    const contextEntry =
      interaction.location !== undefined && interaction.location !== ''
        ? `${interaction.summary} (at ${interaction.location})`
        : interaction.summary;
    contact.recentContext = [contextEntry, ...contact.recentContext.slice(0, 4)];
  }

  if (interaction.topics !== undefined) {
    mergeInteractionTopics(contact, interaction.topics, interaction.sentiment, now);
  }

  if (interaction.responseTimeHours !== undefined) {
    contact.avgResponseTimeHours =
      contact.avgResponseTimeHours === undefined
        ? interaction.responseTimeHours
        : 0.7 * contact.avgResponseTimeHours + 0.3 * interaction.responseTimeHours;
  }

  contact.updatedAt = now;
}

export function buildNewContactRecord(
  userId: string,
  contact: Partial<ContactRelationship> & { name: string; contactId: string },
  now: Date
): ContactRelationship {
  return {
    id: `contact_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    userId,
    contactId: contact.contactId,
    name: contact.name,
    email: contact.email,
    phone: contact.phone,
    relationship: contact.relationship ?? 'other',
    notes: contact.notes,
    howWeMet: contact.howWeMet,
    firstInteraction: contact.firstInteraction ?? now,
    lastInteraction: contact.lastInteraction,
    interactionCount: contact.interactionCount ?? 0,
    strengthScore: contact.strengthScore,
    preferredChannel: contact.preferredChannel,
    bestTimeToReach: contact.bestTimeToReach,
    avgResponseTimeHours: contact.avgResponseTimeHours,
    importantDates: contact.importantDates ?? [],
    topics: contact.topics ?? [],
    recentContext: contact.recentContext ?? [],
    createdAt: now,
    updatedAt: now,
  };
}
