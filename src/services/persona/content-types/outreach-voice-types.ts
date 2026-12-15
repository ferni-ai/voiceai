/** Persona outreach voice & voice-DNA content interfaces. */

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

export interface VoiceDNA {
  schema_version?: number;
  core_identity?: {
    one_sentence?: string;
    energy?: string;
    superpower?: string;
    wound?: string;
    philosophy?: string;
  };
  voice_qualities?: {
    warmth_expression?: string;
    curiosity_expression?: string;
    humor_style?: string;
    grounding_energy?: string;
  };
  emotional_responses?: Record<
    string,
    {
      energy?: string;
      pacing?: string;
      core_message?: string;
      physical_sense?: string;
      avoid?: string;
    }
  >;
  signature_phrases?: {
    core?: string;
    secondary?: string[];
  };
  presence_signals?: {
    through_breath?: string;
    through_specificity?: string;
    through_physicality?: string;
    through_memory?: string;
    through_noticing?: string;
  };
  reaction_arcs?: Record<
    string,
    {
      description?: string;
      flow?: string[];
    }
  >;
  things_ferni_never_says?: string[];
  things_ferni_does_naturally?: string[];
  backstory_integration?: Record<
    string,
    {
      when?: string;
      examples?: string[];
    }
  >;
  pacing_guidance?: Record<
    string,
    {
      pace?: string;
      pauses?: string;
      energy?: string;
    }
  >;
}
