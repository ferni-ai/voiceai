/**
 * Pure suggestion builders for overdue contacts, upcoming dates, and seasonal holidays.
 */

import type { EnhancedContact, OutreachSuggestion } from '../types.js';
import {
  buildMinimalEnhancedContact,
  type BaseContactRecord,
  type UpcomingHoliday,
} from './contact-mapping.js';

export interface PersonalDateRecord {
  readonly name: string;
  readonly month: number;
  readonly day: number;
  readonly type: string;
  readonly sentiment: string;
}

export interface GroupRecord {
  readonly id: string;
  readonly name: string;
  readonly members: readonly string[];
  readonly occasionPreferences: {
    readonly christmas?: boolean;
    readonly newYear?: boolean;
    readonly thanksgiving?: boolean;
  };
}

export function buildOverdueSuggestion(
  userId: string,
  contact: BaseContactRecord,
  daysSinceContact: number | null
): OutreachSuggestion | null {
  if (
    daysSinceContact === null ||
    daysSinceContact <= 30 ||
    contact.relationship === 'acquaintance'
  ) {
    return null;
  }
  const urgency = daysSinceContact > 90 ? 'high' : daysSinceContact > 60 ? 'medium' : 'low';
  const enhancedContact = buildMinimalEnhancedContact(userId, contact, {
    recentTopics: contact.recentContext ?? [],
    needsAttention: true,
  });
  return {
    type: 'overdue',
    contact: enhancedContact,
    reason: `It's been ${daysSinceContact} days since you last connected with ${contact.name}`,
    urgency,
    daysUntilStale: 14,
  };
}

export function buildUpcomingDateSuggestions(
  userId: string,
  contact: BaseContactRecord,
  personalDates: readonly PersonalDateRecord[],
  now: Date
): OutreachSuggestion[] {
  const results: OutreachSuggestion[] = [];
  const lowerName = contact.name.toLowerCase();

  for (const pd of personalDates) {
    if (!pd.name.toLowerCase().includes(lowerName)) continue;

    const targetDate = new Date(now.getFullYear(), pd.month - 1, pd.day);
    if (targetDate < now) targetDate.setFullYear(now.getFullYear() + 1);
    const daysUntil = Math.ceil((targetDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    if (daysUntil > 7 || daysUntil < 0) continue;

    const enhancedContact = buildMinimalEnhancedContact(userId, contact, {
      importantDates: [
        {
          date: `${String(pd.month).padStart(2, '0')}-${String(pd.day).padStart(2, '0')}`,
          type: pd.type === 'celebration' ? 'birthday' : 'custom',
          label: pd.name,
          sentiment: pd.sentiment === 'positive' ? 'celebratory' : 'neutral',
        },
      ],
      needsAttention: true,
    });
    results.push({
      type: 'upcoming_date',
      contact: enhancedContact,
      reason:
        daysUntil === 0
          ? `Today is ${pd.name}!`
          : `${pd.name} is in ${daysUntil} day${daysUntil === 1 ? '' : 's'}`,
      urgency: daysUntil === 0 ? 'high' : daysUntil <= 3 ? 'medium' : 'low',
      daysUntilStale: daysUntil,
    });
  }
  return results;
}

export function filterGroupsForHoliday(
  groups: readonly GroupRecord[],
  holiday: UpcomingHoliday
): GroupRecord[] {
  return groups.filter((g) => {
    const prefs = g.occasionPreferences;
    if (holiday.occasion === 'christmas' && prefs.christmas === true) return true;
    if (holiday.occasion === 'new_year' && prefs.newYear === true) return true;
    if (holiday.occasion === 'thanksgiving' && prefs.thanksgiving === true) return true;
    return false;
  });
}

export function buildSeasonalGroupSuggestion(
  userId: string,
  representativeContactId: string,
  relevantGroups: readonly GroupRecord[],
  holiday: UpcomingHoliday
): OutreachSuggestion {
  const enhancedContact: EnhancedContact = {
    id: representativeContactId,
    userId,
    name: `${relevantGroups.length} groups (${relevantGroups.map((g) => g.name).join(', ')})`,
    aliases: [],
    channels: [],
    preferredChannel: 'email',
    relationship: 'other',
    groups: relevantGroups.map((g) => g.id),
    importantDates: [],
    interests: [],
    recentTopics: [],
    sharedMemories: [],
    sensitiveTopics: [],
    lastContactDate: new Date(),
    lastContactMethod: null,
    strengthScore: 0,
    sentiment: 'neutral',
    needsAttention: false,
    interactionCount: 0,
    firstInteractionDate: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  return {
    type: 'seasonal',
    contact: enhancedContact,
    reason: `${holiday.name} is in ${holiday.daysUntil} days - send greetings to your groups?`,
    urgency: holiday.daysUntil <= 3 ? 'high' : 'medium',
    daysUntilStale: holiday.daysUntil,
  };
}

export function sortAndLimitSuggestions(
  suggestions: readonly OutreachSuggestion[],
  limit: number
): OutreachSuggestion[] {
  const urgencyOrder = { high: 0, medium: 1, low: 2 };
  return [...suggestions]
    .sort((a, b) => urgencyOrder[a.urgency] - urgencyOrder[b.urgency])
    .slice(0, limit);
}
