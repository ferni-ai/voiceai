/**
 * Date matcher resolving active seasonal events from the catalog.
 * @module services/engagement/team-engagement/seasonal-matcher
 */

import type { SeasonalEvent } from '../team-engagement.js';
import { SEASONAL_EVENTS } from './seasonal-events.js';

export function resolveSeasonalEventForDate(today: Date): SeasonalEvent | null {
  const month = today.getMonth();
  const day = today.getDate();

  // New Year: Jan 1
  if (month === 0 && day === 1) {
    return {
      id: 'new_year',
      ...SEASONAL_EVENTS.new_year,
      startDate: new Date(today.getFullYear(), 0, 1),
      endDate: new Date(today.getFullYear(), 0, 1),
      userCelebrated: false,
    };
  }

  // Chinese New Year: roughly late Jan/early Feb (simplified)
  if (month === 0 && day >= 20 && day <= 31) {
    return {
      id: 'chinese_new_year',
      ...SEASONAL_EVENTS.chinese_new_year,
      startDate: new Date(today.getFullYear(), 0, 20),
      endDate: new Date(today.getFullYear(), 0, 31),
      userCelebrated: false,
    };
  }

  // International Women's Day: March 8
  if (month === 2 && day === 8) {
    return {
      id: 'international_womens_day',
      ...SEASONAL_EVENTS.international_womens_day,
      startDate: new Date(today.getFullYear(), 2, 8),
      endDate: new Date(today.getFullYear(), 2, 8),
      userCelebrated: false,
    };
  }

  // First day of Spring: March 20
  if (month === 2 && day === 20) {
    return {
      id: 'spring',
      ...SEASONAL_EVENTS.spring,
      startDate: new Date(today.getFullYear(), 2, 20),
      endDate: new Date(today.getFullYear(), 2, 20),
      userCelebrated: false,
    };
  }

  // Mother's Day: Second Sunday of May (approximate: May 8-14)
  if (month === 4 && day >= 8 && day <= 14 && today.getDay() === 0) {
    return {
      id: 'mothers_day',
      ...SEASONAL_EVENTS.mothers_day,
      startDate: today,
      endDate: today,
      userCelebrated: false,
    };
  }

  // Father's Day: Third Sunday of June (approximate: June 15-21)
  if (month === 5 && day >= 15 && day <= 21 && today.getDay() === 0) {
    return {
      id: 'fathers_day',
      ...SEASONAL_EVENTS.fathers_day,
      startDate: today,
      endDate: today,
      userCelebrated: false,
    };
  }

  // Summer Solstice: June 21
  if (month === 5 && day === 21) {
    return {
      id: 'summer_solstice',
      ...SEASONAL_EVENTS.summer_solstice,
      startDate: new Date(today.getFullYear(), 5, 21),
      endDate: new Date(today.getFullYear(), 5, 21),
      userCelebrated: false,
    };
  }

  // World Mental Health Day: October 10
  if (month === 9 && day === 10) {
    return {
      id: 'mental_health_day',
      ...SEASONAL_EVENTS.mental_health_day,
      startDate: new Date(today.getFullYear(), 9, 10),
      endDate: new Date(today.getFullYear(), 9, 10),
      userCelebrated: false,
    };
  }

  // Thanksgiving: Fourth Thursday of November (approximate: Nov 22-28)
  if (month === 10 && day >= 22 && day <= 28 && today.getDay() === 4) {
    return {
      id: 'thanksgiving',
      ...SEASONAL_EVENTS.thanksgiving,
      startDate: today,
      endDate: today,
      userCelebrated: false,
    };
  }

  // Winter Solstice: December 21
  if (month === 11 && day === 21) {
    return {
      id: 'winter_solstice',
      ...SEASONAL_EVENTS.winter_solstice,
      startDate: new Date(today.getFullYear(), 11, 21),
      endDate: new Date(today.getFullYear(), 11, 21),
      userCelebrated: false,
    };
  }

  return null;
}
