/**
 * Calendar Store Record Builders & Serializers
 *
 * Pure conversion, event factory, external-import merge, semantic-index payload,
 * and unified calendar view helpers for unified-calendar-store.
 *
 * @module services/calendar/store/calendar-store-records
 */

import type {
  CalendarEvent,
  CalendarProvider,
  CreateEventInput,
  ProviderConnection,
  StoredCalendarEvent,
  StoredProviderConnection,
  SyncStatus,
} from '../types.js';
import type { CalendarPreference, UnifiedCalendarView } from '../unified-calendar-store.js';

export function storedToEvent(stored: StoredCalendarEvent): CalendarEvent {
  return {
    ...stored,
    startTime: new Date(stored.startTime),
    endTime: new Date(stored.endTime),
    lastSyncAttempt: stored.lastSyncAttempt ? new Date(stored.lastSyncAttempt) : undefined,
    createdAt: new Date(stored.createdAt),
    updatedAt: new Date(stored.updatedAt),
  };
}

export function eventToStored(event: CalendarEvent): StoredCalendarEvent {
  return {
    ...event,
    startTime: event.startTime.toISOString(),
    endTime: event.endTime.toISOString(),
    lastSyncAttempt: event.lastSyncAttempt?.toISOString(),
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

export function storedToProvider(stored: StoredProviderConnection): ProviderConnection {
  return {
    ...stored,
    lastSyncedAt: stored.lastSyncedAt ? new Date(stored.lastSyncedAt) : undefined,
  };
}

function generateEventId(): string {
  return `evt_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
}

function computeEndTime(startTime: Date, endTime?: Date, durationMinutes?: number): Date {
  const mins = durationMinutes || 60;
  return endTime || new Date(startTime.getTime() + mins * 60 * 1000);
}

export function buildNewCalendarEvent(
  userId: string,
  input: CreateEventInput,
  source: CalendarProvider,
  now: Date
): CalendarEvent {
  const syncStatus: SyncStatus = source === 'ferni' ? 'local' : 'synced';
  return {
    id: generateEventId(),
    userId,
    title: input.title,
    description: input.description,
    location: input.location,
    startTime: input.startTime,
    endTime: computeEndTime(input.startTime, input.endTime, input.durationMinutes),
    isAllDay: input.isAllDay || false,
    attendees: input.attendees || [],
    status: 'confirmed',
    source,
    syncStatus,
    reminders: input.reminders || [{ method: 'popup', minutesBefore: 15 }],
    color: input.color,
    recurrence: input.recurrence,
    createdAt: now,
    updatedAt: now,
  };
}

export function buildUpdatedExternalEvent(
  existingEvent: CalendarEvent,
  eventData: Omit<CreateEventInput, 'syncTo'>,
  now: Date,
  etag?: string
): CalendarEvent {
  return {
    ...existingEvent,
    title: eventData.title,
    description: eventData.description,
    location: eventData.location,
    startTime: eventData.startTime,
    endTime: computeEndTime(eventData.startTime, eventData.endTime, eventData.durationMinutes),
    isAllDay: eventData.isAllDay || false,
    attendees: eventData.attendees || [],
    reminders: eventData.reminders || [],
    syncStatus: 'synced',
    lastSyncAttempt: now,
    updatedAt: now,
    etag,
  };
}

export function buildImportedCalendarEvent(
  userId: string,
  provider: CalendarProvider,
  externalId: string,
  externalCalendarId: string,
  eventData: Omit<CreateEventInput, 'syncTo'>,
  now: Date,
  etag?: string
): CalendarEvent {
  return {
    id: generateEventId(),
    userId,
    title: eventData.title,
    description: eventData.description,
    location: eventData.location,
    startTime: eventData.startTime,
    endTime: computeEndTime(eventData.startTime, eventData.endTime, eventData.durationMinutes),
    isAllDay: eventData.isAllDay || false,
    attendees: eventData.attendees || [],
    status: 'confirmed',
    source: provider,
    externalId,
    externalCalendarId,
    syncStatus: 'synced',
    lastSyncAttempt: now,
    reminders: eventData.reminders || [],
    color: eventData.color,
    createdAt: now,
    updatedAt: now,
    etag,
  };
}

export interface SelectedCalendarLike {
  id: string;
  name: string;
  enabled: boolean;
  primary: boolean;
  color?: string;
  owner?: string;
  canEdit?: boolean;
}

export function mergeCalendarsWithPreferences(
  googleCalendars: SelectedCalendarLike[],
  appleCalendars: SelectedCalendarLike[],
  outlookCalendars: SelectedCalendarLike[],
  preferences: CalendarPreference[]
): UnifiedCalendarView[] {
  const prefsMap = new Map<string, CalendarPreference>();
  for (const pref of preferences) {
    prefsMap.set(`${pref.provider}_${pref.calendarId}`, pref);
  }

  const allCalendars = [
    ...googleCalendars.map((c) => ({ ...c, provider: 'google' as CalendarProvider })),
    ...appleCalendars.map((c) => ({ ...c, provider: 'apple' as CalendarProvider })),
    ...outlookCalendars.map((c) => ({ ...c, provider: 'outlook' as CalendarProvider })),
  ];

  return allCalendars.map((cal): UnifiedCalendarView => {
    const pref = prefsMap.get(`${cal.provider}_${cal.id}`);
    return {
      id: cal.id,
      displayName: pref?.nickname || cal.name,
      originalName: cal.name,
      provider: cal.provider,
      enabled: pref?.enabled ?? cal.enabled,
      primary: cal.primary,
      color: pref?.colorOverride || cal.color,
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
