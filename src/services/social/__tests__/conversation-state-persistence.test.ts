/**
 * The persisted and archived conversation-state documents keep every field,
 * and their persistedAt / archivedAt stay serverTimestamp sentinels: the write
 * path must never rebuild a FieldValue into a plain object.
 */
import { FieldValue } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';

const writes = vi.hoisted(() => [] as Array<{ path: string; data: Record<string, unknown> }>);

// The global setup swaps in a stand-in cleaner; this row needs the real one the
// write path runs in production.
vi.mock('../../../utils/firestore-utils.js', () =>
  vi.importActual('../../../utils/firestore-utils.js')
);

vi.mock('../../../utils/safe-firestore.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDb: () => ({
    doc: (path: string) => ({
      path,
      set: async (data: Record<string, unknown>) => {
        writes.push({ path, data });
      },
    }),
  }),
}));

import { getConversationState } from '../conversation-state.js';
import {
  archiveConversationState,
  debouncedPersist,
} from '../conversation-state/state-persistence.js';

/** The fields a write must carry: the state, dates as ISO strings, plus its stamp. */
function expectWrittenDoc(
  data: Record<string, unknown>,
  state: Record<string, unknown>,
  stamp: 'persistedAt' | 'archivedAt'
): void {
  expect(Object.keys(data).sort()).toEqual(
    [...Object.keys(state).filter((k) => state[k] !== undefined), stamp].sort()
  );
  expect(data.startedAt).toBe((state.startedAt as Date).toISOString());
  expect(data.lastActivityAt).toBe((state.lastActivityAt as Date).toISOString());
  expect((data.emotional as Record<string, unknown>).updatedAt).toBe(
    ((state.emotional as Record<string, unknown>).updatedAt as Date).toISOString()
  );
  expect(data[stamp]).toBeInstanceOf(FieldValue);
  expect((data[stamp] as FieldValue).isEqual(FieldValue.serverTimestamp())).toBe(true);
}

describe('conversation-state Firestore writes', () => {
  afterEach(() => {
    writes.length = 0;
    vi.useRealTimers();
  });

  it('persists every field with persistedAt as a serverTimestamp sentinel', async () => {
    vi.useFakeTimers();
    const manager = getConversationState('persist-session', 'persist-user', 'ferni');
    manager.incrementTurn();
    debouncedPersist('persist-user', manager);
    await vi.runAllTimersAsync();

    expect(writes.map((w) => w.path)).toEqual([
      'bogle_users/persist-user/conversation_state/latest',
    ]);
    expectWrittenDoc(writes[0].data, manager.toJSON(), 'persistedAt');
  });

  it('archives every field with archivedAt as a serverTimestamp sentinel', async () => {
    const manager = getConversationState('archive-session', 'archive-user', 'ferni');
    manager.incrementTurn();

    expect(await archiveConversationState(manager)).toBe(true);

    expect(writes.map((w) => w.path)).toEqual([
      'bogle_users/archive-user/conversation_state/archive/archive-session',
    ]);
    expectWrittenDoc(writes[0].data, manager.toJSON(), 'archivedAt');
  });
});
