/**
 * The calendar job fetches connected calendars only when it can do something
 * with them: push available, or the user has calendar-triggered workflows.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let pushUp = false;
let workflowUsers: string[] = [];
const collections: string[] = [];
const getEvents = vi.fn(async (): Promise<unknown[]> => []);

const snap = (ids: string[]) => ({
  docs: ids.map((id) => ({
    id,
    data: () => ({ userId: id }),
    ref: { path: `users/${id}/calendar_providers/google`, parent: { parent: { id } } },
  })),
  size: ids.length,
});
const query = (name: string) => {
  collections.push(name);
  const q = {
    where: () => q,
    get: async () => snap(name === 'workflows' ? workflowUsers : ['cal-user']),
  };
  return q;
};

vi.mock('../../superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => ({ collection: query, collectionGroup: query }),
}));
// getUsersWithCalendarConnected() builds its own client.
vi.mock('@google-cloud/firestore', () => ({
  Firestore: class {
    collection = query;
    collectionGroup = query;
  },
}));
vi.mock('../../outreach/unified-delivery.js', () => ({
  getChannelStatus: vi.fn(async () => ({ push: { available: pushUp } })),
}));
vi.mock('../../calendar/unified-calendar-store.js', () => ({ getEvents }));
const listTokenUsers = vi.fn(async () => ['cal-user']);
vi.mock('../../identity/google-calendar-token-store.js', () => ({ listTokenUsers }));

const sendNotification = vi.fn(async () => true);
vi.mock('../../push-notifications.js', () => ({
  getPushNotificationsService: () => ({ sendNotification }),
}));
vi.mock('../../calendar/meeting-memory-service.js', () => ({
  enrichPreMeetingBriefing: vi.fn(async () => null),
}));

const { runCalendarTriggerCheck } = await import('../calendar-trigger-worker.js');
const { setMeetingDossierPort } = await import('../anticipatory-meeting-dossier.js');

beforeEach(() => {
  pushUp = false;
  workflowUsers = [];
  collections.length = 0;
  vi.clearAllMocks();
});

describe('runCalendarTriggerCheck', () => {
  it('fetches no calendars when push is off and nobody has calendar workflows', async () => {
    const result = await runCalendarTriggerCheck();
    expect(result).toEqual({ usersChecked: 0, push: false });
    expect(listTokenUsers).not.toHaveBeenCalled();
    expect(collections).not.toContain('calendar_providers');
    expect(getEvents).not.toHaveBeenCalled();
  });

  it('checks users with calendar workflows even without push', async () => {
    workflowUsers = ['wf-user'];
    const result = await runCalendarTriggerCheck();
    expect(result.usersChecked).toBe(1);
    expect(getEvents).toHaveBeenCalledWith('wf-user', expect.anything(), expect.anything());
  });

  it('includes calendar-connected users when push is available', async () => {
    pushUp = true;
    const result = await runCalendarTriggerCheck();
    expect(result.push).toBe(true);
    expect(listTokenUsers).toHaveBeenCalled();
    expect(result.usersChecked).toBeGreaterThan(0);
  });

  it('finds Google users in the encrypted store, not the retired root collection', async () => {
    pushUp = true;
    listTokenUsers.mockResolvedValueOnce(['google-only-user']);
    await runCalendarTriggerCheck();
    expect(collections).not.toContain('google_calendar_tokens');
    expect(getEvents).toHaveBeenCalledWith(
      'google-only-user',
      expect.anything(),
      expect.anything()
    );
  });

  it('writes 48h meeting-dossier dedupe only after push delivery succeeds', async () => {
    pushUp = true;
    listTokenUsers.mockResolvedValue(['u-dedupe']);
    const startSoon = new Date(Date.now() + 15 * 60 * 1000);
    const endSoon = new Date(startSoon.getTime() + 30 * 60 * 1000);
    getEvents.mockResolvedValue([
      {
        id: 'evt-dedupe-1',
        title: 'Sync with Sarah Chen',
        startTime: startSoon,
        endTime: endSoon,
        attendees: ['Sarah Chen <sarah.chen@example.com>'],
        provider: 'google',
      },
    ]);

    const markDedupe = vi.fn(async () => undefined);
    setMeetingDossierPort({
      loadInputs: async () => ({ openCommitments: [], waitingOnItems: [] }),
      hasDedupe: async () => false,
      markDedupe,
    });

    // Push failure must NOT write dedupe.
    sendNotification.mockResolvedValue(false);
    await runCalendarTriggerCheck();
    expect(sendNotification).toHaveBeenCalled();
    expect(markDedupe).not.toHaveBeenCalled();

    // Push success MUST write dedupe.
    sendNotification.mockResolvedValue(true);
    await runCalendarTriggerCheck();
    expect(markDedupe).toHaveBeenCalledWith('u-dedupe', 'evt-dedupe-1');
  });
});
