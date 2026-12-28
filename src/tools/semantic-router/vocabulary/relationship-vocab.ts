/**
 * Relationship Shared Vocabulary
 *
 * Personal, family, romantic, social, professional, and community relationship
 * terms that enrich semantic routing across tools.
 *
 * @module tools/semantic-router/vocabulary/relationship-vocab
 */

import { matchesAsWord } from './word-match.js';

export const RELATIONSHIP_VOCABULARY = {
  family_immediate: {
    terms: [
      'mom',
      'mother',
      'dad',
      'father',
      'parents',
      'son',
      'daughter',
      'child',
      'children',
      'kids',
    ],
    weight: 0.9,
    context: 'family',
    sentiment: 'personal',
  },
  family_extended: {
    terms: [
      'grandma',
      'grandmother',
      'grandpa',
      'grandfather',
      'grandparents',
      'aunt',
      'uncle',
      'cousin',
      'niece',
      'nephew',
      'sister',
      'brother',
      'sibling',
      'siblings',
      'in-laws',
      'mother-in-law',
      'father-in-law',
    ],
    weight: 0.85,
    context: 'family',
    sentiment: 'personal',
  },
  romantic: {
    terms: [
      'wife',
      'husband',
      'spouse',
      'partner',
      'boyfriend',
      'girlfriend',
      'fiance',
      'fiancee',
      'significant other',
      'SO',
      'bae',
      'love',
    ],
    weight: 0.9,
    context: 'romantic',
    sentiment: 'personal',
  },
  friends: {
    terms: [
      'friend',
      'friends',
      'best friend',
      'bestie',
      'bff',
      'buddy',
      'pal',
      'roommate',
      'housemate',
      'neighbor',
    ],
    weight: 0.8,
    context: 'social',
    sentiment: 'personal',
  },
  professional: {
    terms: [
      'boss',
      'manager',
      'supervisor',
      'coworker',
      'colleague',
      'employee',
      'team',
      'team member',
      'client',
      'customer',
      'mentor',
      'mentee',
    ],
    weight: 0.7,
    context: 'work',
    sentiment: 'professional',
  },
  services: {
    terms: [
      'doctor',
      'dentist',
      'therapist',
      'counselor',
      'lawyer',
      'accountant',
      'plumber',
      'electrician',
      'mechanic',
      'contractor',
      'bank',
      'pharmacy',
      'hospital',
      'clinic',
      'office',
    ],
    weight: 0.6,
    context: 'service',
    sentiment: 'transactional',
  },
  group_team: {
    terms: [
      'team',
      'our team',
      'the team',
      'group',
      'our group',
      'committee',
      'board',
      'department',
      'squad',
      'crew',
      'staff',
      'organization',
    ],
    weight: 0.7,
    context: 'group',
    sentiment: 'collective',
  },
  community: {
    terms: [
      'community',
      'neighborhood',
      'neighbors',
      'congregation',
      'church',
      'temple',
      'mosque',
      'synagogue',
      'parish',
      'local',
      'town',
    ],
    weight: 0.65,
    context: 'community',
    sentiment: 'collective',
  },
  social_group: {
    terms: [
      'book club',
      'support group',
      'meetup',
      'club',
      'class',
      'classmates',
      'alumni',
      'members',
      'fellow',
      'peers',
      'cohort',
      'circle of friends',
    ],
    weight: 0.7,
    context: 'social',
    sentiment: 'collective',
  },
} as const;

export const ALL_RELATIONSHIP_TERMS = new Set(
  Object.values(RELATIONSHIP_VOCABULARY).flatMap((v) => v.terms)
);

export function detectRelationshipContext(
  text: string
): { found: boolean; type: string; weight: number; context: string; sentiment: string } | null {
  const normalized = text.toLowerCase();

  for (const [type, vocab] of Object.entries(RELATIONSHIP_VOCABULARY)) {
    for (const term of vocab.terms) {
      if (matchesAsWord(term, normalized)) {
        return {
          found: true,
          type,
          weight: vocab.weight,
          context: vocab.context,
          sentiment: vocab.sentiment,
        };
      }
    }
  }

  return null;
}
