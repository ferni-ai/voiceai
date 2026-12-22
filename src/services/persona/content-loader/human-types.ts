/**
 * Deep human behavior content types (quirks, modes, bonding, speech patterns).
 *
 * @module PersonaContentLoader/HumanTypes
 */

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
export interface BetterThanHuman {
  emotional_bond_expressions?: {
    high_warmth?: string[];
    high_trust?: string[];
    high_protectiveness?: string[];
    high_admiration?: string[];
    rising_concern?: string[];
  };
  anticipatory_presence?: {
    temporal_patterns?: Record<string, string[]>;
    topic_anticipation?: string[];
    thinking_of_you?: string[];
  };
  spontaneous_delight?: {
    appreciation?: string[];
    gratitude?: string[];
    noticing_growth?: string[];
    connection?: string[];
    joy?: string[];
  };
  protective_responses?: {
    harsh_judgment?: string[];
    catastrophizing?: string[];
    minimizing_success?: string[];
    imposter_syndrome?: string[];
  };
  visible_vulnerability?: {
    uncertainty?: string[];
    limits?: string[];
    emotional_impact?: string[];
  };
  meta_relationship?: {
    trust_observation?: string[];
    growth_together?: string[];
    relationship_naming?: string[];
    milestones?: Record<string, string | string[]>;
  };
  temporal_insights?: {
    energy_higher?: string[];
    energy_lower?: string[];
    trajectory_improving?: string[];
    trajectory_declining?: string[];
  };
  superhuman_observations?: {
    linguistic_patterns?: string[];
    behavioral_patterns?: string[];
    emotional_patterns?: string[];
  };
  inside_jokes?: {
    new_joke_seeds?: string[];
    established_callbacks?: string[];
    legacy_callbacks?: string[];
  };
  usage_rules?: {
    emotional_bond_min_sessions?: number;
    anticipatory_min_sessions?: number;
    delight_cooldown_turns?: number;
    protection_immediate?: boolean;
    vulnerability_min_trust?: string;
    meta_relationship_min_sessions?: number;
    temporal_min_sessions?: number;
    observations_min_sessions?: number;
    observations_min_relationship?: string;
  };
}

/**
 * Speech imperfections content - natural speech patterns
 */
export interface SpeechImperfections {
  trailing_off?: string[];
  self_corrections?: string[];
  restarts?: string[];
  warm_processing?: string[];
  filler_sounds?: string[];
  thinking_aloud?: string[];
  empathy_sounds?: string[];
  celebration_warmth?: string[];
  presence_sounds?: string[];
  vocal_vulnerability?: string[];
  natural_restarts?: string[];
  usage_rules?: {
    frequency?: string;
    more_likely_when?: string[];
    less_likely_when?: string[];
  };
}

/**
 * Laughter contagion content - natural laughter joining
 */
export interface LaughterContagion {
  philosophy?: string;
  contagious_laughter?: {
    when_user_laughs?: {
      soft_join?: string[];
      full_join?: string[];
      probability?: number;
      delay_ms?: number;
    };
    after_own_joke?: {
      self_amused?: string[];
      probability?: number;
    };
  };
  laughter_types?: Record<
    string,
    {
      ssml?: string;
      contexts?: string[];
    }
  >;
  laugh_with_phrases?: string[];
  usage_rules?: {
    trigger_on?: string[];
    never_when?: string[];
    match_intensity?: boolean;
    delay_after_user_laugh_ms?: number;
    max_per_turn?: number;
  };
}

/**
 * Energy matching content - mirroring user energy levels
 */
export interface EnergyMatching {
  philosophy?: string;
  energy_levels?: Record<
    string,
    {
      description?: string;
      pacing?: {
        speed_multiplier?: number;
        pause_multiplier?: number;
        energy_reduction?: number;
      };
      voice_tone?: string;
      phrases?: string[];
    }
  >;
  transitions?: {
    description?: string;
    gradual_shift?: boolean;
    max_jump_levels?: number;
    transition_time_ms?: number;
  };
  usage_rules?: {
    detect_from?: string[];
    update_frequency?: string;
    never_override_when?: string[];
    always_match_down?: boolean;
    cautious_match_up?: boolean;
  };
}
