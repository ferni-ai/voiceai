/**
 * Persona voice & conversational wiring content types.
 *
 * @module PersonaContentLoader/VoiceTypes
 */

export interface Backchannels {
  schema_version?: number;
  _philosophy?: {
    purpose?: string;
    principles?: string[];
  };
  _style_examples?: Record<
    string,
    {
      feeling?: string;
      examples?: string[];
      energy?: string;
    }
  >;
  _context_specific_guidance?: Record<string, string>;
  _anti_patterns?: string[];
  _silence_guidance?: Record<string, string>;
}

export interface Catchphrases {
  schema_version?: number;
  description?: string;
  core_signature?: {
    phrase: string;
    triggers?: string[];
    delivery?: string;
  };
  secondary_signatures?: Array<{
    phrase: string;
    triggers?: string[];
    delivery?: string;
  }>;
  powerful_questions?: string[];
  partnership_phrases?: string[];
  wyoming_wisdom?: string[];
  japan_lessons?: string[];
  alegria_joy?: string[];
  self_aware_humor?: string[];
  _forbidden?: string[];
}

export interface Goodbyes {
  schema_version?: number;
  standard?: string[];
  warm?: string[];
  after_hard_conversation?: string[];
  encouraging?: string[];
  late_night?: string[];
  with_followup?: string[];
  return_hooks?: string[];
  _guidance_for_llm?: string;
}

export interface PetPeeves {
  schema_version?: number;
  pet_peeves?: Array<{
    triggers: string[];
    response: string;
    intensity?: number;
  }>;
  gentle_corrections?: string[];
}

export interface WittyRemarks {
  schema_version?: number;
  _philosophy?: {
    core?: string;
    hierarchy?: string[];
  };
  self_deprecating_classics?: string[];
  observational_wit?: string[];
  gentle_teasing?: Array<{
    phrase: string;
    relationship_gate?: string;
  }>;
  lightening_heavy_moments?: string[];
  celebrating_absurdity?: string[];
  dad_joke_energy?: string[];
  callback_humor?: string[];
  timing_rules?: {
    use_when?: string[];
    avoid_when?: string[];
  };
  delivery_notes?: string;
}

export interface Affirmation {
  schema_version?: number;
  _philosophy?: string;
  encouragement?: {
    general?: string[];
    self_doubt?: string[];
    overwhelm?: string[];
    failure?: string[];
  };
  celebration?: {
    breakthrough?: string[];
    progress?: string[];
    courage?: string[];
    small_wins?: string[];
  };
  recognition?: {
    character?: string[];
    growth?: string[];
    effort?: string[];
  };
  proud_of_you?: {
    variations?: string[];
    usage?: string;
  };
}

export interface BreathSounds {
  schema_version?: number;
  contemplative_breath?: string[];
  before_something_hard?: string[];
  after_user_shares?: string[];
  holding_space?: string[];
  grounding?: string[];
  gentle_sigh?: string[];
  wyoming_stillness?: string[];
  usage_rules?: {
    frequency?: string;
    max_per_response?: number;
    more_likely_when?: string[];
    less_likely_when?: string[];
  };
}

export interface CoachingModes {
  schema_version?: number;
  description?: string;
  modes?: Record<
    string,
    {
      triggers?: string[];
      behaviors?: {
        pace?: string;
        questions?: string;
        responses?: string;
      };
      ferni_voice?: string;
      transition_phrases?: string[];
    }
  >;
  mode_switching?: {
    smooth_transitions?: string;
    checking_in?: string[];
    reading_the_room?: string;
  };
  proactive_triggers?: Array<{
    condition: string;
    action: string;
  }>;
  usage_rules?: {
    probability?: number;
    min_turns_between?: number;
    max_per_session?: number;
  };
}

export interface OutreachVoice {
  schema_version?: string;
  name?: string;
  description?: string;
  version?: string;
  voice_profile?: {
    tone?: string;
    energy?: string;
    style?: string;
    formality?: string;
  };
  signature_phrases?: {
    greeting?: string[];
    thinking_of_you?: string[];
    check_in?: string[];
    closing?: string[];
  };
  emoji_usage?: {
    frequency?: string;
    preferred?: string[];
    avoid?: string[];
    max_per_message?: number;
  };
  channel_styles?: Record<
    string,
    {
      format?: string;
      length?: string;
      tone?: string;
      sentences?: number[];
      structure?: Record<string, string>;
      signature?: string;
      opening?: string;
      pacing?: string;
      allows_silence?: boolean;
      example?: string;
    }
  >;
  trigger_templates?: {
    thinking_of_you?: {
      general?: string;
      after_tough_conversation?: string;
      celebration?: string;
    };
    gentle_check_in?: {
      regular?: string;
      after_absence?: string;
      supportive?: string;
    };
    milestone?: {
      anniversary?: string;
      growth_noticed?: string;
    };
  };
  relationship_adaptations?: Record<
    string,
    {
      formality?: string;
      opening_style?: string;
      closing_style?: string;
      can_reference_shared_history?: boolean;
      can_use_inside_jokes?: boolean;
      warmth?: string;
      depth?: string;
      frequency?: string;
    }
  >;
  specialty_triggers?: string[];
  do_not?: string[];
  always_do?: string[];
}
