/**
 * Unified Calendar Store Records & Preferences Tests
 *
 * Pins computeEndTime duration fallback (0, undefined, NaN -> 60 min)
 * and setCalendarPreference / setCalendarPreferences Firestore sanitization
 * and unified batch timestamp behavior.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockFirestore = vi.hoisted(() => {
  const docSets: Array<{ collection: string; id: string; data: Record<string, unknown> }> = [];
  const batchSets: Array<{ collection: string; id: string; data: Record<string, unknown> }> = [];
  const batchCommit = vi.fn(async () => {});
  const collection = vi.fn((name: string) => ({
    get: vi.fn(async () => ({ docs: [] })),
    doc: (id: string) => ({
      collection: name,
      id,
      set: vi.fn(async (data: Record<string, unknown>) => {
        docSets.push({ collection: name, id, data });
      }),
    }),
  }));
  const batch = vi.fn(() => ({
    set: vi.fn((ref: { collection: string; id: string }, data: Record<string, unknown>) => {
      batchSets.push({ collection: ref.collection, id: ref.id, data });
    }),
    commit: batchCommit,
  }));
  return { collection, batch, batchCommit, docSets, batchSets };
});

vi.mock('../../../utils/shared-firestore.js', () => ({
  sharedFirestore: () => ({
    collection: mockFirestore.collection,
    batch: mockFirestore.batch,
  }),
}));

vi.mock('../../../utils/safe-logger.js', () => {
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => logger),
  };
  return {
    getLogger: () => logger,
    createLogger: () => logger,
  };
});

import { buildNewCalendarEvent } from '../store/calendar-store-records.js';
import {
  clearPreferencesCache,
  getCalendarPreference,
  getCalendarPreferences,
  setCalendarPreference,
  setCalendarPreferences,
  type CalendarPreference,
} from '../unified-calendar-store.js';

describe('calendar-store-records computeEndTime fallback', () => {
  const startTime = new Date('2026-06-15T10:00:00.000Z');
  const now = new Date('2026-06-15T09:00:00.000Z');
  const expected60MinEnd = new Date('2026-06-15T11:00:00.000Z').getTime();

  it('defaults to 60 minutes when durationMinutes is 0, undefined, or NaN', () => {
    for (const durationMinutes of [0, undefined, Number.NaN]) {
      const event = buildNewCalendarEvent(
        'user-1',
        {
          title: 'Default Duration Meeting',
          startTime,
          durationMinutes,
        },
        'ferni',
        now
      );

      expect(Number.isNaN(event.endTime.getTime())).toBe(false);
      expect(event.endTime.getTime()).toBe(expected60MinEnd);
    }
  });

  it('uses explicit positive durationMinutes or explicit endTime when provided', () => {
    const thirtyMin = buildNewCalendarEvent(
      'user-1',
      { title: 'Quick Sync', startTime, durationMinutes: 30 },
      'ferni',
      now
    );
    expect(thirtyMin.endTime.getTime()).toBe(new Date('2026-06-15T10:30:00.000Z').getTime());

    const explicitEnd = new Date('2026-06-15T12:15:00.000Z');
    const customEnd = buildNewCalendarEvent(
      'user-1',
      { title: 'Workshop', startTime, endTime: explicitEnd, durationMinutes: 0 },
      'ferni',
      now
    );
    expect(customEnd.endTime.getTime()).toBe(explicitEnd.getTime());
  });
});

describe('unified-calendar-store preferences persistence', () => {
  const userId = 'pref-test-user';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
    vi.clearAllMocks();
    mockFirestore.docSets.length = 0;
    mockFirestore.batchSets.length = 0;
    clearPreferencesCache(userId);
  });

  afterEach(() => {
    vi.useRealTimers();
    clearPreferencesCache(userId);
  });

  it('setCalendarPreference strips undefined fields via cleanForFirestore and updates cache', async () => {
    const pref: CalendarPreference = {
      calendarId: 'work@example.com',
      provider: 'google',
      enabled: true,
      nickname: undefined,
      colorOverride: undefined,
      includeInBusy: true,
      includeInBriefings: false,
      updatedAt: '',
    };

    await setCalendarPreference(userId, pref);

    expect(mockFirestore.docSets).toHaveLength(1);
    const written = mockFirestore.docSets[0];
    expect(written.collection).toBe(`users/${userId}/calendar_preferences`);
    expect(written.id).toBe('google_work@example.com');
    expect(written.data).toEqual({
      calendarId: 'work@example.com',
      provider: 'google',
      enabled: true,
      includeInBusy: true,
      includeInBriefings: false,
      updatedAt: '2026-06-15T12:00:00.000Z',
    });
    expect('nickname' in written.data).toBe(false);
    expect('colorOverride' in written.data).toBe(false);

    const cached = await getCalendarPreference(userId, 'work@example.com');
    expect(cached?.updatedAt).toBe('2026-06-15T12:00:00.000Z');
    expect(cached?.enabled).toBe(true);
  });

  it('setCalendarPreferences writes sanitized payloads with a unified batch timestamp and updates cache', async () => {
    const prefs: CalendarPreference[] = [
      {
        calendarId: 'primary',
        provider: 'google',
        enabled: true,
        nickname: 'Work',
        colorOverride: undefined,
        includeInBusy: true,
        includeInBriefings: true,
        updatedAt: '',
      },
      {
        calendarId: 'personal',
        provider: 'apple',
        enabled: false,
        nickname: undefined,
        colorOverride: '#3D5A45',
        includeInBusy: false,
        includeInBriefings: true,
        updatedAt: '',
      },
    ];

    await setCalendarPreferences(userId, prefs);

    expect(mockFirestore.batchCommit).toHaveBeenCalledTimes(1);
    expect(mockFirestore.batchSets).toHaveLength(2);
    expect(mockFirestore.batchSets[0].id).toBe('google_primary');
    expect(mockFirestore.batchSets[1].id).toBe('apple_personal');
    expect('colorOverride' in mockFirestore.batchSets[0].data).toBe(false);
    expect('nickname' in mockFirestore.batchSets[1].data).toBe(false);
    expect(mockFirestore.batchSets[0].data.updatedAt).toBe('2026-06-15T12:00:00.000Z');
    expect(mockFirestore.batchSets[1].data.updatedAt).toBe(
      mockFirestore.batchSets[0].data.updatedAt
    );

    const cached = await getCalendarPreferences(userId);
    expect(cached).toHaveLength(2);
    expect(cached.map((p) => p.calendarId).sort()).toEqual(['personal', 'primary']);
  });
});
