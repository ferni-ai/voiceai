/**
 * Tests for handleTTLCleanup HTTP status propagation in maintenance-jobs.ts.
 */
import type { ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';

const runTTLCleanup = vi.hoisted(() => vi.fn());
vi.mock('../../../services/data-hygiene/ttl-cleanup.js', () => ({ runTTLCleanup }));

import { handleTTLCleanup } from '../maintenance-jobs.js';

const invokeTTLCleanup = async (): Promise<{
  status: number | undefined;
  body: Record<string, unknown>;
}> => {
  const end = vi.fn();
  const writeHead = vi.fn();
  const res = { writeHead, setHeader: vi.fn(), end } as unknown as ServerResponse;
  await handleTTLCleanup(res);
  return {
    status: writeHead.mock.calls[0]?.[0] as number | undefined,
    body: JSON.parse(end.mock.calls[0][0] as string) as Record<string, unknown>,
  };
};

describe('handleTTLCleanup', () => {
  afterEach(() => {
    runTTLCleanup.mockReset();
  });

  it('returns HTTP 200 on clean success with zero errors', async () => {
    runTTLCleanup.mockResolvedValue({
      success: true,
      stats: [{ collection: 'sessions', scanned: 3, deleted: 3, errors: 0, durationMs: 12 }],
      totalDeleted: 3,
      totalErrors: 0,
      durationMs: 12,
    });

    const { status, body } = await invokeTTLCleanup();
    expect(status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      job: 'ttl-cleanup',
      stats: {
        totalDeleted: 3,
        totalErrors: 0,
        collectionsProcessed: 1,
        durationMs: 12,
      },
    });
  });

  it('returns HTTP 500 when runTTLCleanup reports success: false and errors > 0', async () => {
    runTTLCleanup.mockResolvedValue({
      success: false,
      stats: [{ collection: 'sessions', scanned: 0, deleted: 0, errors: 1, durationMs: 5 }],
      totalDeleted: 0,
      totalErrors: 1,
      durationMs: 5,
    });

    const { status, body } = await invokeTTLCleanup();
    expect(status).toBe(500);
    expect(body).toMatchObject({
      success: false,
      job: 'ttl-cleanup',
      stats: {
        totalDeleted: 0,
        totalErrors: 1,
        collectionsProcessed: 1,
      },
    });
  });

  it('returns HTTP 500 when totalErrors > 0 even if result.success is true', async () => {
    runTTLCleanup.mockResolvedValue({
      success: true,
      stats: [{ collection: 'intents', scanned: 2, deleted: 1, errors: 1, durationMs: 8 }],
      totalDeleted: 1,
      totalErrors: 1,
      durationMs: 8,
    });

    const { status, body } = await invokeTTLCleanup();
    expect(status).toBe(500);
    expect(body).toMatchObject({
      success: false,
      job: 'ttl-cleanup',
      stats: {
        totalDeleted: 1,
        totalErrors: 1,
      },
    });
  });

  it('returns HTTP 500 when result.success is false even if totalErrors is 0', async () => {
    runTTLCleanup.mockResolvedValue({
      success: false,
      stats: [],
      totalDeleted: 0,
      totalErrors: 0,
      durationMs: 2,
    });

    const { status, body } = await invokeTTLCleanup();
    expect(status).toBe(500);
    expect(body).toMatchObject({
      success: false,
      job: 'ttl-cleanup',
    });
  });

  it('returns HTTP 500 when runTTLCleanup throws', async () => {
    runTTLCleanup.mockRejectedValue(new Error('9 FAILED_PRECONDITION: missing index'));

    const { status, body } = await invokeTTLCleanup();
    expect(status).toBe(500);
    expect(body).toMatchObject({
      success: false,
      error: '9 FAILED_PRECONDITION: missing index',
    });
  });
});
