/**
 * Practice Experience Step Definitions
 *
 * Step sequences for built-in guided practices and the default fallback flow.
 *
 * @module practice-experience/steps-data
 */

import type { PracticeStep } from './types.js';

export const PRACTICE_STEPS: Record<string, PracticeStep[]> = {
  'daily-check-in': [
    {
      id: 'intro',
      type: 'intro',
      titleKey: 'practiceExperience.dailyCheckin.title',
      contentKey: 'practiceExperience.dailyCheckin.intro.content',
      ferniMessageKey: 'practiceExperience.dailyCheckin.intro.ferniMessage',
    },
    {
      id: 'body-scan',
      type: 'prompt',
      titleKey: 'practiceExperience.dailyCheckin.bodyAwareness.title',
      contentKey: 'practiceExperience.dailyCheckin.bodyAwareness.content',
      placeholderKey: 'practiceExperience.dailyCheckin.bodyAwareness.placeholder',
      ferniMessageKey: 'practiceExperience.dailyCheckin.bodyAwareness.ferniMessage',
    },
    {
      id: 'emotional-check',
      type: 'reflection',
      titleKey: 'practiceExperience.dailyCheckin.emotionalLandscape.title',
      contentKey: 'practiceExperience.dailyCheckin.emotionalLandscape.content',
      placeholderKey: 'practiceExperience.dailyCheckin.emotionalLandscape.placeholder',
      ferniMessageKey: 'practiceExperience.dailyCheckin.emotionalLandscape.ferniMessage',
    },
    {
      id: 'intention',
      type: 'chat',
      titleKey: 'practiceExperience.dailyCheckin.settingIntention.title',
      contentKey: 'practiceExperience.dailyCheckin.settingIntention.content',
      ferniMessageKey: 'practiceExperience.dailyCheckin.settingIntention.ferniMessage',
    },
    {
      id: 'complete',
      type: 'completion',
      titleKey: 'practiceExperience.dailyCheckin.complete.title',
      contentKey: 'practiceExperience.dailyCheckin.complete.content',
      ferniMessageKey: 'practiceExperience.dailyCheckin.complete.ferniMessage',
    },
  ],

  'gratitude-practice': [
    {
      id: 'intro',
      type: 'intro',
      titleKey: 'practiceExperience.gratitudePractice.title',
      contentKey: 'practiceExperience.gratitudePractice.intro.content',
      ferniMessageKey: 'practiceExperience.gratitudePractice.intro.ferniMessage',
    },
    {
      id: 'breath',
      type: 'breathing',
      titleKey: 'practiceExperience.gratitudePractice.centeringBreath.title',
      contentKey: 'practiceExperience.gratitudePractice.centeringBreath.content',
      duration: 30,
      ferniMessageKey: 'practiceExperience.gratitudePractice.centeringBreath.ferniMessage',
    },
    {
      id: 'gratitude-1',
      type: 'gratitude',
      titleKey: 'practiceExperience.gratitudePractice.somethingSmall.title',
      contentKey: 'practiceExperience.gratitudePractice.somethingSmall.content',
      placeholderKey: 'practiceExperience.gratitudePractice.somethingSmall.placeholder',
      ferniMessageKey: 'practiceExperience.gratitudePractice.somethingSmall.ferniMessage',
    },
    {
      id: 'gratitude-2',
      type: 'gratitude',
      titleKey: 'practiceExperience.gratitudePractice.someoneYouAppreciate.title',
      contentKey: 'practiceExperience.gratitudePractice.someoneYouAppreciate.content',
      placeholderKey: 'practiceExperience.gratitudePractice.someoneYouAppreciate.placeholder',
      ferniMessageKey: 'practiceExperience.gratitudePractice.someoneYouAppreciate.ferniMessage',
    },
    {
      id: 'gratitude-3',
      type: 'gratitude',
      titleKey: 'practiceExperience.gratitudePractice.yourOwnResilience.title',
      contentKey: 'practiceExperience.gratitudePractice.yourOwnResilience.content',
      placeholderKey: 'practiceExperience.gratitudePractice.yourOwnResilience.placeholder',
      ferniMessageKey: 'practiceExperience.gratitudePractice.yourOwnResilience.ferniMessage',
    },
    {
      id: 'complete',
      type: 'completion',
      titleKey: 'practiceExperience.gratitudePractice.complete.title',
      contentKey: 'practiceExperience.gratitudePractice.complete.content',
      ferniMessageKey: 'practiceExperience.gratitudePractice.complete.ferniMessage',
    },
  ],

  'wind-down': [
    {
      id: 'intro',
      type: 'intro',
      titleKey: 'practiceExperience.windDown.title',
      contentKey: 'practiceExperience.windDown.intro.content',
      ferniMessageKey: 'practiceExperience.windDown.intro.ferniMessage',
    },
    {
      id: 'breath',
      type: 'breathing',
      titleKey: 'practiceExperience.windDown.calmingBreath.title',
      contentKey: 'practiceExperience.windDown.calmingBreath.content',
      duration: 45,
      ferniMessageKey: 'practiceExperience.windDown.calmingBreath.ferniMessage',
    },
    {
      id: 'release',
      type: 'reflection',
      titleKey: 'practiceExperience.windDown.lettingGo.title',
      contentKey: 'practiceExperience.windDown.lettingGo.content',
      placeholderKey: 'practiceExperience.windDown.lettingGo.placeholder',
      ferniMessageKey: 'practiceExperience.windDown.lettingGo.ferniMessage',
    },
    {
      id: 'celebrate',
      type: 'prompt',
      titleKey: 'practiceExperience.windDown.oneGoodThing.title',
      contentKey: 'practiceExperience.windDown.oneGoodThing.content',
      placeholderKey: 'practiceExperience.windDown.oneGoodThing.placeholder',
      ferniMessageKey: 'practiceExperience.windDown.oneGoodThing.ferniMessage',
    },
    {
      id: 'chat',
      type: 'chat',
      titleKey: 'practiceExperience.windDown.anythingOnYourMind.title',
      contentKey: 'practiceExperience.windDown.anythingOnYourMind.content',
      ferniMessageKey: 'practiceExperience.windDown.anythingOnYourMind.ferniMessage',
    },
    {
      id: 'complete',
      type: 'completion',
      titleKey: 'practiceExperience.windDown.complete.title',
      contentKey: 'practiceExperience.windDown.complete.content',
      ferniMessageKey: 'practiceExperience.windDown.complete.ferniMessage',
    },
  ],

  'weekly-review': [
    {
      id: 'intro',
      type: 'intro',
      titleKey: 'practiceExperience.weeklyReview.title',
      contentKey: 'practiceExperience.weeklyReview.intro.content',
      ferniMessageKey: 'practiceExperience.weeklyReview.intro.ferniMessage',
    },
    {
      id: 'highlights',
      type: 'reflection',
      titleKey: 'practiceExperience.weeklyReview.weekHighlights.title',
      contentKey: 'practiceExperience.weeklyReview.weekHighlights.content',
      placeholderKey: 'practiceExperience.weeklyReview.weekHighlights.placeholder',
      ferniMessageKey: 'practiceExperience.weeklyReview.weekHighlights.ferniMessage',
    },
    {
      id: 'challenges',
      type: 'reflection',
      titleKey: 'practiceExperience.weeklyReview.challengesFaced.title',
      contentKey: 'practiceExperience.weeklyReview.challengesFaced.content',
      placeholderKey: 'practiceExperience.weeklyReview.challengesFaced.placeholder',
      ferniMessageKey: 'practiceExperience.weeklyReview.challengesFaced.ferniMessage',
    },
    {
      id: 'lessons',
      type: 'chat',
      titleKey: 'practiceExperience.weeklyReview.whatYouLearned.title',
      contentKey: 'practiceExperience.weeklyReview.whatYouLearned.content',
      ferniMessageKey: 'practiceExperience.weeklyReview.whatYouLearned.ferniMessage',
    },
    {
      id: 'next-week',
      type: 'prompt',
      titleKey: 'practiceExperience.weeklyReview.lookingAhead.title',
      contentKey: 'practiceExperience.weeklyReview.lookingAhead.content',
      placeholderKey: 'practiceExperience.weeklyReview.lookingAhead.placeholder',
      ferniMessageKey: 'practiceExperience.weeklyReview.lookingAhead.ferniMessage',
    },
    {
      id: 'complete',
      type: 'completion',
      titleKey: 'practiceExperience.weeklyReview.complete.title',
      contentKey: 'practiceExperience.weeklyReview.complete.content',
      ferniMessageKey: 'practiceExperience.weeklyReview.complete.ferniMessage',
    },
  ],

  'brainstorm-session': [
    {
      id: 'intro',
      type: 'intro',
      titleKey: 'practiceExperience.brainstormSession.title',
      contentKey: 'practiceExperience.brainstormSession.intro.content',
      ferniMessageKey: 'practiceExperience.brainstormSession.intro.ferniMessage',
    },
    {
      id: 'define',
      type: 'prompt',
      titleKey: 'practiceExperience.brainstormSession.defineTheChallenge.title',
      contentKey: 'practiceExperience.brainstormSession.defineTheChallenge.content',
      placeholderKey: 'practiceExperience.brainstormSession.defineTheChallenge.placeholder',
      ferniMessageKey: 'practiceExperience.brainstormSession.defineTheChallenge.ferniMessage',
    },
    {
      id: 'explore',
      type: 'chat',
      titleKey: 'practiceExperience.brainstormSession.exploringTogether.title',
      contentKey: 'practiceExperience.brainstormSession.exploringTogether.content',
      ferniMessageKey: 'practiceExperience.brainstormSession.exploringTogether.ferniMessage',
    },
    {
      id: 'options',
      type: 'reflection',
      titleKey: 'practiceExperience.brainstormSession.possiblePaths.title',
      contentKey: 'practiceExperience.brainstormSession.possiblePaths.content',
      placeholderKey: 'practiceExperience.brainstormSession.possiblePaths.placeholder',
      ferniMessageKey: 'practiceExperience.brainstormSession.possiblePaths.ferniMessage',
    },
    {
      id: 'next-step',
      type: 'prompt',
      titleKey: 'practiceExperience.brainstormSession.theNextStep.title',
      contentKey: 'practiceExperience.brainstormSession.theNextStep.content',
      placeholderKey: 'practiceExperience.brainstormSession.theNextStep.placeholder',
      ferniMessageKey: 'practiceExperience.brainstormSession.theNextStep.ferniMessage',
    },
    {
      id: 'complete',
      type: 'completion',
      titleKey: 'practiceExperience.brainstormSession.complete.title',
      contentKey: 'practiceExperience.brainstormSession.complete.content',
      ferniMessageKey: 'practiceExperience.brainstormSession.complete.ferniMessage',
    },
  ],
};

// Default steps for unknown practices
export const DEFAULT_STEPS: PracticeStep[] = [
  {
    id: 'intro',
    type: 'intro',
    titleKey: 'practiceExperience.default.title',
    contentKey: 'practiceExperience.default.intro.content',
    ferniMessageKey: 'practiceExperience.default.intro.ferniMessage',
  },
  {
    id: 'chat',
    type: 'chat',
    titleKey: 'practiceExperience.default.chat.title',
    contentKey: 'practiceExperience.default.chat.content',
    ferniMessageKey: 'practiceExperience.default.chat.ferniMessage',
  },
  {
    id: 'complete',
    type: 'completion',
    titleKey: 'practiceExperience.default.complete.title',
    contentKey: 'practiceExperience.default.complete.content',
    ferniMessageKey: 'practiceExperience.default.complete.ferniMessage',
  },
];
