/**
 * Contact Relationship Service Types
 *
 * @module services/contacts/contact-relationship/types
 */

export interface ContactRelationship {
  id: string;
  userId: string;
  contactId: string; // Email or phone as identifier

  // Basic info
  name: string;
  email?: string;
  phone?: string;
  relationship?: 'family' | 'friend' | 'colleague' | 'acquaintance' | 'professional' | 'other';
  notes?: string;
  howWeMet?: string;

  // Relationship tracking
  firstInteraction: Date;
  lastInteraction?: Date; // undefined until a real interaction, never a creation default
  interactionCount: number;
  strengthScore?: number; // 0-100, undefined until a real interaction

  // Communication patterns
  avgResponseTimeHours?: number;
  preferredChannel?: 'email' | 'phone' | 'text' | 'in-person';
  bestTimeToReach?: string; // e.g., "mornings", "weekdays"

  // Topics and context
  topics: ContactTopic[];
  recentContext: string[]; // Last 5 interaction summaries

  importantDates?: Array<{
    date: string; // MM-DD or YYYY-MM-DD
    type: 'birthday' | 'anniversary' | 'memorial' | 'custom';
    label?: string;
  }>;

  // Follow-up tracking
  pendingFollowUp?: FollowUpReminder;
  lastFollowUpDate?: Date;

  // Metadata
  createdAt: Date;
  updatedAt: Date;
}

export interface ContactTopic {
  topic: string;
  firstMentioned: Date;
  lastMentioned: Date;
  mentionCount: number;
  sentiment?: 'positive' | 'neutral' | 'negative';
}

export interface FollowUpReminder {
  reason: string;
  dueDate: Date;
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
}

export type InteractionType =
  // Digital Communication
  | 'email'
  | 'call'
  | 'text'
  | 'video_call'
  | 'voice_message'
  | 'instant_message'
  // Social Media
  | 'social_like'
  | 'social_comment'
  | 'social_dm'
  | 'social_tag'
  | 'social_share'
  // In-Person
  | 'meeting'
  | 'hangout'
  | 'dinner'
  | 'party'
  | 'activity'
  | 'trip'
  | 'visit'
  // Gifts & Cards
  | 'gift_given'
  | 'gift_received'
  | 'card_sent'
  | 'card_received'
  | 'thank_you_sent'
  | 'thank_you_received'
  // Financial
  | 'money_lent'
  | 'money_borrowed'
  | 'money_repaid'
  | 'split_bill'
  // Life Events
  | 'attended_event'
  | 'milestone_shared'
  // Other
  | 'photo_shared'
  | 'recommendation'
  | 'introduction'
  | 'favor_done'
  | 'favor_received'
  | 'other';

export interface InteractionRecord {
  id: string;
  contactId: string;
  userId: string;
  date: Date;
  type: InteractionType;
  direction: 'inbound' | 'outbound' | 'mutual';
  summary?: string;
  topics?: string[];
  sentiment?: 'positive' | 'neutral' | 'negative';
  responseTimeHours?: number;
  duration?: number;
  location?: string;
  platform?: string;
  mediaUrl?: string;
  amount?: number;
  linkedGiftId?: string;
  participantNames?: string[];
  isStreak?: boolean;
  streakCount?: number;
}

export interface ContactInsight {
  contactId: string;
  contactName: string;
  insightType: 'overdue' | 'strengthening' | 'weakening' | 'follow-up' | 'pattern';
  message: string;
  priority: 'high' | 'medium' | 'low';
  suggestedAction?: string;
}

/** A read of one user's contacts: what is stored, or why it couldn't be read */
export type ContactsLoad<T> = { ok: true; contacts: T[] } | { ok: false; error: string };

export interface InteractionStats {
  totalInteractions: number;
  byType: Record<string, number>;
  avgPerMonth: number;
  longestStreak: { type: InteractionType; count: number } | null;
  lastByType: Record<string, Date>;
  sentimentTrend: 'improving' | 'stable' | 'declining' | 'unknown';
  suggestedNextInteraction: InteractionType;
}

export interface TopicDiscussionSuggestion {
  topic: string;
  lastDiscussed: Date;
  sentiment: string;
  suggestion: string;
}
