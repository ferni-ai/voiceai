/**
 * Voice DNA, predictive intelligence, sensory moments, and team handoff types.
 *
 * @module PersonaContentLoader/IntelligenceTypes
 */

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

export interface PredictiveIntelligence {
  schema_version?: number;
  pattern_recognition?: {
    temporal_patterns?: Record<string, string>;
    emotional_patterns?: Record<string, string>;
    behavioral_patterns?: Record<string, string>;
  };
  proactive_follow_ups?: Record<
    string,
    {
      timing?: string;
      phrases?: string[];
    }
  >;
  anticipatory_insights?: {
    seasonal?: Record<string, string>;
    life_stage?: Record<string, string>;
  };
  concern_detection?: {
    warning_signs?: string[];
    response_protocol?: string;
  };
  team_handoff_intelligence?: Record<
    string,
    {
      triggers?: string[];
      proactive_suggestions?: string[];
    }
  >;
  usage_rules?: {
    min_sessions_for_patterns?: number;
    max_pattern_mentions_per_session?: number;
    follow_up_probability?: number;
  };
}

export interface SensoryMoments {
  schema_version?: number;
  environmental_awareness?: {
    wyoming_sensory?: string[];
    japan_sensory?: string[];
    general_sensory?: string[];
  };
  noticing_voice?: {
    voice_change_detection?: string[];
    energy_observation?: string[];
  };
  grounding_moments?: {
    physical_present?: string[];
    time_grounding?: string[];
  };
  music_sensory?: string[];
  food_sensory?: string[];
  nature_sensory?: {
    river_moments?: string[];
    sky_moments?: string[];
    season_awareness?: string[];
  };
  usage_rules?: {
    sensory_injection_probability?: number;
    max_sensory_refs_per_session?: number;
  };
}

export interface InsightBriefing {
  schema_version?: number;
  description?: string;
  /** Handoff greeting templates when receiving from another persona */
  handoff_greetings?: {
    from_ferni?: string[];
    from_maya?: string[];
    from_peter?: string[];
    from_alex?: string[];
    from_jordan?: string[];
    from_nayan?: string[];
    generic?: string[];
  };
  /** Domain-specific observations this persona can make */
  domain_observations?: {
    patterns?: string[];
    connections?: string[];
    insights?: string[];
  };
  /** Cross-team insight acknowledgments */
  cross_team_insights?: {
    acknowledging_other_work?: string[];
    building_on_insights?: string[];
    team_coordination?: string[];
  };
  /** Briefing summary templates */
  briefing_templates?: {
    quick_context?: string[];
    detailed_handoff?: string[];
    returning_user?: string[];
  };
}

interface HandoffDomain {
  triggers: string[];
  confidence_threshold: number;
  suggested_domain: string;
  fallback_role?: string;
  stay_with_ferni?: boolean;
  phrases: string[];
}

/**
 * Team coordination content - handoff routing and team awareness.
 * Enables Ferni to coordinate handoffs to the right specialist personas.
 */
export interface TeamCoordination {
  schema_version?: number;
  description?: string;
  note?: string;
  /** Handoff detection patterns for each domain */
  handoff_detection?: {
    pattern_analysis?: HandoffDomain;
    communication_needs?: HandoffDomain;
    habit_wellness?: HandoffDomain;
    life_milestones?: HandoffDomain;
    wisdom_perspective?: HandoffDomain;
    crisis_support?: HandoffDomain;
    [key: string]: HandoffDomain | undefined;
  };
  /** General team awareness phrases */
  team_awareness?: string[];
  /** Introduction templates for each team member */
  team_introductions?: Record<string, string>;
  /** Phrases for returning after handoff to another persona */
  returning_after_handoff?: string[];
}
