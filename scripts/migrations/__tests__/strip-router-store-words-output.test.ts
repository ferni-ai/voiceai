/**
 * The output check of strip-router-store-words.emulator.test.ts, without the emulator: the real
 * main() prints its header with a project id built the way that test builds it, from a timestamp
 * whose base-36 form contains "k1" or "r1" (#4817: about 1% of runs, red on unrelated PRs).
 * The check must not read the clock as a leaked document id, and must still catch a real one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { main, type StoresDb } from '../strip-router-store-words.js';
import { leakIn } from './router-output-leak.js';

/** A database whose every store is empty: main() prints its header and a zero for each store */
function emptyDb(): StoresDb {
  const query = {
    orderBy: () => query,
    limit: () => query,
    startAfter: () => query,
    get: async () => ({ docs: [] }),
    listDocuments: async () => [],
  };
  return {
    collection: () => query,
    batch: () => ({ update: () => undefined, commit: async () => undefined }),
  };
}

/** The emulator test's project id for a given moment */
const projectAt = (ms: number) => `demo-strip-router-${ms.toString(36)}`;

async function dryRunOutput(project: string): Promise<string> {
  vi.stubEnv('GCLOUD_PROJECT', project);
  const logged: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logged.push(a.join(' ')));
  await main(['node', 'strip'], emptyDb(), Symbol('delete'));
  return logged.join('\n');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('strip-router-store-words output check', () => {
  // mxd9gnk1 is a timestamp from #4817's window; mxd9r1aa is one with r1
  it.each(['mxd9gnk1', 'mxd9r1aa'])(
    'a project id from the timestamp %s is not read as a leaked document id',
    async (stamp) => {
      const project = projectAt(parseInt(stamp, 36));
      expect(project).toBe(`demo-strip-router-${stamp}`);
      const out = await dryRunOutput(project);
      expect(out).toContain(`Router stores on ${project}/`);
      expect(out).toContain('(DRY RUN)');
      expect(leakIn(out, project)).toBeNull();
    }
  );

  it('a document id, a user id or a caller word in the output is still caught', async () => {
    const project = projectAt(parseInt('mxd9gnk1', 36));
    const out = await dryRunOutput(project);
    expect(leakIn(`${out}\nrouting_events/r1`, project)).toBe('r1');
    expect(leakIn(`${out}\ncorrections/k1`, project)).toBe('k1');
    expect(leakIn(`${out}\nuser u-2`, project)).toBe('u-2');
    expect(leakIn(`${out}\nPriya called`, project)).toBe('Priya');
  });
});
