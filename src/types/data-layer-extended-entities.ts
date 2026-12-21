/**
 * Extended domain entity types for the L2 data-layer kernel contract.
 *
 * Extracted verbatim with inline documentation from `src/services/data-layer/types.ts`.
 *
 * @module types/data-layer-extended-entities
 */

export type ExtendedEntityType =
  // ═══════════════════════════════════════════════════════════════════════════
  // CAREER & PROFESSIONAL (8 types) - Peter/Alex's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'career_goal' // Career objectives
  | 'job_search' // Job search tracking
  | 'skill_development' // Skills being developed
  | 'professional_network' // Professional contacts
  | 'work_achievement' // Work accomplishments
  | 'career_reflection' // Career reflections
  | 'work_challenge' // Current work challenges
  | 'career_aspiration' // Long-term career dreams

  // ═══════════════════════════════════════════════════════════════════════════
  // WISDOM & PHILOSOPHY (8 types) - Nayan's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'life_thesis_component' // Life thesis elements
  | 'value_statement' // Articulated values
  | 'purpose_exploration' // Purpose discovery
  | 'wisdom_insight' // Wisdom captured
  | 'life_lesson' // Lessons learned
  | 'perspective_shift' // Paradigm shifts
  | 'existential_question' // Big questions pondered
  | 'legacy_thought' // Thoughts about legacy

  // ═══════════════════════════════════════════════════════════════════════════
  // SUPERHUMAN SERVICE ENTITIES (35+ types) - Phase 3 Unified Intelligence
  // ═══════════════════════════════════════════════════════════════════════════
  // Maya coaching intelligence
  | 'habit_dna' // DNA/deep structure of habits
  | 'friction_point' // Friction points in habit formation
  | 'tendency_profile' // Four Tendencies profile
  | 'keystone_habit' // Keystone habit observations
  | 'identity_statement' // Identity-based habit statements
  | 'setback_pattern' // Setback patterns in habits
  | 'habit_autopsy' // Post-mortem analysis of failed habits

  // Nayan wisdom services
  | 'paradox' // Paradoxes held without resolution
  | 'enough_statement' // "Enough" declarations
  | 'incubating_wisdom' // Wisdom that needs time to ripen
  | 'wisdom_pattern' // Recurring wisdom themes
  | 'legacy_statement' // Legacy/meaning goals
  | 'cyclical_pattern' // Seasonal/cyclical patterns

  // Jordan planning services
  | 'event_pattern' // Event patterns
  | 'guest_profile' // Guest intelligence profiles
  | 'detected_milestone' // Proactively detected milestones
  | 'event_meaning' // Meaning captured from events
  | 'celebration' // Celebration records
  | 'transition_signal' // Life transition signals

  // Peter analytics services
  | 'counterfactual' // Counterfactual analysis
  | 'pattern_prediction' // Pattern predictions
  | 'decision_score' // Decision scoring
  | 'correlation' // Correlation insights
  | 'anomaly' // Anomaly detection
  | 'insight' // General insights

  // Cross-persona services
  | 'anticipated_transition' // Anticipated life transitions
  | 'observation' // Superhuman observations

  // ═══════════════════════════════════════════════════════════════════════════
  // MISCELLANEOUS (10 types) - Various domains
  // ═══════════════════════════════════════════════════════════════════════════
  | 'travel_preference' // Travel style
  | 'bucket_list_item' // Bucket list
  | 'home_project' // Home improvement
  | 'creative_project' // Creative endeavors
  | 'learning_resource' // Learning materials
  | 'decision_record' // Major decisions made
  | 'conversation_thread' // Conversation history
  | 'visual_memory' // Visual memories/images shared
  | 'reminder' // Scheduled reminders
  | 'gift_idea' // Gift ideas for contacts

  // ═══════════════════════════════════════════════════════════════════════════
  // BETTER THAN HUMAN / SUPERHUMAN INTELLIGENCE (8 types) - What makes us 200%
  // ═══════════════════════════════════════════════════════════════════════════
  | 'voice_biomarker' // Emotion detected from voice patterns
  | 'session_summary' // Perfect recall of every conversation
  | 'pattern_insight' // Hidden patterns discovered in user behavior
  | 'behavioral_pattern' // Behavioral intelligence observations
  | 'cross_session_thread' // Connected topics across conversations
  | 'correlation_insight' // Hidden connections between life areas
  | 'protective_moment' // When we knew to stay silent
  | 'voice_recognition' // Voice profile for recognition

  // ═══════════════════════════════════════════════════════════════════════════
  // OUTREACH & ACTIONS (3 types) - Proactive outreach and call results
  // ═══════════════════════════════════════════════════════════════════════════
  | 'call_result' // On-behalf call outcomes
  | 'follow_up_action' // Actions to take after calls
  | 'scheduled_outreach' // Scheduled proactive outreach

  // ═══════════════════════════════════════════════════════════════════════════
  // LIFE STAGE TRANSITIONS (10 types) - Major life changes
  // ═══════════════════════════════════════════════════════════════════════════
  | 'new_parent' // New parent journey
  | 'empty_nest' // Empty nest transition
  | 'infidelity_recovery' // Infidelity processing
  | 'health_diagnosis' // Health condition journey
  | 'job_loss' // Unemployment navigation
  | 'sobriety' // Recovery/sobriety journey
  | 'sandwich_generation' // Dual caregiving
  | 'blended_family' // Blended family integration
  | 'coming_out' // LGBTQ+ journey
  | 'faith_transition' // Faith/spiritual transition

  // ═══════════════════════════════════════════════════════════════════════════
  // LOCATION & PLACES (3 types) - Geographic context
  // ═══════════════════════════════════════════════════════════════════════════
  | 'favorite_place' // Places user loves
  | 'location_memory' // Memories tied to locations
  | 'geographic_preference' // Travel/living preferences

  // ═══════════════════════════════════════════════════════════════════════════
  // PETS & ANIMALS (3 types) - Pet family members
  // ═══════════════════════════════════════════════════════════════════════════
  | 'pet' // Pet information
  | 'pet_health' // Pet health records
  | 'pet_milestone' // Pet milestones (birthdays, adoption days)

  // ═══════════════════════════════════════════════════════════════════════════
  // PROPERTY & VEHICLES (3 types) - Major assets
  // ═══════════════════════════════════════════════════════════════════════════
  | 'vehicle' // Vehicle information
  | 'home_maintenance' // Home upkeep tracking
  | 'property_asset' // Real estate and property

  // ═══════════════════════════════════════════════════════════════════════════
  // INSURANCE & LEGAL (2 types) - Life admin
  // ═══════════════════════════════════════════════════════════════════════════
  | 'insurance_policy' // Insurance policies
  | 'legal_document' // Wills, contracts, legal matters

  // ═══════════════════════════════════════════════════════════════════════════
  // CRISIS & SUPPORT (2 types) - Past support moments
  // ═══════════════════════════════════════════════════════════════════════════
  | 'crisis_episode' // Past crisis and resolution
  | 'support_received' // Help user received from others

  // ═══════════════════════════════════════════════════════════════════════════
  // USER CORRECTIONS & LEARNING (2 types) - When we learn from mistakes
  // ═══════════════════════════════════════════════════════════════════════════
  | 'user_correction' // When user corrects Ferni
  | 'implicit_preference' // Preferences inferred from behavior

  // ═══════════════════════════════════════════════════════════════════════════
  // OUTREACH HISTORY (3 types) - Tracking proactive communication
  // ═══════════════════════════════════════════════════════════════════════════
  | 'outreach_attempt' // All outreach attempts
  | 'outreach_response' // User responses to outreach
  | 'outreach_preference' // User outreach preferences

  // ═══════════════════════════════════════════════════════════════════════════
  // PERSONA INTERACTION (3 types) - Multi-agent preferences
  // ═══════════════════════════════════════════════════════════════════════════
  | 'persona_affinity' // Which persona user prefers
  | 'handoff_preference' // Handoff routing preferences
  | 'persona_interaction_history'; // History with each persona
