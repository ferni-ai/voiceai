/**
 * API calls wait for Firebase Auth's first answer, and per-person work started
 * at load uses the signed-in uid (app audit 2026-11-16, item 6).
 *
 * Before: utils/api.ts raced initAuth() against a setTimeout it never cleared,
 * so "Auth init timed out after 5s" was logged 5 s into every load even when a
 * restored session had answered in milliseconds; and app.ts started team
 * insights and voice events with appState's device id, so a signed-in user's
 * GET /api/team-insights carried ?userId=device_....
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const warn = vi.fn();
let uid: string | null = null;
/** Auth's first answer: the persisted session by default, or signed out with `null`. */
let answerAuth: (user?: string | null) => void = () => undefined;
const initAuth = vi.fn(
  () =>
    new Promise<void>((resolve) => {
      answerAuth = (user = 'uid-signed-in') => {
        uid = user; // the persisted session, restored by the SDK
        resolve();
      };
    })
);
type AuthListener = (state: { uid: string | null }) => void;
const authListeners = new Set<AuthListener>();
/** A later sign-in or sign-out, as firebase-auth.service notifies it. */
const authChanges = (next: string | null) => {
  uid = next;
  [...authListeners].forEach((listener) => listener({ uid: next }));
};
const initCrossTeamNotifications = vi.fn();
const disposeCrossTeamNotifications = vi.fn();
const initVoiceEvents = vi.fn();
const disposeVoiceEvents = vi.fn();

vi.mock('../../src/utils/logger.js', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() }),
}));
vi.mock('../../src/services/firebase-auth.service.js', () => ({
  initAuth: () => initAuth(),
  getFirebaseUid: () => uid,
  getAuthToken: async () => (uid ? `token-for-${uid}` : null),
  onAuthStateChange: (listener: AuthListener) => {
    authListeners.add(listener);
    listener({ uid }); // like the real one: called at once with the current state
    return () => authListeners.delete(listener);
  },
}));
vi.mock('../../src/services/cross-team-notifications.service.js', () => ({
  initCrossTeamNotifications: (id: string) => initCrossTeamNotifications(id),
  disposeCrossTeamNotifications: () => disposeCrossTeamNotifications(),
}));
vi.mock('../../src/services/voice-events.service.js', () => ({
  initVoiceEvents: (id: string) => initVoiceEvents(id),
  disposeVoiceEvents: () => disposeVoiceEvents(),
}));

const timedOut = () => warn.mock.calls.filter(([msg]) => String(msg).includes('timed out'));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  warn.mockReset();
  initAuth.mockClear();
  initCrossTeamNotifications.mockReset();
  disposeCrossTeamNotifications.mockReset();
  initVoiceEvents.mockReset();
  disposeVoiceEvents.mockReset();
  uid = null;
  authListeners.clear();
  localStorage.clear();
  localStorage.setItem('voiceai_deviceId', 'device_1794062223025_test');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('auth-ready API headers', () => {
  it('waits for a restored session and logs no timeout once auth has answered', async () => {
    const { getApiHeadersAsync } = await import('../../src/utils/api.js');
    const pending = getApiHeadersAsync();
    await vi.advanceTimersByTimeAsync(300);
    answerAuth();
    const headers = (await pending) as Record<string, string>;

    expect(headers['Authorization']).toBe('Bearer token-for-uid-signed-in');
    expect(headers['X-User-Id']).toBe('uid-signed-in');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(timedOut()).toHaveLength(0);
  });

  it('still bounds the wait when auth never answers', async () => {
    const { getApiHeadersAsync } = await import('../../src/utils/api.js');
    const pending = getApiHeadersAsync();
    await vi.advanceTimersByTimeAsync(5_000);
    const headers = (await pending) as Record<string, string>;

    expect(headers['Authorization']).toBeUndefined();
    expect(timedOut()).toHaveLength(1);
  });
});

describe('per-person streams at load', () => {
  it('start with the authed uid of a restored session, not the device id', async () => {
    const { startPerPersonStreams } = await import('../../src/app/per-person-streams.js');
    const started = startPerPersonStreams();
    await vi.advanceTimersByTimeAsync(300);
    expect(initCrossTeamNotifications).not.toHaveBeenCalled(); // nothing goes out before auth answers
    answerAuth();

    await expect(started).resolves.toBe('uid-signed-in');
    expect(initCrossTeamNotifications).toHaveBeenCalledWith('uid-signed-in');
    expect(initVoiceEvents).toHaveBeenCalledWith('uid-signed-in');
    const ids = [...initCrossTeamNotifications.mock.calls, ...initVoiceEvents.mock.calls].flat();
    expect(ids.some((id) => String(id).startsWith('device_'))).toBe(false);
  });

  it('do not start for a signed-out visitor', async () => {
    const { startPerPersonStreams } = await import('../../src/app/per-person-streams.js');
    const started = startPerPersonStreams();
    await vi.advanceTimersByTimeAsync(5_000);

    await expect(started).resolves.toBeNull();
    expect(initCrossTeamNotifications).not.toHaveBeenCalled();
    expect(initVoiceEvents).not.toHaveBeenCalled();
  });

  it('start once for someone who signs in after load, and not on a sign-out', async () => {
    const { startPerPersonStreams } = await import('../../src/app/per-person-streams.js');
    const started = startPerPersonStreams();
    answerAuth(null); // signed out at load
    await expect(started).resolves.toBeNull();

    authChanges(null); // a sign-out notification starts nothing
    await vi.advanceTimersByTimeAsync(50);
    expect(initCrossTeamNotifications).not.toHaveBeenCalled();
    expect(initVoiceEvents).not.toHaveBeenCalled();

    authChanges('uid-signed-in-later'); // sign-in does not reload the page
    await vi.waitFor(() => expect(initVoiceEvents).toHaveBeenCalled());
    authChanges('uid-signed-in-later'); // token refresh or a second notification
    await vi.advanceTimersByTimeAsync(50);

    expect(initCrossTeamNotifications.mock.calls).toEqual([['uid-signed-in-later']]);
    expect(initVoiceEvents.mock.calls).toEqual([['uid-signed-in-later']]);
    expect(authListeners.size).toBe(0); // unsubscribed once started
  });

  it('does not start streams if disposed while auth is in flight', async () => {
    const { startPerPersonStreams, disposePerPersonStreams } =
      await import('../../src/app/per-person-streams.js');
    const started = startPerPersonStreams();
    disposePerPersonStreams();
    answerAuth('uid-after-dispose');

    await expect(started).resolves.toBeNull();
    expect(initCrossTeamNotifications).not.toHaveBeenCalled();
    expect(initVoiceEvents).not.toHaveBeenCalled();
  });

  it('unsubscribes the pending auth listener when disposed before sign-in', async () => {
    const { startPerPersonStreams, disposePerPersonStreams } =
      await import('../../src/app/per-person-streams.js');
    const started = startPerPersonStreams();
    answerAuth(null);
    await expect(started).resolves.toBeNull();
    expect(authListeners.size).toBe(1);

    disposePerPersonStreams();
    expect(authListeners.size).toBe(0);

    authChanges('uid-after-dispose');
    await vi.advanceTimersByTimeAsync(50);
    expect(initCrossTeamNotifications).not.toHaveBeenCalled();
    expect(initVoiceEvents).not.toHaveBeenCalled();
  });

  it('disposes started streams and recovers after a transient load rejection', async () => {
    let failOnce = true;
    vi.doMock('../../src/services/voice-events.service.js', async () => {
      if (failOnce) {
        failOnce = false;
        throw new Error('transient chunk failure');
      }
      return {
        initVoiceEvents: (id: string) => initVoiceEvents(id),
        disposeVoiceEvents: () => disposeVoiceEvents(),
      };
    });

    const { startPerPersonStreams, disposePerPersonStreams } =
      await import('../../src/app/per-person-streams.js');

    const first = startPerPersonStreams();
    answerAuth('uid-retry');
    await expect(first).rejects.toThrow();
    expect(initCrossTeamNotifications).not.toHaveBeenCalled();

    // Retry after transient failure must succeed (not permanently poisoned)
    const second = startPerPersonStreams();
    await expect(second).resolves.toBe('uid-retry');
    expect(initCrossTeamNotifications).toHaveBeenCalledWith('uid-retry');
    expect(initVoiceEvents).toHaveBeenCalledWith('uid-retry');

    disposePerPersonStreams();
    expect(disposeCrossTeamNotifications).toHaveBeenCalledTimes(1);
    expect(disposeVoiceEvents).toHaveBeenCalledTimes(1);
  });
});
