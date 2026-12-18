/**
 * Ritual Builder Types & Formatting Helpers
 *
 * @module ritual-builder/types
 */

import { t } from '../../i18n/index.js';
import type { ICONS } from '../engagement-components.js';

export interface CustomRitual {
  name: string;
  description: string;
  duration: string;
  frequency: 'daily' | 'weekday' | 'weekend' | 'weekly';
  preferredTime: 'morning' | 'afternoon' | 'evening' | 'anytime';
  personaId?: string;
  prompt?: string;

  // Calendar integration
  scheduleInCalendar?: boolean;
  specificTime?: { hour: number; minute: number };
  reminderMinutes?: number[];
}

export interface TimeSuggestion {
  time: string;
  hour: number;
  minute: number;
  dayOfWeek: string;
  confidence: number;
  reasoning: string;
  freeMinutes: number;
}

export interface RitualBuilderUICallbacks {
  onClose?: () => void;
  onSave?: (ritual: CustomRitual) => void;
}

export interface RitualTemplate {
  name: string;
  icon: keyof typeof ICONS;
  humanName: string;
  defaults: Partial<CustomRitual>;
  keystonePotential: number;
  habitLoop: {
    cue: string;
    routine: string;
    reward: string;
  };
  stacksWellWith: string[];
  tinyVersion: string;
  outcomePreview: string;
  mayaGuidance: string;
}

export function createDefaultRitual(): CustomRitual {
  return {
    name: '',
    description: '',
    duration: '2 min',
    frequency: 'daily',
    preferredTime: 'morning',
    scheduleInCalendar: false,
    reminderMinutes: [5],
  };
}

export function formatTime(hour: number, minute: number): string {
  const period = hour >= 12 ? t('rituals.time.pm', 'PM') : t('rituals.time.am', 'AM');
  const displayHour = hour % 12 || 12;
  const displayMinute = String(minute).padStart(2, '0');
  return `${displayHour}:${displayMinute} ${period}`;
}

export function parseDurationToMinutes(duration: string): number {
  const match = duration.match(/(\d+)\s*(min|sec)/i);
  if (!match) return 5;
  const valueStr = match[1];
  const unitStr = match[2];
  if (!valueStr || !unitStr) return 5;
  const value = parseInt(valueStr, 10);
  const unit = unitStr.toLowerCase();
  return unit === 'sec' ? Math.ceil(value / 60) : value;
}
