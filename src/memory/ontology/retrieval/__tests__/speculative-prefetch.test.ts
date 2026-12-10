/**
 * Tests for R4 speculative interim-transcript prefetcher (`+0ms` voice first-token delta)
 * and static memory-purity invariant across `src/memory/ontology/retrieval/`.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createSpeculativePrefetcher } from '../../index.js';
import { TEST_UID } from './retrieval-test-fixtures.js';

const ON = { EGO_GRAPH_RETRIEVAL: 'on' };
const OFF = { EGO_GRAPH_RETRIEVAL: 'off' };

describe('R4 speculative interim-transcript prefetcher (+0ms voice first-token delta)', () => {
  it('prefetches async, dedupes partials, cancels diverged work, and hits cache synchronously on final turn', async () => {
    const abortedSignals: boolean[] = [];
    let callCount = 0;
    const executeFn = vi.fn(async (_uid: string, query: string, signal: AbortSignal) => {
      callCount++;
      signal.addEventListener('abort', () => abortedSignals.push(true));
      return { query, seq: callCount };
    });

    const prefetcher = createSpeculativePrefetcher(executeFn, {
      debounceMs: 0,
      matchThreshold: 0.75,
    });

    // Rapid identical interim transcripts -> deduped
    prefetcher.onInterimTranscript('sess_voice', TEST_UID, 'How is Mia doing with marathon', ON);
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    prefetcher.onInterimTranscript('sess_voice', TEST_UID, 'How is Mia doing with marathon?', ON);
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    expect(executeFn).toHaveBeenCalledTimes(1);
    expect(prefetcher.getStats().deduped).toBe(1);

    // Final turn arrives: synchronous 0ms memory hit!
    const t0 = performance.now();
    const hit = prefetcher.consumeForFinalTurn(
      'sess_voice',
      'How is Mia doing with marathon training'
    );
    const elapsedMs = performance.now() - t0;
    expect(hit.hit).toBe(true);
    expect(elapsedMs).toBeLessThan(5);

    // Divergent final turn -> cache miss
    const miss = prefetcher.consumeForFinalTurn('sess_voice', 'Play some relaxing jazz music');
    expect(miss.hit).toBe(false);
    expect(prefetcher.getStats().hits).toBe(1);
    expect(prefetcher.getStats().misses).toBe(1);

    // Superseding an in-flight prefetch aborts the prior AbortSignal
    const slowPrefetcher = createSpeculativePrefetcher(
      async (_uid, _q, signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => abortedSignals.push(true));
          setTimeout(() => resolve('slow'), 100);
        }),
      { debounceMs: 0 }
    );
    slowPrefetcher.onInterimTranscript('sess_cancel', TEST_UID, 'Tell me about Austin trip', ON);
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    slowPrefetcher.onInterimTranscript('sess_cancel', TEST_UID, 'Tell me about Biscuit vet', ON);
    expect(abortedSignals.length).toBe(1);
    slowPrefetcher.clearSession('sess_cancel');

    prefetcher.clearSession('sess_voice');
    expect(prefetcher.getStats().cacheSize).toBe(0);
  });

  it('is a strict no-op when EGO_GRAPH_RETRIEVAL is off', async () => {
    const exec = vi.fn(async () => 'nope');
    const prefetcher = createSpeculativePrefetcher(exec, { debounceMs: 0 });
    prefetcher.onInterimTranscript('sess_off', TEST_UID, 'How is Mia doing?', OFF);
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    expect(exec).not.toHaveBeenCalled();
    expect(prefetcher.getStats().scheduled).toBe(0);
  });
});

describe('Static memory-purity check for src/memory/ontology/retrieval/', () => {
  const RETRIEVAL_DIR = join(__dirname, '..');

  function walkProd(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== '__tests__') walkProd(full, out);
      } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
        out.push(full);
      }
    }
    return out;
  }

  it('has zero Firestore or vendor SDK imports anywhere in retrieval/', () => {
    const files = walkProd(RETRIEVAL_DIR);
    expect(files.length).toBeGreaterThanOrEqual(8);
    const forbidden = /@google-cloud\/firestore|firebase-admin|firestore-utils/;
    for (const file of files) {
      expect(forbidden.test(readFileSync(file, 'utf8'))).toBe(false);
    }
  });
});
