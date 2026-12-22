/**
 * Digital Twin Profile Types, Constants & Runtime State
 *
 * @module digital-twin-profile/types
 */

import type { CustomAgent } from '../../services/custom-agent.service.js';

export type ProfileSection =
  | 'intro'
  | 'background'
  | 'mannerisms'
  | 'communication'
  | 'values'
  | 'interests'
  | 'review';

export interface LifeChapter {
  id: string;
  title: string;
  years: string;
  description: string;
  keyMoments: string[];
}

export interface Mannerism {
  id: string;
  phrase: string;
  context: string;
  emotion?: string;
}

export interface TwinProfile {
  lifeChapters: LifeChapter[];
  keyRelationships: Array<{
    name: string;
    relationship: string;
    importance: string;
  }>;
  formativeExperiences: string[];
  signaturePhrases: Mannerism[];
  greetingStyle: string;
  farewellStyle: string;
  expressionsWhenHappy: string[];
  expressionsWhenSad: string[];
  expressionsWhenExcited: string[];
  expressionsWhenFrustrated: string[];
  communicationStyle: {
    formality: 'very_casual' | 'casual' | 'balanced' | 'formal' | 'very_formal';
    pace: 'very_fast' | 'fast' | 'moderate' | 'slow' | 'very_slow';
    verbosity: 'concise' | 'moderate' | 'detailed' | 'verbose';
    storytelling: boolean;
    usesMetaphors: boolean;
    askingQuestions: boolean;
    givingAdvice: boolean;
  };
  coreValues: string[];
  lifePhilosophy: string;
  whatMatters: string[];
  beliefs: string[];
  passions: string[];
  hobbies: string[];
  favoriteTopics: string[];
  thingsToAvoid: string[];
}

export const PROFILE_SECTIONS: readonly ProfileSection[] = [
  'intro',
  'background',
  'mannerisms',
  'communication',
  'values',
  'interests',
  'review',
];

export const COMMON_CORE_VALUES = [
  'Family',
  'Honesty',
  'Growth',
  'Creativity',
  'Adventure',
  'Kindness',
  'Independence',
  'Community',
  'Health',
  'Success',
  'Balance',
  'Authenticity',
  'Learning',
  'Connection',
  'Freedom',
  'Gratitude',
] as const;

export function createEmptyProfile(): TwinProfile {
  return {
    lifeChapters: [],
    keyRelationships: [],
    formativeExperiences: [],
    signaturePhrases: [],
    greetingStyle: '',
    farewellStyle: '',
    expressionsWhenHappy: [],
    expressionsWhenSad: [],
    expressionsWhenExcited: [],
    expressionsWhenFrustrated: [],
    communicationStyle: {
      formality: 'balanced',
      pace: 'moderate',
      verbosity: 'moderate',
      storytelling: false,
      usesMetaphors: false,
      askingQuestions: false,
      givingAdvice: false,
    },
    coreValues: [],
    lifePhilosophy: '',
    whatMatters: [],
    beliefs: [],
    passions: [],
    hobbies: [],
    favoriteTopics: [],
    thingsToAvoid: [],
  };
}

export interface TwinProfileState {
  profileModal: HTMLElement | null;
  currentAgent: CustomAgent | null;
  currentSection: ProfileSection;
  profile: TwinProfile;
}

export const profileState: TwinProfileState = {
  profileModal: null,
  currentAgent: null,
  currentSection: 'intro',
  profile: createEmptyProfile(),
};
