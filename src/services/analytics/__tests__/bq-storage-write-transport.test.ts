import { describe, expect, it, vi } from 'vitest';

import { selectBqWriteTransport } from '../bq-storage-write-transport.js';

describe('bq-storage-write-transport', () => {
  it('returns legacy insertAll when BQ_STORAGE_WRITE_API is off', () => {
    const legacy = vi.fn(async () => ({}));
    expect(selectBqWriteTransport(legacy, { BQ_STORAGE_WRITE_API: 'off' })).toBe(legacy);
    expect(selectBqWriteTransport(legacy, { BQ_STORAGE_WRITE_API: 'on' })).not.toBe(legacy);
  });

  it('chunks rows, appends to _default stream, and retries transient 503s', async () => {
    const calls: Array<{ url: string; count: number }> = [];
    let attempt = 0;
    const sender = vi.fn(
      async (url: string, payload: { readonly rows: ReadonlyArray<Record<string, unknown>> }) => {
        calls.push({ url, count: payload.rows.length });
        attempt += 1;
        if (attempt === 1) {
          throw Object.assign(new Error('temporarily unavailable'), { status: 503 });
        }
        return {};
      }
    );

    const tx = selectBqWriteTransport(
      vi.fn(async () => ({})),
      { BQ_STORAGE_WRITE_API: 'on' },
      {
        projectId: 'ferni-prod',
        dataset: 'ferni_events',
        maxRowsPerAppend: 2,
        maxRetries: 2,
        baseBackoffMs: 1,
        sender,
      }
    );

    const reply = await tx('turn_metrics', [{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(reply).toEqual({});
    expect(calls).toEqual([
      {
        url: 'https://bigquerystorage.googleapis.com/v1/projects/ferni-prod/datasets/ferni_events/tables/turn_metrics/streams/_default:appendRows',
        count: 2,
      },
      {
        url: 'https://bigquerystorage.googleapis.com/v1/projects/ferni-prod/datasets/ferni_events/tables/turn_metrics/streams/_default:appendRows',
        count: 2,
      },
      {
        url: 'https://bigquerystorage.googleapis.com/v1/projects/ferni-prod/datasets/ferni_events/tables/turn_metrics/streams/_default:appendRows',
        count: 1,
      },
    ]);
  });

  it('chunks rows by serialized byte budget as well as row count', async () => {
    const sizes: number[] = [];
    const sender = vi.fn(
      async (_url: string, payload: { readonly rows: ReadonlyArray<Record<string, unknown>> }) => {
        sizes.push(payload.rows.length);
        return {};
      }
    );
    const tx = selectBqWriteTransport(
      vi.fn(async () => ({})),
      { BQ_STORAGE_WRITE_API: 'on' },
      { maxRowsPerAppend: 50, maxBytesPerAppend: 45, maxRetries: 0, sender }
    );
    const rows = Array.from({ length: 5 }, (_, i) => ({ idx: i, tag: 'abcdefghij' }));
    await tx('call_events', rows);
    expect(sizes.length).toBeGreaterThan(2);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(5);
  });

  it('maps rowErrors into InsertReply and falls back to legacy insertAll on fatal errors', async () => {
    const sender = vi.fn(async () => ({
      rowErrors: [{ rowIndex: 1, code: 'INVALID_ARGUMENT' }],
    }));
    const tx = selectBqWriteTransport(
      vi.fn(async () => ({})),
      { BQ_STORAGE_WRITE_API: 'on' },
      { sender, maxRetries: 0 }
    );
    const reply = await tx('eval_results', [{ a: 1 }, { a: 2 }]);
    expect(reply).toEqual({
      insertErrors: [{ index: 1, errors: [{ reason: 'INVALID_ARGUMENT' }] }],
    });

    const fallback = vi.fn(async () => ({}));
    const failingTx = selectBqWriteTransport(
      fallback,
      { BQ_STORAGE_WRITE_API: 'on' },
      {
        sender: vi.fn(async () => {
          throw Object.assign(new Error('forbidden'), { status: 403 });
        }),
        maxRetries: 0,
      }
    );
    await failingTx('call_events', [{ x: 1 }, { x: 2 }]);
    expect(fallback).toHaveBeenCalledWith('call_events', [{ x: 1 }, { x: 2 }]);
  });
});
