/**
 * Calendar preference types and unified multi-provider calendar view merger.
 *
 * @module calendar/unified-store/preferences-view
 */

import type { CalendarProvider } from '../types.js';

export interface CalendarPreference {
  calendarId: string;
  provider: CalendarProvider;
  enabled: boolean;
  nickname?: string;
  colorOverride?: string;
  includeInBusy: boolean;
  includeInBriefings: boolean;
  updatedAt: string;
}

export interface UnifiedCalendarView {
  id: string;
  displayName: string;
  originalName: string;
  provider: CalendarProvider;
  enabled: boolean;
  primary: boolean;
  color?: string;
  originalColor?: string;
  owner?: string;
  canEdit: boolean;
  includeInBusy: boolean;
  includeInBriefings: boolean;
  nickname?: string;
  colorOverride?: string;
}

interface ProviderSelectedCalendar {
  id: string;
  name: string;
  enabled: boolean;
  primary: boolean;
  color?: string;
  owner?: string;
  canEdit?: boolean;
}

function pickNonEmpty(override: string | undefined, fallback: string): string {
  return override !== undefined && override !== '' ? override : fallback;
}

function pickOptionalNonEmpty(
  override: string | undefined,
  fallback: string | undefined
): string | undefined {
  return override !== undefined && override !== '' ? override : fallback;
}

export function mergeUnifiedCalendarViews(
  googleCalendars: readonly ProviderSelectedCalendar[],
  appleCalendars: readonly ProviderSelectedCalendar[],
  outlookCalendars: readonly ProviderSelectedCalendar[],
  preferences: readonly CalendarPreference[]
): UnifiedCalendarView[] {
  const prefsMap = new Map<string, CalendarPreference>();
  for (const pref of preferences) {
    prefsMap.set(`${pref.provider}_${pref.calendarId}`, pref);
  }

  const allCalendars: Array<ProviderSelectedCalendar & { provider: CalendarProvider }> = [
    ...googleCalendars.map((c) => ({ ...c, provider: 'google' as const })),
    ...appleCalendars.map((c) => ({ ...c, provider: 'apple' as const })),
    ...outlookCalendars.map((c) => ({ ...c, provider: 'outlook' as const })),
  ];

  return allCalendars.map((cal): UnifiedCalendarView => {
    const pref = prefsMap.get(`${cal.provider}_${cal.id}`);
    return {
      id: cal.id,
      displayName: pickNonEmpty(pref?.nickname, cal.name),
      originalName: cal.name,
      provider: cal.provider,
      enabled: pref?.enabled ?? cal.enabled,
      primary: cal.primary,
      color: pickOptionalNonEmpty(pref?.colorOverride, cal.color),
      originalColor: cal.color,
      owner: cal.owner,
      canEdit: cal.canEdit ?? true,
      includeInBusy: pref?.includeInBusy ?? true,
      includeInBriefings: pref?.includeInBriefings ?? true,
      nickname: pref?.nickname,
      colorOverride: pref?.colorOverride,
    };
  });
}
