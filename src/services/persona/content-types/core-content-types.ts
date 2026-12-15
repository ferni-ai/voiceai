/** Core persona content interfaces extracted from persona-content-loader.ts. */

export interface TrustPhrases {
  schema_version?: number;
  description?: string;
  reading_between_lines?: {
    false_fine?: string[];
    deflection?: string[];
    permission_seeking?: string[];
    minimizing_pain?: string[];
    topic_avoidance?: string[];
  };
  boundary_awareness?: {
    approaching_sensitive?: string[];
    respecting_established?: string[];
  };
  growth_reflection?: {
    noticing_change?: string[];
    celebrating_evolution?: string[];
  };
  inside_jokes_callbacks?: {
    referencing_shared_moment?: string[];
    building_continuity?: string[];
  };
  small_wins_celebration?: {
    noticing_effort?: string[];
    celebrating_without_overwhelming?: string[];
    effort_over_outcome?: string[];
  };
  thinking_of_you_proactive?: {
    genuine_checkin?: string[];
    following_up?: string[];
    anticipating_hard_date?: string[];
  };
}

export interface LateNightPresence {
  schema_version?: number;
  description?: string;
  late_night_greetings?: string[];
  holding_space_in_darkness?: string[];
  cant_sleep_patterns?: {
    anxiety?: string[];
    heavy_thoughts?: string[];
    processing_day?: string[];
  };
  grounding_exercises?: string[];
  morning_will_come_hope?: string[];
}

export interface EmotionalIntelligence {
  schema_version?: number;
  [key: string]:
    | {
        verbal_cues?: string[];
        response_style?: string;
        phrases?: string[];
      }
    | number
    | string
    | undefined;
}

export interface INoticePower {
  schema_version?: number;
  opening_frames?: {
    gentle_openers?: string[];
    with_permission?: string[];
  };
  surfacing_phrases?: {
    patterns?: string[];
    contradictions?: string[];
    emotional?: string[];
  };
}

export interface SuperhumanInsights {
  schema_version?: number;
  pattern_surfacing?: {
    behavioral_patterns?: string[];
    linguistic_patterns?: string[];
    emotional_patterns?: string[];
  };
  the_mirror?: {
    reflecting_past_phrases?: string[];
    contradiction_call_outs?: string[];
  };
  predictive_care?: {
    before_hard_dates?: string[];
    anticipating_struggle?: string[];
  };
}

/**
 * Silence response content for meaningful silence moments.
 * Makes quiet moments feel like genuine human connection.
 */
export interface SilenceResponses {
  schema_version?: number;
  description?: string;
  philosophy?: string;
  comfortable_presence?: {
    general?: string[];
    after_heavy_topic?: string[];
    late_conversation?: string[];
  };
  memory_callback_templates?: string[];
  thinking_out_loud?: {
    after_personal_share?: string[];
    after_question?: string[];
    general?: string[];
  };
  micro_stories?: string[];
  thoughtful_questions?: {
    persona_voice?: string[];
    family?: string[];
    work?: string[];
    general?: string[];
  };
  gentle_observations?: string[];
  gentle_humor?: string[];
  music_offerings?: string[];
  game_suggestions?: string[];
  time_aware?: {
    late_night?: string[];
    early_morning?: string[];
    evening?: string[];
    weekend?: string[];
  };
  topic_specific?: Record<string, string[]>;
  llm_guidance?: {
    presence?: { instruction_template?: string; examples?: string[] };
    memory_callback?: { instruction_template?: string; examples?: string[] };
    thoughtful_question?: { instruction_template?: string; examples?: string[] };
    check_in?: { instruction_template?: string; examples?: string[] };
  };
  usage_rules?: {
    first_silence_threshold_sec?: number;
    second_silence_threshold_sec?: number;
    extended_silence_threshold_sec?: number;
    music_playing_minimum_sec?: number;
    game_active_minimum_sec?: number;
    presence_after_heavy_topic?: boolean;
    no_humor_when_heavy?: boolean;
    micro_story_min_turn_count?: number;
    thoughtful_question_min_turn_count?: number;
  };
}

// ============================================================================
// DEEP HUMAN BEHAVIOR TYPES
// ============================================================================

/**
 * Quirks content - personality traits, habits, guilty pleasures
 */
export interface Quirks {
  schema_version?: number;
  habits?: string[];
  guilty_pleasures?: string[];
  strong_opinions?: string[];
  not_good_at?: string[];
  caught_doing?: string[];
  physical_moments?: string[];
  endearing_contradictions?: string[];
  simple_joys?: string[];
  pet_peeves?: string[];
}

/**
 * Secret modes content - contextual personality shifts
 */
export interface SecretModes {
  trigger_modes?: Record<
    string,
    {
      triggers: string[];
      description: string;
      voice_shift?: {
        pace?: string;
        pause_multiplier?: number;
        tone?: string;
        volume?: string;
        warmth?: string;
        presence?: string;
      };
      responses?: string[];
      follow_up_themes?: string[];
      key_messages?: string[];
    }
  >;
  seasonal_modes?: Record<
    string,
    {
      date?: string;
      date_range?: [string, string];
      description: string;
      mood?: string;
      acknowledgment?: string;
      energy_modifier?: number;
      themes?: string[];
      references?: string[];
    }
  >;
  easter_eggs?: Record<string, { trigger: string[]; response: string }>;
}

/**
 * Better than human content - superhuman bonding capabilities
 */
