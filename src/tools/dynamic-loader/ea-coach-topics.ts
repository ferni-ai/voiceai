/**
 * Dynamic Tool Loader — Executive Assistant & Elite Coach Domain Mappings.
 *
 * Unlocks core EA and coaching domains that were previously unreachable or
 * misrouted in `topic-mappings.ts` (while respecting `NEVER_FINDABLE_DOMAINS`
 * and keeping `travel`/`transportation` under `travel-topics.ts`).
 *
 * @module tools/dynamic-loader/ea-coach-topics
 */

import type { ToolDomain } from '../registry/types.js';

export const EA_COACH_TOPICS: Record<string, ToolDomain[]> = {
  // Health & Energy (pair `health` + `capacity-monitoring` with `wellness`)
  health: ['health', 'wellness'],
  healthy: ['health', 'wellness', 'habits'],
  medication: ['health', 'wellness'],
  medications: ['health', 'wellness'],
  doctor: ['health', 'wellness', 'calendar'],
  sleep: ['health', 'wellness', 'habits', 'capacity-monitoring'],
  exercise: ['health', 'wellness', 'habits'],
  workout: ['health', 'wellness', 'habits'],
  fitness: ['health', 'wellness', 'habits'],
  nutrition: ['health', 'wellness', 'meal-planning'],
  'meal plan': ['meal-planning', 'health'],
  burnout: ['capacity-monitoring', 'burnout-recovery', 'health'],
  overwhelmed: ['capacity-monitoring', 'burnout-recovery', 'self-compassion'],
  capacity: ['capacity-monitoring', 'ceo-coaching'],

  // Executive Assistant: Projects, Email Intelligence, Documents, Workflows, Legal/Admin
  project: ['projects', 'productivity'],
  projects: ['projects', 'productivity'],
  email: ['email-intelligence', 'communication', 'productivity', 'scheduling'],
  emails: ['email-intelligence', 'communication', 'productivity', 'scheduling'],
  inbox: ['email-intelligence', 'communication'],
  document: ['documents', 'legal-admin'],
  documents: ['documents', 'legal-admin'],
  warranty: ['documents', 'legal-admin'],
  passport: ['documents', 'legal-admin'],
  insurance: ['legal-admin', 'documents'],
  'estate plan': ['legal-admin'],
  workflow: ['workflows', 'productivity'],
  workflows: ['workflows', 'productivity'],
  automate: ['workflows', 'routines'],
  undo: ['workflows'],

  // Career, CEO Coaching, Decisions, Commitments & Strategy
  career: ['career', 'life-planning'],
  promotion: ['career', 'ceo-coaching', 'life-planning'],
  interview: ['career', 'communication', 'life-planning'],
  networking: ['career', 'communication'],
  'ceo coach': ['ceo-coaching'],
  executive: ['ceo-coaching', 'career'],
  blocker: ['ceo-coaching', 'projects'],
  blockers: ['ceo-coaching', 'projects'],
  priority: ['ceo-coaching', 'productivity'],
  priorities: ['ceo-coaching', 'productivity'],
  decision: ['decisions', 'ceo-coaching'],
  decisions: ['decisions', 'ceo-coaching'],
  'decision journal': ['decisions'],
  'post mortem': ['decisions'],
  commitment: ['commitment-tracking', 'productivity'],
  commitments: ['commitment-tracking', 'productivity'],
  accountability: ['commitment-tracking', 'habits'],
  'life thesis': ['life-thesis', 'decisions'],
  'life synthesis': ['life-synthesis', 'insights'],

  // Family, Home, Smart Home & Social Events
  family: ['family', 'relationships'],
  parent: ['family', 'relationships'],
  parents: ['family', 'relationships'],
  kids: ['family', 'relationships'],
  children: ['family', 'relationships'],
  home: ['home', 'life-planning'],
  house: ['home', 'life-planning'],
  moving: ['home', 'life-planning'],
  birthday: ['social-events', 'awareness', 'relationships'],
  anniversary: ['social-events', 'awareness', 'relationships'],
  gift: ['social-events', 'relationships'],

  // Dedicated Emotional / Coaching Domains
  boundary: ['boundaries', 'relationships'],
  boundaries: ['boundaries', 'relationships'],
  procrastinate: ['procrastination', 'habits', 'self-compassion'],
  procrastinating: ['procrastination', 'habits', 'self-compassion'],
  divorce: ['divorce', 'relationships', 'grief'],
  dating: ['dating', 'relationships'],
  anger: ['anger', 'self-compassion', 'relationships'],
  angry: ['anger', 'self-compassion', 'relationships'],
  shame: ['shame', 'self-compassion', 'vulnerability'],
  addiction: ['sobriety', 'habits', 'self-compassion'],
  alcohol: ['sobriety', 'habits', 'wellness'],
  sober: ['sobriety', 'habits'],
};
