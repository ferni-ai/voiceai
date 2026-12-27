export interface RelationshipPerson {
  id: string;
  contactId: string;
  name: string;
  aliases?: string[];
  email?: string;
  phone?: string;
  relationship?: 'family' | 'friend' | 'colleague' | 'mentor' | 'acquaintance' | 'other';
  notes?: string;

  // Relationship health
  strengthScore?: number; // undefined until a real interaction has been recorded
  strengthTrend?: 'growing' | 'stable' | 'fading';
  lastInteraction?: Date | string;
  daysSinceContact?: number;

  // Important dates
  importantDates?: ImportantDate[];

  // Interests & context (for gift suggestions, conversation starters)
  interests?: string[];
  recentTopics?: string[];
  sensitiveTopics?: string[]; // Things NOT to bring up

  // Communication patterns
  preferredChannel?: 'call' | 'text' | 'email' | 'in_person';
  bestTimeToReach?: string;
  avgResponseTimeHours?: number;

  // Metadata
  createdAt?: Date | string;
  howWeMet?: string;

  // Visual
  photo?: string;
}

export interface ImportantDate {
  date: string; // MM-DD or YYYY-MM-DD
  type: 'birthday' | 'anniversary' | 'memorial' | 'custom';
  label?: string;
  daysUntil?: number;
}

export interface TimelineItem {
  id: string;
  date: Date | string;
  type: TimelineItemType;
  direction: 'inbound' | 'outbound' | 'mutual';
  title: string;
  summary?: string;
  sentiment?: 'positive' | 'neutral' | 'negative';
  duration?: number; // minutes
  topics?: string[];
  linkedGiftId?: string;
  platform?: string;
}

export type TimelineItemType =
  | 'call'
  | 'text'
  | 'email'
  | 'video_call'
  | 'voice_message'
  | 'hangout'
  | 'dinner'
  | 'activity'
  | 'trip'
  | 'visit'
  | 'gift_given'
  | 'gift_received'
  | 'card_sent'
  | 'card_received'
  | 'social_interaction'
  | 'meeting'
  | 'milestone'
  | 'other';

export interface Gift {
  id: string;
  direction: 'given' | 'received';
  item: string;
  description?: string;
  occasion: string;
  date: Date | string;
  price?: number;
  reaction?: 'loved' | 'liked' | 'neutral' | 'disliked';
  notes?: string;
  tags?: string[];
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: Date | string;
  endDate?: Date | string;
  location?: string;
  type: 'upcoming' | 'past';
  attendees?: string[];
}

export interface SharedCalendarContext {
  upcoming: CalendarEvent[];
  past: CalendarEvent[];
  nextMeetingDaysUntil?: number;
}

export interface FerniNotice {
  id: string;
  type: 'insight' | 'reminder' | 'suggestion' | 'celebration';
  priority: 'high' | 'medium' | 'low';
  message: string;
  actionLabel?: string;
  actionType?: string;
}

export type RelationshipCardTab = 'overview' | 'timeline' | 'gifts' | 'events' | 'notes';

export interface RelationshipCardState {
  person: RelationshipPerson | null;
  activeTab: RelationshipCardTab;
  timeline: TimelineItem[];
  gifts: Gift[];
  events: CalendarEvent[];
  sharedCalendar: SharedCalendarContext | null;
  notices: FerniNotice[];
  isLoading: boolean;
  isLoadingSection: boolean;
}
