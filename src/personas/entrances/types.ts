/**
 * Alive Entrance Types (pure move from alive-entrances.ts)
 */

export interface EntranceContext {
  // The persona entering
  personaId: string;
  personaName: string;

  // User's current state (from preceding conversation)
  userMood: 'stressed' | 'neutral' | 'excited' | 'sad' | 'confused' | 'unknown';
  precedingTopic?: string;

  // Relationship with THIS persona (not session-wide)
  meetingCount: number; // How many times user has talked to this specific persona
  lastTopicWithAgent?: string; // What they discussed last time
  relationshipStage?: 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor';

  // Environment
  timeOfDay: 'early_morning' | 'morning' | 'afternoon' | 'evening' | 'late_night';

  // Who sent them
  referringAgent?: string; // "Ferni", "Alex", etc.

  // User's name if known
  userName?: string;
}

export interface AliveEntranceResult {
  entrance: string;
  style:
    | 'caught_moment'
    | 'calm_support'
    | 'matched_energy'
    | 'self_aware'
    | 'time_appropriate'
    | 'memory_callback'
    | 'relationship_based'
    | 'static_fallback';
  components?: {
    caughtDoing?: string;
    moodAdaptation?: string;
    selfAwareElement?: string;
    memoryReference?: string;
    relationshipStage?: string;
    warmthLevel?: string;
  };
}

export interface PersonaEntranceConfig {
  // How they acknowledge being called over
  acknowledgments: string[];

  // Self-aware phrases for repeat visitors
  selfAwareHumor: string[];

  // Calm versions when user is stressed
  calmSupport: string[];

  // High energy versions when user is excited
  matchedExcitement: string[];

  // Late night / early morning softer versions
  quietModes: string[];

  // How they reference being caught doing something
  caughtFramings: string[];

  // Memory callback templates (use {topic} placeholder)
  memoryCallbacks: string[];
}
