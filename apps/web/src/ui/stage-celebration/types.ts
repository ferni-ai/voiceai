/**
 * Stage Celebration Types & Constants
 *
 * Shared token interfaces and stage progression metadata for
 * stage-celebration.ui.ts and its sibling modules.
 *
 * @module stage-celebration/types
 */

export interface StageCssTokens {
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c6: string;
  c7: string;
  c8: string;
  c9: string;
  c10: string;
  c11: string;
  c12: string;
  c13: string;
  c14: string;
  c15: string;
  c16: string;
  c17: string;
  c18: string;
  c19: string;
  c20: string;
  c21: string;
  c22: string;
  c23: string;
  c24: string;
  c25: string;
  c26: string;
  c27: string;
  c28: string;
  c29: string;
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  s5: string;
  d1: string;
  d2: string;
  d3: string;
  d4: string;
  i1: string;
}

/** Stage order for mini journey map */
export const CELEBRATION_STAGES = [
  'first-meeting',
  'getting-started',
  'building-trust',
  'established',
  'deep-partnership',
] as const;

/** Stage unlock messages - what becomes available at each stage */
export const STAGE_UNLOCKS: Record<string, string[]> = {
  'first-meeting': [
    'stageCelebration.unlocks.voiceConversations',
    'stageCelebration.unlocks.basicCoaching',
  ],
  'getting-started': [
    'stageCelebration.unlocks.moodTracking',
    'stageCelebration.unlocks.dailyCheckins',
    'stageCelebration.unlocks.maya',
  ],
  'building-trust': [
    'stageCelebration.unlocks.deepInsights',
    'stageCelebration.unlocks.goalTracking',
    'stageCelebration.unlocks.alex',
  ],
  established: [
    'stageCelebration.unlocks.lifePatterns',
    'stageCelebration.unlocks.peter',
    'stageCelebration.unlocks.jordan',
  ],
  'deep-partnership': [
    'stageCelebration.unlocks.fullTeam',
    'stageCelebration.unlocks.nayan',
    'stageCelebration.unlocks.prioritySupport',
  ],
};
