import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiPostMock, apiPutMock } = vi.hoisted(() => ({
  apiPostMock: vi.fn(),
  apiPutMock: vi.fn(),
}));

vi.mock('../../src/utils/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/api.js')>();
  return {
    ...actual,
    apiPost: apiPostMock,
    apiPut: apiPutMock,
  };
});

import { offlineService } from '../../src/services/offline.service.js';

describe('Wave 1B runtime stability fixes', () => {
  beforeEach(() => {
    localStorage.clear();
    apiPostMock.mockReset();
    apiPutMock.mockReset();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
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
});
