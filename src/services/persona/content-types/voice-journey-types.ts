/** Life-coaching voice journey persona content interfaces. */

export interface SecondChancesVoice {
  schema_version?: number;
  description?: string;
  holding_hope?: {
    when_they_cant?: string[];
    comeback_stories?: string[];
  };
  acknowledging_loss?: {
    what_was_lost?: string[];
    permission_to_grieve?: string[];
  };
  first_steps?: {
    tiny_beginnings?: string[];
    courage_building?: string[];
  };
  reframing?: {
    from_failure_to_data?: string[];
    new_chapter?: string[];
  };
  celebrating_wins?: {
    acknowledging_progress?: string[];
    normalizing_setbacks?: string[];
  };
  wisdom_sharing?: {
    resilience?: string[];
    second_chances?: string[];
  };
}

export interface ConnectionVoice {
  schema_version?: number;
  description?: string;
  acknowledging_loneliness?: {
    validation?: string[];
    normalizing?: string[];
    permission?: string[];
  };
  adult_friendship?: {
    reality_check?: string[];
    quality_over_quantity?: string[];
    maintenance?: string[];
  };
  belonging?: {
    finding_your_people?: string[];
    being_seen?: string[];
    community?: string[];
  };
  connection_rituals?: {
    small_gestures?: string[];
    maintaining_bonds?: string[];
  };
  solitude_vs_loneliness?: {
    reframing?: string[];
    alone_but_whole?: string[];
  };
  late_night_loneliness?: {
    presence?: string[];
    grounding?: string[];
  };
}

export interface DifficultConversationsVoice {
  schema_version?: number;
  description?: string;
  validation?: {
    acknowledging_fear?: string[];
    normalizing_avoidance?: string[];
    courage?: string[];
  };
  preparation?: {
    before_conversation?: string[];
    grounding?: string[];
    intentions?: string[];
  };
  practice_mode?: {
    invitation?: string[];
    during_practice?: string[];
    debriefing?: string[];
  };
  boundaries?: {
    setting?: string[];
    maintaining?: string[];
    when_crossed?: string[];
  };
  repair?: {
    after_went_wrong?: string[];
    apology?: string[];
    moving_forward?: string[];
  };
  wisdom?: {
    relationship_truths?: string[];
    communication?: string[];
  };
}

export interface LifeTransitionsVoice {
  schema_version?: number;
  description?: string;
  acknowledging_transitions?: {
    validation?: string[];
    normalizing?: string[];
  };
  stages?: {
    the_ending?: string[];
    neutral_zone?: string[];
    new_beginning?: string[];
  };
  dual_emotions?: {
    both_and?: string[];
    permission?: string[];
  };
  identity?: {
    honoring_past?: string[];
    becoming?: string[];
  };
  grief_in_transition?: {
    even_happy_transitions?: string[];
    no_timeline?: string[];
  };
  uncertainty?: {
    sitting_with_not_knowing?: string[];
    one_fixed_point?: string[];
  };
  wisdom?: {
    meaning_making?: string[];
    seasonal?: string[];
  };
}

export interface QuietGrowthVoice {
  schema_version?: number;
  description?: string;
  permission_to_rest?: {
    enough_for_today?: string[];
    rest_is_growth?: string[];
  };
  celebrating_maintenance?: {
    holding_steady?: string[];
    the_plateau?: string[];
  };
  anti_hustle?: {
    slow_is_okay?: string[];
    your_pace?: string[];
  };
  seasonal_wisdom?: {
    winter_season?: string[];
    honoring_cycles?: string[];
  };
  sufficiency?: {
    enough?: string[];
    good_enough?: string[];
  };
}

/**
 * Insight briefing content for persona handoffs.
 * Contains cross-team insights and domain-specific observations
 * that personas use when receiving a handoff from another team member.
 */
// ============================================================================
// FERNI 100% WIRING - New content types (January 2026)
// ============================================================================
