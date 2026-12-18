/**
 * Milestones Firestore Sync Service tests.
 *
 * Verifies strict `/api/capabilities` gating (`milestones === true`),
 * earliest-`unlockedAt` merge semantics, write-through on unlock, and
 * offline-tolerant graceful degradation.
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApiGet, mockApiPost, mockApiPut, mockGetAuthState } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
  mockApiPut: vi.fn(),
  mockGetAuthState: vi.fn<() => { uid?: string } | null>(() => ({ uid: 'u-123' })),
}));

vi.mock('../../src/utils/api.js', () => ({
  apiGet: mockApiGet,
  apiPost: mockApiPost,
  apiPut: mockApiPut,
}));
vi.mock('../../src/services/firebase-auth.service.js', () => ({
  getAuthState: mockGetAuthState,
}));

import {
  applySyncedMilestones,
  mergeMilestonesByEarliest,
  putMilestone,
  resetMilestonesCapabilityCache,
  serverSupportsMilestones,
  syncMilestones,
} from '../../src/services/milestones-sync.service.js';

describe('milestones-sync.service', () => {
  beforeEach(() => {
    resetMilestonesCapabilityCache();
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockApiPut.mockReset();
    mockGetAuthState.mockReturnValue({ uid: 'u-123' });
  });

  afterEach(() => {
    resetMilestonesCapabilityCache();
  });

  it('never calls /api/milestones when /api/capabilities does not report milestones === true', async () => {
    mockApiGet.mockResolvedValue({ ok: true, status: 200, data: { reminders: true } });

    const synced = await syncMilestones([{ id: 'first-hello', unlockedAt: 1000 }]);
    const written = await putMilestone({ id: 'first-hello', unlockedAt: 1000 });

    expect(synced).toBeNull();
    expect(written).toBe(false);
    // Capabilities check is cached across both calls.
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    expect(mockApiGet).toHaveBeenCalledWith('/api/capabilities', undefined, {
      maxRetries: 0,
      timeout: 4000,
    });
    expect(mockApiPost).not.toHaveBeenCalled();
    expect(mockApiPut).not.toHaveBeenCalled();
  });

  it('makes zero API calls when signed out', async () => {
    mockGetAuthState.mockReturnValue(null);

    expect(await syncMilestones([{ id: 'first-hello', unlockedAt: 1000 }])).toBeNull();
    expect(await putMilestone({ id: 'first-hello', unlockedAt: 1000 })).toBe(false);
    expect(mockApiGet).not.toHaveBeenCalled();
    expect(mockApiPost).not.toHaveBeenCalled();
    expect(mockApiPut).not.toHaveBeenCalled();
  });

  it('merges local and remote milestones by earliest unlockedAt and highest progress', () => {
    const merged = mergeMilestonesByEarliest(
      [
        { id: 'first-hello', unlockedAt: 5000, celebrated: true, celebratedAt: 5000 },
        { id: 'week-together', unlockedAt: 8000, celebrated: true, progress: 7 },
      ],
      [
        { id: 'first-hello', unlockedAt: 2000, celebrated: true, celebratedAt: 2000 },
        { id: 'team-player', unlockedAt: 3000, celebrated: true, celebratedAt: 3000 },
      ]
    );

    const byId = new Map(merged.map((m) => [m.id, m]));
    expect(byId.get('first-hello')?.unlockedAt).toBe(2000);
    expect(byId.get('week-together')?.unlockedAt).toBe(8000);
    expect(byId.get('week-together')?.progress).toBe(7);
    expect(byId.get('team-player')?.unlockedAt).toBe(3000);
  });

  it('syncs with POST /api/milestones/sync when capabilities.milestones === true', async () => {
    mockApiGet.mockResolvedValue({ ok: true, status: 200, data: { milestones: true } });
    mockApiPost.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        milestones: [
          { id: 'first-hello', unlockedAt: 1500, celebrated: true },
          { id: 'team-player', unlockedAt: 4000, celebrated: true },
        ],
      },
    });

    expect(await serverSupportsMilestones()).toBe(true);
    const merged = await syncMilestones([{ id: 'first-hello', unlockedAt: 3000, celebrated: true }]);

    expect(mockApiPost).toHaveBeenCalledTimes(1);
    expect(mockApiPost.mock.calls[0]?.[0]).toBe('/api/milestones/sync');
    expect(merged).toEqual([
      { id: 'first-hello', unlockedAt: 1500, celebrated: true, celebratedAt: 1500 },
      { id: 'team-player', unlockedAt: 4000, celebrated: true, celebratedAt: 4000 },
    ]);

    const localState = [
      { id: 'first-hello', celebrated: true, celebratedAt: 3000, outreachDone: true },
      { id: 'team-player', celebrated: false, celebratedAt: undefined, outreachDone: undefined },
    ];
    const changed = applySyncedMilestones(localState, merged!);
    expect(changed).toBe(true);
    expect(localState[0]?.celebratedAt).toBe(1500);
    expect(localState[1]?.celebrated).toBe(true);
    expect(localState[1]?.celebratedAt).toBe(4000);
    expect(localState[1]?.outreachDone).toBe(true);
  });

  it('writes through to PUT /api/milestones/:id and tolerates offline errors', async () => {
    mockApiGet.mockResolvedValue({ ok: true, status: 200, data: { milestones: true } });
    mockApiPut.mockResolvedValueOnce({ ok: true, status: 200, data: { ok: true } });

    const ok = await putMilestone({
      id: 'first-hello',
      unlockedAt: 1234,
      celebrated: true,
      celebratedAt: 1234,
    });
    expect(ok).toBe(true);
    expect(mockApiPut).toHaveBeenCalledWith(
      '/api/milestones/first-hello',
      expect.objectContaining({ id: 'first-hello', unlockedAt: 1234, celebrated: true }),
      { maxRetries: 0, timeout: 6000 }
    );

    mockApiPut.mockRejectedValueOnce(new Error('offline'));
    const failed = await putMilestone({ id: 'welcome-back', unlockedAt: 9999 });
    expect(failed).toBe(false);
  });
});
