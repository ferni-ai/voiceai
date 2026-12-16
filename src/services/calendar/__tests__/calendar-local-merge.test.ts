import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isCalendarConfigured: vi.fn(async () => true),
  getValidAccessToken: vi.fn(async () => 'ya29.fake-token'),
  getGoogleEvents: vi.fn(),
  localDocs: [] as Array<{ id: string; data: () => Record<string, unknown> }>,
  getUnifiedEventsForDay: vi.fn(),
  getUnifiedEvents: vi.fn(),
}));

vi.mock('@google-cloud/firestore', () => ({
  Firestore: class {
    collection = () => ({
      where: () => ({
        limit: () => ({
          get: async () => ({ docs: mocks.localDocs }),
        }),
      }),
    });
  },
}));

vi.mock('../../identity/google-calendar-oauth.js', () => ({
  isCalendarConfigured: mocks.isCalendarConfigured,
  getValidAccessToken: mocks.getValidAccessToken,
  getEvents: mocks.getGoogleEvents,
  createEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
  getFreeBusy: vi.fn(),
}));

vi.mock('../unified-calendar-store.js', () => ({
  getEventsForDay: mocks.getUnifiedEventsForDay,
  getEvents: mocks.getUnifiedEvents,
  createEvent: vi.fn(),
  hasAnyProviderConnected: vi.fn(async () => false),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
}));

import { getEventsForDay, getEventsForWeek } from '../calendar-service.js';

describe('Calendar merged view (Google + Ferni local_calendar_events)', () => {
  const uid = 'u-cal-1';
  const day = new Date('2026-12-16T12:00:00.000Z');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(day);
    vi.clearAllMocks();
    mocks.localDocs = [];
    mocks.isCalendarConfigured.mockResolvedValue(true);
    mocks.getValidAccessToken.mockResolvedValue('ya29.fake-token');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('getEventsForDay merges Ferni-local events when Google Calendar is connected and deduplicates matching Google IDs', async () => {
    mocks.getGoogleEvents.mockResolvedValue([
      {
        id: 'g-1',
        summary: 'Team standup',
        start: { dateTime: '2026-12-16T15:00:00.000Z' },
        end: { dateTime: '2026-12-16T15:30:00.000Z' },
        status: 'confirmed',
      },
    ]);
    mocks.localDocs = [
      {
        id: 'local_voice_1',
        data: () => ({
          id: 'local_voice_1',
          userId: uid,
          title: 'Call Mom about dinner',
          startTime: '2026-12-16T13:00:00.000Z',
          endTime: '2026-12-16T13:30:00.000Z',
          isAllDay: false,
          attendees: [],
          status: 'confirmed',
        }),
      },
    ];
    mocks.getUnifiedEventsForDay.mockResolvedValue([
      {
        id: 'u-mirror',
        externalId: 'g-1',
        title: 'Team standup',
        startTime: new Date('2026-12-16T15:00:00.000Z'),
        endTime: new Date('2026-12-16T15:30:00.000Z'),
        isAllDay: false,
        attendees: [],
        status: 'confirmed',
        source: 'google',
      },
    ]);

    const events = await getEventsForDay(uid, day);

    expect(events.map((e) => ({ id: e.id, title: e.title }))).toEqual([
      { id: 'local_voice_1', title: 'Call Mom about dinner' },
      { id: 'g-1', title: 'Team standup' },
    ]);
  });

  it('getEventsForWeek also merges Ferni-local events when Google Calendar is connected', async () => {
    mocks.getGoogleEvents.mockResolvedValue([
      {
        id: 'g-week-1',
        summary: 'Dentist',
        start: { dateTime: '2026-12-17T18:00:00.000Z' },
        end: { dateTime: '2026-12-17T19:00:00.000Z' },
        status: 'confirmed',
      },
    ]);
    mocks.localDocs = [
      {
        id: 'local_voice_2',
        data: () => ({
          id: 'local_voice_2',
          userId: uid,
          title: 'Walk with Sam',
          startTime: '2026-12-16T17:00:00.000Z',
          endTime: '2026-12-16T17:45:00.000Z',
          isAllDay: false,
          attendees: [],
          status: 'confirmed',
        }),
      },
    ];
    mocks.getUnifiedEvents.mockResolvedValue([]);

    const events = await getEventsForWeek(uid, day);

    expect(events.map((e) => e.id)).toEqual(['local_voice_2', 'g-week-1']);
  });
});
