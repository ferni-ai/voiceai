/**
 * Wellbeing Dashboard Types & Constants
 *
 * @module wellbeing-dashboard/types
 */

import type { DimensionCard } from '../wellbeing-cards.js';

export interface WellbeingData {
  overallScore: number; // 0-100
  trend: 'improving' | 'stable' | 'declining';
}

export interface MoodCalendarEntry {
  date: string; // ISO date
  score: number; // 0-1
  note?: string;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  earnedAt: string;
  icon: string;
}

export interface Prediction {
  nextWeekForecast: string;
  riskFactors: string[];
}

export interface DashboardData {
  overall: WellbeingData;
  dimensions: DimensionCard[];
  calendar: MoodCalendarEntry[];
  achievements: Achievement[];
  prediction: Prediction | null;
  lastUpdated: string;
  /** Name keys of the dimensions nobody has talked about lately */
  quiet: string[];
}

/** i18n keys for human-friendly dimension names (resolve with t() where rendered) */
export const DIMENSION_NAME_KEYS: Record<string, string> = {
  mood: 'wellbeing.mood',
  anxiety: 'wellbeing.anxiety',
  energy: 'wellbeing.energy',
  worry: 'wellbeing.worry',
  loneliness: 'wellbeing.connection',
  hopefulness: 'wellbeing.hope',
  sleepQuality: 'wellbeing.sleep',
  motivation: 'wellbeing.motivation',
  meaningfulness: 'wellbeing.purpose',
};

/** Literal CSS token table owned by the facade for verbatim runtime CSS parity. */
export interface WellbeingCssTokens {
  cBgElev: string;
  cMuted: string;
  cInk75: string;
  cInk08: string;
  cWarm10: string;
  cWarm08: string;
  cWarm05: string;
  cWarm03: string;
  cBlk04: string;
  cWht90: string;
  cWht60: string;
  cWht40: string;
  cWht10: string;
  cWht08: string;
  cWht06: string;
  cDrk95: string;
  cDrk80: string;
  cDrk60: string;
  cFrn80: string;
  cFrn20: string;
  cFrn10: string;
  cFrn08: string;
  cFrn05: string;
  cFrn04: string;
  cFrn03: string;
  cPtr08: string;
  cPtr05: string;
  cPtr03: string;
  cMya60: string;
  cMya30: string;
  cMya10: string;
  cMya08: string;
  cMya05: string;
  cMya04: string;
  cMya03: string;
  cNyn70: string;
  cNyn10: string;
  cNyn08: string;
  cNyn05: string;
  cNyn04: string;
  cNyn03: string;
  cJck80: string;
  cSge80: string;
  cSge20: string;
  cSge15: string;
  cSge08: string;
  cGld50: string;
  cGld25: string;
  cGld15: string;
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  s5: string;
  s6: string;
  s7: string;
  ds1: string;
  ds2: string;
  ds3: string;
  ds4: string;
  ds5: string;
  eGentle: string;
  dFast: string;
  dNormal: string;
  dSlow: string;
  dEnt: string;
  t0: string;
  t01: string;
  t02: string;
  t03: string;
  t04: string;
  t06: string;
  t09: string;
  t12: string;
  t15: string;
  t18: string;
  t2: string;
  t25: string;
  t3: string;
  t4: string;
  t15s: string;
  f10: string;
  f11: string;
  f12: string;
  f13: string;
  f14: string;
  f15: string;
  f16: string;
  f22: string;
  f24: string;
  f28: string;
  f48: string;
}
