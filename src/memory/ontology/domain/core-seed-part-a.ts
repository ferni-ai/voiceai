/**
 * First half of curated `core_seed` foundational life concepts:
 * relationships, career/work, health/wellness, and finance.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/core-seed-part-a
 */

import { rel, seed, slot, type SeedSpec } from './core-seed-builder.js';

export const CORE_SEED_PART_A: readonly SeedSpec[] = [
  // 1. Relationships (5)
  seed(
    'relationship',
    'Relationship',
    'Enduring interpersonal bond with another person or companion.',
    'person',
    'people',
    [],
    [
      slot('relation_role', 'single', 'string', 'people', true),
      slot('closeness', 'single', 'number', 'people', true, 90),
    ]
  ),
  seed(
    'family-bond',
    'Family Bond',
    'Immediate or extended family tie carrying shared history and care.',
    'person',
    'people',
    [rel('is_a', 'relationship', 0.95)],
    [slot('family_role', 'single', 'string', 'people', true)]
  ),
  seed(
    'romantic-partnership',
    'Romantic Partnership',
    'Spouse, partner, or dating relationship.',
    'person',
    'people',
    [rel('is_a', 'relationship', 0.95), rel('enables', 'home-sanctuary', 0.7)],
    [slot('anniversary_date', 'single', 'date', 'dates', true)]
  ),
  seed(
    'friendship',
    'Friendship',
    'Chosen friend, confidant, or community peer.',
    'person',
    'people',
    [rel('is_a', 'relationship', 0.95), rel('enables', 'social-joy', 0.85)],
    [slot('shared_context', 'multi', 'string', 'people', false, 180)]
  ),
  seed(
    'professional-relationship',
    'Professional Relationship',
    'Manager, colleague, mentor, client, or collaborator.',
    'person',
    'work',
    [rel('is_a', 'relationship', 0.9), rel('part_of', 'career-path', 0.8)],
    [slot('work_relation', 'single', 'string', 'work', true)]
  ),
  // 2. Career & Work (5)
  seed(
    'career-path',
    'Career Path',
    'Long-arc vocational direction, livelihood, and professional growth.',
    'organization',
    'work',
    [rel('enables', 'financial-health', 0.8)],
    [slot('employer_name', 'single', 'string', 'work', true)]
  ),
  seed(
    'workplace-role',
    'Workplace Role',
    'Current job title, responsibilities, and team context.',
    'organization',
    'work',
    [rel('part_of', 'career-path', 0.9)],
    [
      slot('role_title', 'single', 'string', 'work', true),
      slot('work_schedule', 'single', 'string', 'work', true, 60),
    ]
  ),
  seed(
    'work-project',
    'Work Project',
    'Time-bounded professional deliverable, launch, or initiative.',
    'artifact',
    'work',
    [rel('part_of', 'workplace-role', 0.85), rel('is_a', 'personal-commitment', 0.7)],
    [
      slot('deadline_date', 'single', 'date', 'dates', true, 30),
      slot('project_status', 'single', 'string', 'work', true, 14),
    ]
  ),
  seed(
    'job-transition',
    'Job Transition',
    'Job search, interview loop, promotion, layoff, or role change.',
    'event_frame',
    'work',
    [
      rel('is_a', 'life-transition', 0.9),
      rel('part_of', 'career-path', 0.85),
      rel('enables', 'life-milestone', 0.75),
    ],
    [
      slot('target_role', 'single', 'string', 'work', true, 60),
      slot('interview_date', 'multi', 'date', 'dates', false, 14),
    ]
  ),
  seed(
    'work-stress',
    'Work Stress',
    'Sustained workplace overload, deadline pressure, or role friction.',
    'habit_pattern',
    'work',
    [
      rel('is_a', 'life-stressor', 0.9),
      rel('part_of', 'career-path', 0.75),
      rel('causes', 'burnout-risk', 0.8),
      rel('opposes', 'mental-wellbeing', 0.75),
    ],
    [slot('stressor_source', 'multi', 'string', 'work', false, 30)]
  ),
  // 3. Health & Wellness (6)
  seed(
    'health-wellness',
    'Health & Wellness',
    'Physical, mental, and preventative wellbeing.',
    'habit_pattern',
    'health',
    [],
    [slot('wellness_focus', 'multi', 'string', 'health', false, 60)],
    'let_them_lead'
  ),
  seed(
    'sleep-quality',
    'Sleep Quality',
    'Sleep duration, consistency, and restorative rest.',
    'habit_pattern',
    'health',
    [
      rel('part_of', 'health-wellness', 0.9),
      rel('enables', 'mental-wellbeing', 0.85),
      rel('opposes', 'burnout-risk', 0.8),
    ],
    [slot('sleep_hours', 'single', 'number', 'health', true, 7)]
  ),
  seed(
    'physical-fitness',
    'Physical Fitness',
    'Movement, exercise, athletic training, and strength.',
    'habit_pattern',
    'health',
    [
      rel('is_a', 'health-wellness', 0.9),
      rel('part_of', 'daily-routine', 0.75),
      rel('enables', 'sleep-quality', 0.75),
      rel('enables', 'mental-wellbeing', 0.8),
    ],
    [
      slot('activity_kind', 'multi', 'string', 'health', false, 60),
      slot('sessions_per_week', 'single', 'number', 'health', true, 14),
    ]
  ),
  seed(
    'nutrition-energy',
    'Nutrition & Energy',
    'Nourishment, hydration, meal rhythm, and daily energy.',
    'habit_pattern',
    'health',
    [rel('part_of', 'health-wellness', 0.85), rel('part_of', 'daily-routine', 0.7)],
    [slot('dietary_preference', 'multi', 'string', 'health', false, 180)]
  ),
  seed(
    'mental-wellbeing',
    'Mental Wellbeing',
    'Emotional steadiness, resilience, mood balance, and inner calm.',
    'habit_pattern',
    'health',
    [rel('part_of', 'health-wellness', 0.95)],
    [slot('support_practice', 'multi', 'string', 'health', false, 60)],
    'let_them_lead'
  ),
  seed(
    'medical-care',
    'Medical Care',
    'Clinical appointments, procedures, recovery, and checkups.',
    'event_frame',
    'health',
    [rel('part_of', 'health-wellness', 0.9)],
    [
      slot('appointment_date', 'single', 'date', 'dates', true, 30),
      slot('recovery_status', 'single', 'string', 'health', true, 21),
    ],
    'let_them_lead'
  ),
  // 4. Finance (3 here; remaining 2 in core-seed-concepts.ts)
  seed(
    'financial-health',
    'Financial Health',
    'Overall monetary stability, resilience, and stewardship.',
    'artifact',
    'money',
    [],
    [slot('financial_priority', 'multi', 'string', 'money', false, 90)],
    'let_them_lead'
  ),
  seed(
    'budgeting-cashflow',
    'Budgeting & Cashflow',
    'Monthly spending rhythm, bills, and cashflow awareness.',
    'habit_pattern',
    'money',
    [rel('part_of', 'financial-health', 0.9), rel('part_of', 'daily-routine', 0.6)],
    [slot('budget_usd', 'single', 'number', 'money', true, 30)],
    'let_them_lead'
  ),
  seed(
    'savings-goal',
    'Savings Goal',
    'Targeted reserve, emergency fund, or long-term savings milestone.',
    'goal',
    'money',
    [
      rel('is_a', 'life-goal', 0.9),
      rel('part_of', 'financial-health', 0.9),
      rel('enables', 'major-purchase', 0.8),
    ],
    [
      slot('target_usd', 'single', 'number', 'money', true, 90),
      slot('target_date', 'single', 'date', 'dates', true, 90),
    ],
    'let_them_lead'
  ),
];
