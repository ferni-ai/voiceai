/**
 * Contact channel mapping, sentiment normalization, and holiday lookup utilities.
 */

import { thanksgivingDay } from '../../../utils/us-holidays.js';
import type {
  ChannelType,
  ContactChannel,
  ContactImportantDate,
  EnhancedContact,
  OutreachOccasion,
  RelationshipType,
} from '../types.js';

export interface BaseContactRecord {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly email?: string;
  readonly phone?: string;
  readonly preferredChannel?: ChannelType;
  readonly relationship?: RelationshipType;
  readonly recentContext?: string[];
  readonly lastInteraction?: Date;
  readonly avgResponseTimeHours?: number;
  readonly bestTimeToReach?: string;
  readonly strengthScore?: number;
  readonly interactionCount: number;
  readonly firstInteraction: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly notes?: string;
}

export interface PersonalDateInput {
  readonly name: string;
  readonly month: number;
  readonly day: number;
  readonly type: string;
  readonly sentiment: string;
}

export interface NetworkPersonSummary {
  readonly aliases: string[];
  readonly themes: string[];
  readonly painPoints: string[];
  readonly sentiment?: string;
}

function buildChannelsFromContact(contact: {
  email?: string;
  phone?: string;
  preferredChannel?: string;
}): ContactChannel[] {
  const channels: ContactChannel[] = [];
  if (contact.email !== undefined && contact.email !== '') {
    channels.push({
      type: 'email',
      value: contact.email,
      label: 'primary',
      verified: true,
      preferenceRank: contact.preferredChannel === 'email' ? 1 : 2,
    });
  }
  if (contact.phone !== undefined && contact.phone !== '') {
    channels.push({
      type: 'sms',
      value: contact.phone,
      label: 'mobile',
      verified: true,
      preferenceRank:
        contact.preferredChannel === 'phone' || contact.preferredChannel === 'text' ? 1 : 2,
    });
  }
  return channels;
}

function mapSentiment(networkSentiment?: string): 'warm' | 'neutral' | 'strained' | 'complicated' {
  switch (networkSentiment) {
    case 'very_positive':
    case 'positive':
      return 'warm';
    case 'negative':
    case 'tense':
      return 'strained';
    case 'complicated':
      return 'complicated';
    default:
      return 'neutral';
  }
}

export function getBestChannel(contact: EnhancedContact): ContactChannel | null {
  if (contact.channels.length === 0) return null;
  const sorted = [...contact.channels].sort((a, b) => a.preferenceRank - b.preferenceRank);
  return sorted[0] ?? null;
}

export function buildMinimalEnhancedContact(
  userId: string,
  contact: BaseContactRecord,
  overrides: {
    importantDates?: ContactImportantDate[];
    recentTopics?: string[];
    needsAttention?: boolean;
  } = {}
): EnhancedContact {
  return {
    id: contact.id,
    userId,
    name: contact.name,
    aliases: [],
    channels: buildChannelsFromContact(contact),
    preferredChannel: contact.preferredChannel ?? 'email',
    relationship: contact.relationship ?? 'other',
    groups: [],
    importantDates: overrides.importantDates ?? [],
    interests: [],
    recentTopics: overrides.recentTopics ?? [],
    sharedMemories: [],
    sensitiveTopics: [],
    lastContactDate: contact.lastInteraction,
    lastContactMethod: contact.preferredChannel ?? null,
    strengthScore: contact.strengthScore,
    sentiment: 'neutral',
    needsAttention: overrides.needsAttention ?? true,
    interactionCount: contact.interactionCount,
    firstInteractionDate: contact.firstInteraction,
    createdAt: contact.createdAt,
    updatedAt: contact.updatedAt,
  };
}

export interface UpcomingHoliday {
  readonly name: string;
  readonly occasion: OutreachOccasion;
  readonly daysUntil: number;
}

export function getUpcomingHolidays(now: Date = new Date()): UpcomingHoliday[] {
  const currentYear = now.getFullYear();
  const holidays: UpcomingHoliday[] = [];

  const calendar: ReadonlyArray<{
    month: number;
    day: number;
    name: string;
    occasion: OutreachOccasion;
  }> = [
    { month: 1, day: 1, name: "New Year's Day", occasion: 'new_year' },
    {
      month: 11,
      day: thanksgivingDay(currentYear),
      name: 'Thanksgiving',
      occasion: 'thanksgiving',
    },
    { month: 12, day: 25, name: 'Christmas', occasion: 'christmas' },
  ];

  for (const holiday of calendar) {
    let targetDate = new Date(currentYear, holiday.month - 1, holiday.day);
    if (targetDate < now) {
      targetDate = new Date(currentYear + 1, holiday.month - 1, holiday.day);
    }
    const daysUntil = Math.ceil((targetDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    if (daysUntil <= 14 && daysUntil >= 0) {
      holidays.push({ name: holiday.name, occasion: holiday.occasion, daysUntil });
    }
  }
  return holidays;
}

function mapPersonalDateType(type: string): ContactImportantDate['type'] {
  if (type === 'celebration') return 'birthday';
  if (type === 'memorial') return 'memorial';
  return 'custom';
}

function mapPersonalDateSentiment(sentiment: string): ContactImportantDate['sentiment'] {
  if (sentiment === 'positive') return 'celebratory';
  if (sentiment === 'negative') return 'sensitive';
  return 'neutral';
}

export function collectUpcomingContactDates(
  personalDates: readonly PersonalDateInput[],
  lowerName: string,
  now: Date
): ContactImportantDate[] {
  const upcomingDates: ContactImportantDate[] = [];
  for (const pd of personalDates) {
    if (!pd.name.toLowerCase().includes(lowerName)) continue;
    const targetDate = new Date(now.getFullYear(), pd.month - 1, pd.day);
    const daysUntil = Math.ceil((targetDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    if (daysUntil >= 0 && daysUntil <= 30) {
      upcomingDates.push({
        date: `${String(pd.month).padStart(2, '0')}-${String(pd.day).padStart(2, '0')}`,
        type: mapPersonalDateType(pd.type),
        label: pd.name,
        sentiment: mapPersonalDateSentiment(pd.sentiment),
      });
    }
  }
  return upcomingDates;
}

export function buildContextEnhancedContact(
  contact: BaseContactRecord,
  networkPerson: NetworkPersonSummary | undefined,
  upcomingDates: ContactImportantDate[],
  lastContactedDays: number | null
): EnhancedContact {
  const preferredTimes =
    contact.bestTimeToReach !== undefined && contact.bestTimeToReach !== ''
      ? [contact.bestTimeToReach]
      : undefined;

  return {
    id: contact.id,
    userId: contact.userId,
    name: contact.name,
    aliases: networkPerson?.aliases ?? [],
    channels: buildChannelsFromContact(contact),
    preferredChannel: contact.preferredChannel ?? 'email',
    relationship: contact.relationship ?? 'other',
    groups: [],
    importantDates: upcomingDates,
    interests: networkPerson?.themes ?? [],
    recentTopics: contact.recentContext ?? [],
    sharedMemories: [],
    sensitiveTopics: networkPerson?.painPoints ?? [],
    lastContactDate: contact.lastInteraction,
    lastContactMethod: contact.preferredChannel ?? null,
    avgResponseTimeHours: contact.avgResponseTimeHours,
    preferredTimes,
    strengthScore: contact.strengthScore,
    sentiment: mapSentiment(networkPerson?.sentiment),
    needsAttention: lastContactedDays !== null && lastContactedDays > 30,
    interactionCount: contact.interactionCount,
    firstInteractionDate: contact.firstInteraction,
    createdAt: contact.createdAt,
    updatedAt: contact.updatedAt,
    notes: contact.notes,
  };
}
