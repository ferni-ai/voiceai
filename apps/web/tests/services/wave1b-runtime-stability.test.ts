import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiGetMock, apiPostMock, apiPutMock, apiDeleteMock, initializeAuthMock, showSignInGateMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  apiDeleteMock: vi.fn(),
  initializeAuthMock: vi.fn(),
  showSignInGateMock: vi.fn(),
}));

vi.mock('../../src/utils/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/api.js')>();
  return {
    ...actual,
    apiGet: apiGetMock,
    apiPost: apiPostMock,
    apiPut: apiPutMock,
    apiDelete: apiDeleteMock,
  };
});

vi.mock('../../src/services/auth-init.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/auth-init.service.js')>();
  return {
    ...actual,
    initializeAuth: initializeAuthMock,
  };
});

vi.mock('../../src/ui/sign-in-gate.ui.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ui/sign-in-gate.ui.js')>();
  return {
    ...actual,
    showSignInGate: showSignInGateMock,
  };
});

import { offlineService } from '../../src/services/offline.service.js';
import { crashReporter } from '../../src/services/crash-reporter.service.js';
import { getActivityUI } from '../../src/ui/activity.ui.js';
import { connectionService } from '../../src/services/connection.service.js';
import CalendarConflictsUI from '../../src/ui/calendar-conflicts.ui.js';
import {
  connectToInsightsStream,
  stopInsightsPolling,
} from '../../src/services/cross-team-notifications.service.js';
import {
  connectToLifeContextStream,
  stopPolling as stopLifeContextPolling,
} from '../../src/services/life-context-updates.service.js';
import { appState } from '../../src/state/app.state.js';
import { audioService } from '../../src/services/audio.service.js';
import { connectionQualityUI } from '../../src/ui/connection-quality.ui.js';
import { visualStorytellingService } from '../../src/services/visual-storytelling.service.js';

let cachedApp: typeof import('../../src/app.js').app | null = null;
async function loadAppWithoutAutoInit(): Promise<typeof import('../../src/app.js').app> {
  if (cachedApp) return cachedApp;
  const origReadyState = Object.getOwnPropertyDescriptor(document, 'readyState');
  Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true });
  try {
    const mod = await import('../../src/app.js');
    cachedApp = mod.app;
    return cachedApp;
  } finally {
    if (origReadyState) Object.defineProperty(document, 'readyState', origReadyState);
  }
}

describe('Wave 1B runtime stability fixes', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    apiGetMock.mockReset();
    apiPostMock.mockReset();
    apiPutMock.mockReset();
    apiDeleteMock.mockReset();
  });

  afterEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('replays offline sync queue items through authenticated apiPost()', async () => {
    apiPostMock.mockResolvedValueOnce({ ok: true, data: { saved: true }, status: 200 });
    offlineService.queueForSync('/api/journal', { entry: 'Great session' }, 'POST');
    await vi.waitFor(() => expect(apiPostMock).toHaveBeenCalled());
    await vi.waitFor(() => expect(offlineService.getState().pendingSyncCount).toBe(0));

    expect(apiPostMock).toHaveBeenCalledWith('/api/journal', { entry: 'Great session' });
  });

  it('retains offline sync queue items when apiPut returns ok: false', async () => {
    apiPutMock.mockResolvedValue({ ok: false, error: 'Server error', status: 503 });
    offlineService.queueForSync('/api/memories/1', { text: 'Updated' }, 'PUT');
    await vi.waitFor(() => expect(apiPutMock).toHaveBeenCalled());
    await vi.waitFor(() => expect(offlineService.getState().pendingSyncCount).toBe(1));
  });

  it('retains queued crash reports in localStorage when apiPost returns ok: false', async () => {
    const queued = [
      {
        id: 'crash-1',
        timestamp: '2026-12-19T12:00:00Z',
        error: { name: 'Error', message: 'boom' },
        context: {},
      },
    ];
    localStorage.setItem('ferni_crash_queue', JSON.stringify(queued));
    apiPostMock.mockResolvedValueOnce({ ok: false, error: 'Service unavailable', status: 503 });

    crashReporter.init();
    await vi.waitFor(() =>
      expect(apiPostMock).toHaveBeenCalledWith(
        '/api/crash-report',
        expect.objectContaining({ id: 'crash-1', fromQueue: true })
      )
    );

    const persisted = JSON.parse(localStorage.getItem('ferni_crash_queue') || '[]') as unknown[];
    expect(persisted).toHaveLength(1);
  });

  it('ActivityUI polls authenticated endpoints without opening an unauthenticated EventSource', async () => {
    vi.useFakeTimers();
    const eventSourceSpy = vi.fn();
    vi.stubGlobal('EventSource', eventSourceSpy);
    apiGetMock.mockResolvedValue({ ok: true, status: 200, data: { actions: [] } });

    const ui = getActivityUI();
    ui.show();
    await vi.advanceTimersByTimeAsync(15_100);

    expect(eventSourceSpy).not.toHaveBeenCalled();
    expect(apiGetMock).toHaveBeenCalled();
    ui.hide();
    ui.destroy();
  });

  it('connectionService detaches audio elements on trackUnsubscribed and skips onAudioTrackEnd for music tracks', () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const fakeRoom = {
      on: (event: string, fn: (...args: unknown[]) => void) => listeners.set(event, fn),
      off: vi.fn(),
    };
    const onAudioTrackEnd = vi.fn();
    const onMusicTrackEnd = vi.fn();
    connectionService.setCallbacks({ onAudioTrackEnd, onMusicTrackEnd });

    const svc = connectionService as unknown as {
      room: typeof fakeRoom | null;
      audioElements: Map<string, HTMLAudioElement>;
      musicTrackIds: Set<string>;
      setupRoomHandlers: () => void;
    };
    const prevRoom = svc.room;
    svc.room = fakeRoom;
    svc.setupRoomHandlers();

    const audioEl = document.createElement('audio');
    const pauseSpy = vi.spyOn(audioEl, 'pause').mockImplementation(() => {});
    document.body.appendChild(audioEl);
    svc.audioElements.set('agent-track-music', audioEl);
    svc.musicTrackIds.add('agent-track-music');

    const onTrackUnsubscribed = listeners.get('trackUnsubscribed');
    expect(onTrackUnsubscribed).toBeTypeOf('function');
    onTrackUnsubscribed!(
      { kind: 'audio', sid: 'track-music' },
      {},
      { identity: 'agent', isLocal: false }
    );

    expect(pauseSpy).toHaveBeenCalled();
    expect(audioEl.isConnected).toBe(false);
    expect(svc.audioElements.has('agent-track-music')).toBe(false);
    expect(onMusicTrackEnd).toHaveBeenCalledWith('agent-track-music');
    expect(onAudioTrackEnd).not.toHaveBeenCalled();

    svc.room = prevRoom;
  });

  it('CalendarConflictsUI preserves conflict when resolve API returns ok: false', async () => {
    apiPostMock.mockResolvedValueOnce({ ok: false, error: 'Conflict locked', status: 409 });
    const ui = new CalendarConflictsUI();
    const internal = ui as unknown as {
      conflicts: { id: string }[];
      resolveConflict: (id: string, resolution: 'keep_both') => Promise<void>;
    };
    internal.conflicts = [{ id: 'c-1' }];

    await internal.resolveConflict('c-1', 'keep_both');

    expect(apiPostMock).toHaveBeenCalledWith(
      '/api/calendar/conflicts/c-1/resolve',
      expect.objectContaining({ strategy: 'keep_both' })
    );
    expect(internal.conflicts).toHaveLength(1);
    ui.destroy();
  });

  it('connectionService assigns distinct fallback keys to anonymous tracks without sid or mediaStreamTrack.id', () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const fakeRoom = {
      on: (event: string, fn: (...args: unknown[]) => void) => listeners.set(event, fn),
      off: vi.fn(),
    };
    const svc = connectionService as unknown as {
      room: typeof fakeRoom | null;
      audioElements: Map<string, HTMLAudioElement>;
      setupRoomHandlers: () => void;
    };
    const prevRoom = svc.room;
    svc.room = fakeRoom;
    svc.audioElements.clear();
    svc.setupRoomHandlers();

    const el1 = document.createElement('audio');
    const el2 = document.createElement('audio');
    vi.spyOn(el1, 'play').mockResolvedValue(undefined);
    vi.spyOn(el2, 'play').mockResolvedValue(undefined);
    const pause1 = vi.spyOn(el1, 'pause').mockImplementation(() => {});
    const track1 = { kind: 'audio', attach: () => el1, mediaStreamTrack: {} as MediaStreamTrack };
    const track2 = { kind: 'audio', attach: () => el2, mediaStreamTrack: {} as MediaStreamTrack };

    const onSubscribed = listeners.get('trackSubscribed')!;
    const onUnsubscribed = listeners.get('trackUnsubscribed')!;
    onSubscribed(track1, {}, { identity: 'agent' });
    onSubscribed(track2, {}, { identity: 'agent' });
    expect(svc.audioElements.size).toBe(2);

    onUnsubscribed(track1, {}, { identity: 'agent', isLocal: false });
    expect(pause1).toHaveBeenCalled();
    expect(svc.audioElements.size).toBe(1);
    expect([...svc.audioElements.values()]).toEqual([el2]);

    svc.audioElements.clear();
    svc.room = prevRoom;
  });

  it('insights and life-context streams poll outside dev without constructing WebSocket', async () => {
    const env = import.meta.env as Record<string, unknown>;
    const prevDev = env.DEV;
    env.DEV = false;
    const wsSpy = vi.fn();
    vi.stubGlobal('WebSocket', wsSpy);
    vi.stubGlobal('location', {
      ...window.location,
      hostname: 'app.ferni.ai',
      host: 'app.ferni.ai',
      protocol: 'https:',
    });
    apiGetMock.mockResolvedValue({ ok: true, status: 200, data: { insights: [], snapshot: null, triggers: [] } });

    try {
      await connectToInsightsStream('user-prod-1');
      await connectToLifeContextStream('user-prod-2');
      expect(wsSpy).not.toHaveBeenCalled();
      expect(apiGetMock).toHaveBeenCalledWith('/api/team-insights?userId=user-prod-1&limit=5');
      expect(apiGetMock).toHaveBeenCalledWith('/api/life-context');
    } finally {
      stopInsightsPolling();
      stopLifeContextPolling();
      env.DEV = prevDev;
    }
  });

  it('performStandardDisconnect blocks re-entrant calls and clears its guard after a throw', async () => {
    const app = await loadAppWithoutAutoInit();
    const internal = app as unknown as {
      performStandardDisconnect: (skipSound?: boolean) => Promise<void>;
    };

    let releaseFirst!: () => void;
    const disconnectSpy = vi
      .spyOn(connectionService, 'disconnect')
      .mockImplementationOnce(() => new Promise<void>((resolve) => { releaseFirst = resolve; }))
      .mockRejectedValueOnce(new Error('disconnect boom'))
      .mockResolvedValueOnce(undefined);

    const first = internal.performStandardDisconnect(true);
    const second = internal.performStandardDisconnect(true);
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    releaseFirst();
    await Promise.all([first, second]);

    await expect(internal.performStandardDisconnect(true)).rejects.toThrow('disconnect boom');
    await internal.performStandardDisconnect(true);
    expect(disconnectSpy).toHaveBeenCalledTimes(3);
  });

  it('connect() closes the temporary iOS unlock AudioContext right after resume() settles', async () => {
    const app = await loadAppWithoutAutoInit();
    const internal = app as unknown as {
      checkSubscriptionBeforeConnect: () => Promise<{ allowed: boolean; approaching: boolean; remaining: number | null }>;
      handleConnectFailure: (failure: unknown) => void;
    };
    vi.spyOn(internal, 'checkSubscriptionBeforeConnect').mockResolvedValue({
      allowed: true,
      approaching: false,
      remaining: null,
    });
    vi.spyOn(internal, 'handleConnectFailure').mockImplementation(() => {});
    vi.spyOn(audioService, 'resumeContext').mockResolvedValue(undefined);
    vi.spyOn(connectionService, 'connect').mockResolvedValue(false);

    let resolveResume!: () => void;
    const resumeSpy = vi.fn(() => new Promise<void>((resolve) => { resolveResume = resolve; }));
    const closeSpy = vi.fn().mockResolvedValue(undefined);
    class FakeAudioContext {
      resume = resumeSpy;
      close = closeSpy;
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);

    const connectPromise = app.connect();
    await vi.waitFor(() => expect(resumeSpy).toHaveBeenCalledTimes(1));
    expect(closeSpy).not.toHaveBeenCalled();

    resolveResume();
    await connectPromise;
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('onConnectionQuality maps RTT across the 150, 350, and 700 ms thresholds', async () => {
    const app = await loadAppWithoutAutoInit();
    const setCallbacksSpy = vi.spyOn(connectionService, 'setCallbacks');
    const setQualitySpy = vi.spyOn(connectionQualityUI, 'setQuality').mockImplementation(() => {});

    (app as unknown as { setupServiceCallbacks: () => void }).setupServiceCallbacks();
    const callbacks = setCallbacksSpy.mock.calls.at(-1)?.[0];
    expect(callbacks?.onConnectionQuality).toBeTypeOf('function');

    for (const rttMs of [149, 150, 349, 350, 699, 700]) {
      callbacks!.onConnectionQuality!(rttMs);
    }
    expect(setQualitySpy.mock.calls.map(([q]) => q)).toEqual([
      'excellent',
      'good',
      'good',
      'fair',
      'fair',
      'poor',
    ]);
  });

  it('visualStorytellingService.init prefers appState.firebaseUid after a fresh sign-in', async () => {
    const app = await loadAppWithoutAutoInit();
    const internal = app as unknown as {
      isInitialized: boolean;
      initializeServices: () => void;
      initializeUI: () => void;
      setupServiceCallbacks: () => void;
      promptForUserName: () => void;
    };
    internal.isInitialized = false;
    appState.set('firebaseUid', null);
    initializeAuthMock.mockResolvedValueOnce({ isAuthenticated: false, uid: null });
    showSignInGateMock.mockImplementationOnce(async () => {
      appState.set('firebaseUid', 'fresh-signed-in-uid');
    });
    const initSpy = vi.spyOn(visualStorytellingService, 'init').mockResolvedValue(undefined);
    vi.spyOn(internal, 'initializeServices').mockImplementation(() => {});
    vi.spyOn(internal, 'initializeUI').mockImplementation(() => {});
    vi.spyOn(internal, 'setupServiceCallbacks').mockImplementation(() => {});
    vi.spyOn(internal, 'promptForUserName').mockImplementation(() => {});

    try {
      await app.initialize();
      expect(initSpy).toHaveBeenCalledWith('fresh-signed-in-uid');
    } finally {
      app.dispose();
      appState.set('firebaseUid', null);
      internal.isInitialized = false;
    }
  });
});
