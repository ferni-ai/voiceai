/**
 * Icons and time-horizon definitions for Future Insights UI.
 *
 * @module ui/future-insights/horizons
 */

import { relationshipStageService } from '../../services/relationship-stage.service.js';
import type { TimeHorizon } from './types.js';

export const ICONS = {
  close:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  sparkles:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>',
  brain:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12 4.5a2.5 2.5 0 0 0-4.96-.44 2.5 2.5 0 0 0-2.96 3.08 3 3 0 0 0 .34 5.58 2.5 2.5 0 0 0 2.96 3.08A2.5 2.5 0 0 0 12 19.5Z"/><path d="M12 4.5a2.5 2.5 0 0 1 4.96-.44 2.5 2.5 0 0 1 2.96 3.08 3 3 0 0 1-.34 5.58 2.5 2.5 0 0 1-2.96 3.08A2.5 2.5 0 0 1 12 19.5Z"/><path d="M12 4.5v15"/></svg>',
  heart:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
  users:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  target:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>',
  shield:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><polygon points="12,2 15,9 22,9 17,14 19,22 12,17 5,22 7,14 2,9 9,9"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>',
  compass:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24,7.76 14.12,14.12 7.76,16.24 9.88,9.88"/></svg>',
  battery:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="1" y="6" width="18" height="12" rx="2"/><line x1="23" y1="10" x2="23" y2="14"/></svg>',
  milestone:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>',
  chevronLeft:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m15 18-6-6 6-6"/></svg>',
  chevronRight:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m9 18 6-6-6-6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
};

export function getTimeHorizons(): TimeHorizon[] {
  const metrics = relationshipStageService.getMetrics();
  const daysTogether = metrics.daysSinceFirstMeeting;

  return [
    {
      id: 'week-1',
      days: 7,
      labelKey: 'futureInsights.week1.label',
      taglineKey: 'futureInsights.week1.tagline',
      unlocked: daysTogether >= 7,
      insights: [
        {
          capabilityKey: 'futureInsights.commitmentKeeper.name',
          icon: ICONS.target,
          previewKey: 'futureInsights.commitmentKeeper.preview',
          exampleKey: 'futureInsights.commitmentKeeper.example',
        },
        {
          capabilityKey: 'futureInsights.relationshipNetwork.name',
          icon: ICONS.users,
          previewKey: 'futureInsights.relationshipNetwork.preview',
          exampleKey: 'futureInsights.relationshipNetwork.example',
        },
        {
          capabilityKey: 'futureInsights.emotionalFirstAid.name',
          icon: ICONS.shield,
          previewKey: 'futureInsights.emotionalFirstAid.preview',
          exampleKey: 'futureInsights.emotionalFirstAid.example',
        },
      ],
    },
    {
      id: 'month-1',
      days: 30,
      labelKey: 'futureInsights.month1.label',
      taglineKey: 'futureInsights.month1.tagline',
      unlocked: daysTogether >= 30,
      insights: [
        {
          capabilityKey: 'futureInsights.predictiveCoaching.name',
          icon: ICONS.brain,
          previewKey: 'futureInsights.predictiveCoaching.preview',
          exampleKey: 'futureInsights.predictiveCoaching.example',
        },
        {
          capabilityKey: 'futureInsights.capacityGuardian.name',
          icon: ICONS.battery,
          previewKey: 'futureInsights.capacityGuardian.preview',
          exampleKey: 'futureInsights.capacityGuardian.example',
        },
        {
          capabilityKey: 'futureInsights.valuesAlignment.name',
          icon: ICONS.compass,
          previewKey: 'futureInsights.valuesAlignment.preview',
          exampleKey: 'futureInsights.valuesAlignment.example',
        },
      ],
    },
    {
      id: 'month-3',
      days: 90,
      labelKey: 'futureInsights.month3.label',
      taglineKey: 'futureInsights.month3.tagline',
      unlocked: daysTogether >= 90,
      insights: [
        {
          capabilityKey: 'futureInsights.dreamKeeper.name',
          icon: ICONS.star,
          previewKey: 'futureInsights.dreamKeeper.preview',
          exampleKey: 'futureInsights.dreamKeeper.example',
        },
        {
          capabilityKey: 'futureInsights.lifeNarrative.name',
          icon: ICONS.book,
          previewKey: 'futureInsights.lifeNarrative.preview',
          exampleKey: 'futureInsights.lifeNarrative.example',
        },
        {
          capabilityKey: 'futureInsights.relationshipMilestones.name',
          icon: ICONS.milestone,
          previewKey: 'futureInsights.relationshipMilestones.preview',
          exampleKey: 'futureInsights.relationshipMilestones.example',
        },
      ],
    },
    {
      id: 'year-1',
      days: 365,
      labelKey: 'futureInsights.year1.label',
      taglineKey: 'futureInsights.year1.tagline',
      unlocked: daysTogether >= 365,
      insights: [
        {
          capabilityKey: 'futureInsights.seasonalAwareness.name',
          icon: ICONS.sun,
          previewKey: 'futureInsights.seasonalAwareness.preview',
          exampleKey: 'futureInsights.seasonalAwareness.example',
        },
        {
          capabilityKey: 'futureInsights.patternSynthesis.name',
          icon: ICONS.sparkles,
          previewKey: 'futureInsights.patternSynthesis.preview',
          exampleKey: 'futureInsights.patternSynthesis.example',
        },
        {
          capabilityKey: 'futureInsights.lifeCoaching.name',
          icon: ICONS.heart,
          previewKey: 'futureInsights.lifeCoaching.preview',
          exampleKey: 'futureInsights.lifeCoaching.example',
        },
      ],
    },
  ];
}
