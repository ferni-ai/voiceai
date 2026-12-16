/**
 * Second half of curated `core_seed` foundational life concepts (routines/habits,
 * goals/milestones, hobbies/joy, stressors/transitions, caregiving/home) plus the
 * unified `CORE_SEED_CONCEPTS` registry (~42 total concepts).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/core-seed-concepts
 */

import { type OntologyConcept } from './concept.js';
import { buildSeed, rel, seed, slot, type SeedSpec } from './core-seed-builder.js';
import { CORE_SEED_PART_A } from './core-seed-part-a.js';
import type { ConceptId } from './primitives.js';

const CORE_SEED_PART_B: readonly SeedSpec[] = [
  // 4 (cont.). Finance
  seed(
    'debt-management',
    'Debt Management',
    'Loan payoff plan, credit balance reduction, and interest relief.',
    'goal',
    'money',
    [
      rel('is_a', 'life-goal', 0.8),
      rel('part_of', 'financial-health', 0.9),
      rel('causes', 'life-stressor', 0.65),
    ],
    [slot('payoff_target_date', 'single', 'date', 'dates', true, 90)],
    'let_them_lead'
  ),
  seed(
    'major-purchase',
    'Major Purchase',
    'Significant planned purchase such as housing, vehicle, or tuition.',
    'event_frame',
    'money',
    [rel('part_of', 'financial-health', 0.8), rel('is_a', 'life-milestone', 0.7)],
    [slot('estimated_cost_usd', 'single', 'number', 'money', true, 60)],
    'let_them_lead'
  ),
  // 5. Routines & Habits (5)
  {
    slug: 'daily-routine',
    displayName: 'Daily Routine',
    description: 'Recurring daily cadence anchoring energy, focus, and rest.',
    coreEntityType: 'habit_pattern',
    defaultDomain: 'general',
    relations: [rel('enables', 'health-wellness', 0.8)],
    slots: [slot('cadence', 'single', 'string', 'general', true, 30)],
  },
  {
    slug: 'morning-ritual',
    displayName: 'Morning Ritual',
    description: 'Intentional start-of-day sequence setting tone and focus.',
    coreEntityType: 'habit_pattern',
    defaultDomain: 'practice',
    relations: [
      rel('is_a', 'daily-routine', 0.9),
      rel('enables', 'mental-wellbeing', 0.75),
      rel('analogous_to', 'evening-winddown', 0.8),
    ],
    slots: [slot('start_time', 'single', 'string', 'general', true, 30)],
  },
  {
    slug: 'evening-winddown',
    displayName: 'Evening Wind-Down',
    description: 'Pre-sleep decompression routine supporting restful sleep.',
    coreEntityType: 'habit_pattern',
    defaultDomain: 'practice',
    relations: [
      rel('is_a', 'daily-routine', 0.9),
      rel('enables', 'sleep-quality', 0.85),
      rel('analogous_to', 'morning-ritual', 0.8),
    ],
    slots: [slot('winddown_activity', 'multi', 'string', 'practice', false, 30)],
  },
  {
    slug: 'habit-loop',
    displayName: 'Habit Loop',
    description: 'Cue-routine-reward behavioral loop being built or reshaped.',
    coreEntityType: 'habit_pattern',
    defaultDomain: 'practice',
    relations: [rel('part_of', 'daily-routine', 0.85), rel('enables', 'life-goal', 0.8)],
    slots: [
      slot('cue_trigger', 'single', 'string', 'practice', true, 30),
      slot('streak_days', 'single', 'number', 'practice', true, 7),
    ],
  },
  {
    slug: 'mindfulness-practice',
    displayName: 'Mindfulness Practice',
    description: 'Meditation, breathwork, prayer, journaling, or contemplative pause.',
    coreEntityType: 'habit_pattern',
    defaultDomain: 'practice',
    relations: [
      rel('is_a', 'daily-routine', 0.85),
      rel('part_of', 'health-wellness', 0.8),
      rel('enables', 'mental-wellbeing', 0.9),
      rel('opposes', 'life-stressor', 0.8),
    ],
    slots: [slot('minutes_per_day', 'single', 'number', 'practice', true, 14)],
  },
  // 6. Goals & Milestones (5)
  {
    slug: 'life-goal',
    displayName: 'Life Goal',
    description: 'Meaningful desired future state aligned with personal values.',
    coreEntityType: 'goal',
    defaultDomain: 'general',
    relations: [],
    slots: [
      slot('target_date', 'single', 'date', 'dates', true, 90),
      slot('goal_phase', 'single', 'string', 'general', true, 30),
    ],
  },
  {
    slug: 'life-milestone',
    displayName: 'Life Milestone',
    description: 'Memorable turning point, achievement, graduation, or anniversary.',
    coreEntityType: 'event',
    defaultDomain: 'dates',
    relations: [rel('enables', 'celebration-moment', 0.85)],
    slots: [slot('milestone_date', 'single', 'date', 'dates', true)],
  },
  {
    slug: 'personal-commitment',
    displayName: 'Personal Commitment',
    description: 'Promise, errand, or concrete intention owned by caller or teammate.',
    coreEntityType: 'commitment',
    defaultDomain: 'work',
    relations: [rel('enables', 'life-goal', 0.8)],
    slots: [
      slot('due_date', 'single', 'date', 'dates', true, 14),
      slot('commitment_status', 'single', 'string', 'work', true, 14),
    ],
  },
  {
    slug: 'celebration-moment',
    displayName: 'Celebration Moment',
    description: 'Joyful win, birthday, or milestone worth marking and honoring.',
    coreEntityType: 'event_frame',
    defaultDomain: 'dates',
    relations: [rel('is_a', 'social-joy', 0.8)],
    slots: [slot('event_date', 'single', 'date', 'dates', true, 30)],
  },
  {
    slug: 'learning-growth',
    displayName: 'Learning & Growth',
    description: 'Skill building, study, reading, or personal mastery journey.',
    coreEntityType: 'goal',
    defaultDomain: 'general',
    relations: [rel('is_a', 'life-goal', 0.85), rel('enables', 'career-path', 0.75)],
    slots: [slot('subject_area', 'single', 'string', 'general', true, 180)],
  },
  // 7. Hobbies & Joy (4)
  {
    slug: 'hobby-creative',
    displayName: 'Hobby & Creative Play',
    description: 'Music, art, craft, cooking, reading, or restorative creative outlet.',
    coreEntityType: 'artifact',
    defaultDomain: 'general',
    relations: [rel('enables', 'mental-wellbeing', 0.8), rel('opposes', 'burnout-risk', 0.7)],
    slots: [slot('hobby_name', 'single', 'string', 'general', true, 180)],
  },
  {
    slug: 'social-joy',
    displayName: 'Social Joy',
    description: 'Gatherings, laughter, shared meals, and community belonging.',
    coreEntityType: 'event_frame',
    defaultDomain: 'people',
    relations: [rel('enables', 'mental-wellbeing', 0.85)],
    slots: [slot('gathering_date', 'single', 'date', 'dates', true, 14)],
  },
  {
    slug: 'travel-adventure',
    displayName: 'Travel & Adventure',
    description: 'Trips, vacations, outdoor exploration, and restorative getaways.',
    coreEntityType: 'event_frame',
    defaultDomain: 'dates',
    relations: [rel('is_a', 'social-joy', 0.7), rel('opposes', 'burnout-risk', 0.75)],
    slots: [
      slot('destination', 'single', 'string', 'general', true, 60),
      slot('departure_date', 'single', 'date', 'dates', true, 30),
    ],
  },
  {
    slug: 'pet-companionship',
    displayName: 'Pet Companionship',
    description: 'Beloved animal companion bringing daily routine and warmth.',
    coreEntityType: 'pet',
    defaultDomain: 'general',
    relations: [
      rel('is_a', 'relationship', 0.8),
      rel('part_of', 'home-sanctuary', 0.8),
      rel('enables', 'social-joy', 0.8),
    ],
    slots: [
      slot('pet_species', 'single', 'string', 'general', true),
      slot('pet_name', 'single', 'string', 'general', true),
    ],
  },
  // 8. Stressors & Transitions (4)
  {
    slug: 'life-stressor',
    displayName: 'Life Stressor',
    description: 'Recurring or acute pressure taxing energy, mood, or capacity.',
    coreEntityType: 'stressor_trigger',
    defaultDomain: 'health',
    defaultSensitivity: 'let_them_lead',
    relations: [rel('opposes', 'mental-wellbeing', 0.85)],
    slots: [slot('intensity', 'single', 'number', 'health', true, 14)],
  },
  {
    slug: 'burnout-risk',
    displayName: 'Burnout Risk',
    description: 'Compounding exhaustion from prolonged overextension and low recovery.',
    coreEntityType: 'stressor_trigger',
    defaultDomain: 'health',
    defaultSensitivity: 'let_them_lead',
    relations: [
      rel('is_a', 'life-stressor', 0.95),
      rel('opposes', 'sleep-quality', 0.8),
      rel('opposes', 'mental-wellbeing', 0.9),
    ],
    slots: [slot('warning_signal', 'multi', 'string', 'health', false, 14)],
  },
  {
    slug: 'life-transition',
    displayName: 'Life Transition',
    description: 'Major chapter shift such as moving, new family role, or reinvention.',
    coreEntityType: 'event_frame',
    defaultDomain: 'dates',
    relations: [rel('causes', 'life-stressor', 0.6), rel('enables', 'life-milestone', 0.8)],
    slots: [slot('transition_date', 'single', 'date', 'dates', true, 90)],
  },
  {
    slug: 'grief-loss',
    displayName: 'Grief & Loss',
    description: 'Bereavement, painful ending, or anniversary of profound loss.',
    coreEntityType: 'event_frame',
    defaultDomain: 'people',
    defaultSensitivity: 'let_them_lead',
    relations: [rel('is_a', 'life-transition', 0.85), rel('causes', 'life-stressor', 0.85)],
    slots: [slot('remembrance_date', 'single', 'date', 'dates', true)],
  },
  // 9. Caregiving & Home (3)
  {
    slug: 'home-sanctuary',
    displayName: 'Home Sanctuary',
    description: 'Living environment, household peace, and physical base.',
    coreEntityType: 'place',
    defaultDomain: 'general',
    relations: [rel('enables', 'sleep-quality', 0.7)],
    slots: [slot('living_arrangement', 'single', 'string', 'general', true)],
  },
  {
    slug: 'caregiving-role',
    displayName: 'Caregiving Role',
    description: 'Caring for children, aging parents, or loved ones in need.',
    coreEntityType: 'commitment',
    defaultDomain: 'people',
    defaultSensitivity: 'let_them_lead',
    relations: [
      rel('is_a', 'family-bond', 0.85),
      rel('part_of', 'home-sanctuary', 0.8),
      rel('enables', 'family-logistics', 0.8),
      rel('causes', 'life-stressor', 0.65),
    ],
    slots: [slot('care_recipient', 'multi', 'entity_ref', 'people', false, null, 'family-bond')],
  },
  {
    slug: 'family-logistics',
    displayName: 'Family Logistics',
    description: 'Household coordination, errands, schedules, and shared upkeep.',
    coreEntityType: 'commitment',
    defaultDomain: 'work',
    relations: [rel('part_of', 'home-sanctuary', 0.85), rel('is_a', 'personal-commitment', 0.75)],
    slots: [slot('coordination_cadence', 'single', 'string', 'work', true, 30)],
  },
];

/** Curated, immutable 42-concept foundational life ontology (`scope: 'core_seed'`). */
export const CORE_SEED_CONCEPTS: readonly OntologyConcept[] = [
  ...CORE_SEED_PART_A,
  ...CORE_SEED_PART_B,
].map(buildSeed);

export const CORE_SEED_CONCEPTS_BY_ID: ReadonlyMap<ConceptId, OntologyConcept> = new Map(
  CORE_SEED_CONCEPTS.map((concept) => [concept.id, concept])
);
