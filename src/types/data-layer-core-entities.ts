/**
 * Core domain entity types for the L2 data-layer kernel contract.
 *
 * Extracted verbatim with inline documentation from `src/services/data-layer/types.ts`.
 *
 * @module types/data-layer-core-entities
 */

export type CoreEntityType =
  // ═══════════════════════════════════════════════════════════════════════════
  // PRODUCTIVITY (6 types) - Maya's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'habit'
  | 'task'
  | 'routine'
  | 'bill'
  | 'medication'
  | 'package'

  // ═══════════════════════════════════════════════════════════════════════════
  // FINANCIAL (6 types) - Maya's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'budget'
  | 'savings_goal'
  | 'subscription'
  | 'spending_trigger'
  | 'investment'
  | 'debt'

  // ═══════════════════════════════════════════════════════════════════════════
  // LIFE DATA (6 types) - Jordan's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'milestone'
  | 'life_goal'
  | 'retirement_plan'
  | 'note'
  | 'journal'
  | 'trip'

  // ═══════════════════════════════════════════════════════════════════════════
  // TRUST SYSTEMS (13 types) - Core relationship building
  // ═══════════════════════════════════════════════════════════════════════════
  | 'commitment' // Promises made to/by user
  | 'boundary' // Topics NOT to bring up
  | 'growth_reflection' // Observed evolution in user
  | 'inside_joke' // Shared humor moments
  | 'small_win' // Celebrated efforts
  | 'thinking_of_you' // Proactive outreach moments
  | 'reading_between_lines' // What user didn't say
  | 'tonal_memory' // Voice/communication patterns
  | 'vulnerability_moment' // When user opened up
  | 'trust_milestone' // Relationship trust milestones
  | 'curiosity_mention' // Passing mentions to follow up on (NEW - Dec 2024)
  | 'between_session_thinking' // Continuous presence reflections (NEW - Dec 2024)
  | 'persona_growth' // How personas grow from user interaction (NEW - Dec 2024)
  | 'conversation_texture' // Feel/vibe of past conversations (NEW - Dec 2024)

  // ═══════════════════════════════════════════════════════════════════════════
  // SUPERHUMAN SERVICES (12 types) - "Better than Human" capabilities
  // ═══════════════════════════════════════════════════════════════════════════
  | 'dream' // Dream keeper entries
  | 'life_chapter' // Life narrative segments
  | 'values_alignment' // Values tracking
  | 'relationship_milestone' // Relationship tracker
  | 'capacity_state' // Burnout/energy tracking
  | 'seasonal_pattern' // Seasonal awareness
  | 'emotional_first_aid' // Crisis support moments
  | 'predictive_insight' // Predictive coaching
  | 'commitment_keeper' // Commitment tracking
  | 'relationship_network' // Social network mapping
  | 'conflict_memory' // Conflict resolution memory
  | 'recovery_milestone' // Recovery tracking

  // ═══════════════════════════════════════════════════════════════════════════
  // CALENDAR & SCHEDULING (8 types) - Alex's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'calendar_event' // Synced calendar events
  | 'meeting_memory' // Post-meeting notes
  | 'recurring_commitment' // Regular commitments
  | 'calendar_conflict' // Scheduling conflicts
  | 'meeting_prep' // Pre-meeting briefs
  | 'availability_pattern' // When user is available
  | 'time_block' // Blocked time for focus
  | 'deadline' // Important deadlines

  // ═══════════════════════════════════════════════════════════════════════════
  // CONTACTS & RELATIONSHIPS (10 types) - Alex's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'contact' // Contact entries
  | 'relationship_note' // Notes about relationships
  | 'gift_idea' // Gift suggestions
  | 'important_date' // Birthdays, anniversaries
  | 'contact_interaction' // Recent interactions
  | 'relationship_health' // Relationship quality
  | 'family_member' // Family-specific data
  | 'friend_memory' // Shared memories with friends
  | 'professional_contact' // Work relationships
  | 'communication_preference' // How they prefer to communicate

  // ═══════════════════════════════════════════════════════════════════════════
  // COACHING & GROWTH (10 types) - Ferni/Maya's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'coaching_insight' // AI coaching observations
  | 'breakthrough_moment' // Aha moments
  | 'stuck_pattern' // Recurring blockers
  | 'reframe_suggestion' // Perspective shifts offered
  | 'growth_edge' // Current growth areas
  | 'strength_identified' // User strengths
  | 'blind_spot' // Identified blind spots
  | 'accountability_item' // Accountability tracking
  | 'behavior_change' // Attempted behavior changes
  | 'motivation_insight' // What motivates user

  // ═══════════════════════════════════════════════════════════════════════════
  // HEALTH & WELLNESS (11 types) - Maya's domain
  // ═══════════════════════════════════════════════════════════════════════════
  | 'health_goal' // Health objectives
  | 'health_summary' // Daily health snapshots
  | 'sleep_pattern' // Sleep tracking
  | 'energy_level' // Energy throughout day
  | 'workout' // Exercise sessions
  | 'wellness_checkin' // Regular checkins
  | 'mental_health_note' // Mental health tracking
  | 'nutrition_goal' // Diet/nutrition
  | 'body_awareness' // Physical sensations/signals
  | 'stress_trigger' // What triggers stress
  | 'recovery_practice' // Self-care practices

  // ═══════════════════════════════════════════════════════════════════════════
  // EMOTIONAL & BEHAVIORAL (8 types) - Cross-persona
  // ═══════════════════════════════════════════════════════════════════════════
  | 'emotional_pattern' // Recurring emotional states
  | 'mood_trigger' // What triggers moods
  | 'coping_strategy' // How user copes
  | 'behavioral_trigger' // Behavioral patterns
  | 'decision_pattern' // How user decides
  | 'procrastination_pattern' // Procrastination triggers
  | 'anxiety_pattern' // Anxiety triggers
  | 'joy_trigger' // What brings joy

  // ═══════════════════════════════════════════════════════════════════════════
  // MEDIA & ENTERTAINMENT (12 types) - Cross-persona
  // ═══════════════════════════════════════════════════════════════════════════
  | 'music_preference' // Music tastes
  | 'emotional_song' // Songs tied to emotions
  | 'playlist_memory' // Playlist associations
  | 'book_highlight' // Book highlights/notes
  | 'reading_list' // Books user wants to read/is reading
  | 'reading_goal' // Reading objectives
  | 'podcast_insight' // Podcast takeaways
  | 'movie_preference' // Movie/TV preferences
  | 'game_preference' // Gaming preferences
  | 'content_recommendation' // Recommended content
  | 'media_memory' // Memories tied to media
  | 'creative_memory'; // Creative discoveries/preferences
