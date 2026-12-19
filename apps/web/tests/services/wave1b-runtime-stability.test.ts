import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiGetMock, apiPostMock, apiPutMock, apiDeleteMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
  apiDeleteMock: vi.fn(),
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

import { offlineService } from '../../src/services/offline.service.js';
import { crashReporter } from '../../src/services/crash-reporter.service.js';
import { getActivityUI } from '../../src/ui/activity.ui.js';
import { connectionService } from '../../src/services/connection.service.js';
import CalendarConflictsUI from '../../src/ui/calendar-conflicts.ui.js';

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
});
