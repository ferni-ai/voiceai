/**
 * Sanctuary UI Constants (Categories, Icons, Greeting Keys)
 *
 * @module ui/sanctuary/constants
 */

import type { PracticeCategory, TimeContext } from './types.js';

export const CATEGORY_CONFIG: Record<
  PracticeCategory,
  { nameKey: string; icon: string; descriptionKey: string; color: string }
> = {
  ground: {
    nameKey: 'sanctuary.categoryGround',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 0 1 0 20"/><path d="M2 12h20"/></svg>`,
    descriptionKey: 'sanctuary.categoryGroundDescription',
    color: 'var(--color-ferni)',
  },
  reflect: {
    nameKey: 'sanctuary.categoryReflect',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
    descriptionKey: 'sanctuary.categoryReflectDescription',
    color: 'var(--color-maya)',
  },
  explore: {
    nameKey: 'sanctuary.categoryExplore',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    descriptionKey: 'sanctuary.categoryExploreDescription',
    color: 'var(--color-peter)',
  },
  connect: {
    nameKey: 'sanctuary.categoryConnect',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.42 4.58a5.4 5.4 0 0 0-7.65 0l-.77.78-.77-.78a5.4 5.4 0 0 0-7.65 7.65l.78.77L12 20.65l7.65-7.65.77-.77a5.4 5.4 0 0 0 0-7.65Z"/></svg>`,
    descriptionKey: 'sanctuary.categoryConnectDescription',
    color: 'var(--color-jordan)',
  },
  grow: {
    nameKey: 'sanctuary.categoryGrow',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>`,
    descriptionKey: 'sanctuary.categoryGrowDescription',
    color: 'var(--color-nayan)',
  },
};

export const INSIGHT_ICONS: Record<string, string> = {
  pattern: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>`,
  memory: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  observation: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  prediction: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v8"/><path d="m4.93 10.93 1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="m19.07 10.93-1.41 1.41"/><path d="M22 22H2"/><path d="m8 6 4-4 4 4"/><path d="M16 18a4 4 0 0 0-8 0"/></svg>`,
};

export const TIME_GREETINGS: Record<TimeContext['period'], string[]> = {
  morning: [
    'sanctuary.greetingMorning.0',
    'sanctuary.greetingMorning.1',
    'sanctuary.greetingMorning.2',
    'sanctuary.greetingMorning.3',
  ],
  afternoon: [
    'sanctuary.greetingAfternoon.0',
    'sanctuary.greetingAfternoon.1',
    'sanctuary.greetingAfternoon.2',
    'sanctuary.greetingAfternoon.3',
  ],
  evening: [
    'sanctuary.greetingEvening.0',
    'sanctuary.greetingEvening.1',
    'sanctuary.greetingEvening.2',
    'sanctuary.greetingEvening.3',
  ],
  night: [
    'sanctuary.greetingNight.0',
    'sanctuary.greetingNight.1',
    'sanctuary.greetingNight.2',
    'sanctuary.greetingNight.3',
  ],
};
