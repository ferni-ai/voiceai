/** Team engagement domain interfaces. */

export interface TeamHuddle {
  id: string;
  userId: string;
  scheduledAt: Date;
  type: 'weekly' | 'monthly' | 'milestone' | 'special';
  participants: string[]; // persona IDs
  topic?: string;
  completed: boolean;
  summary?: string;
}

export interface PersonaEvolutionEvent {
  id: string;
  personaId: string;
  eventType: 'life_event' | 'growth' | 'story_unlock' | 'mood_shift';
  title: string;
  description: string;
  occurredAt: Date;
  sharedWithUser: boolean;
  unlockCondition?: {
    type: 'relationship_stage' | 'conversation_count' | 'time_based' | 'topic_discussed';
    value: string | number;
  };
}

export interface SeasonalEvent {
  id: string;
  name: string;
  type: 'holiday' | 'anniversary' | 'seasonal' | 'special_day';
  startDate: Date;
  endDate: Date;
  personaResponses: Record<string, string[]>; // personaId -> responses
  userCelebrated: boolean;
}

export interface UserAnniversary {
  type: 'ferniday' | 'milestone' | 'birthday';
  date: Date;
  acknowledged: boolean;
  celebrationType?: 'small' | 'medium' | 'big';
}
