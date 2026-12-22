/**
 * #4587 (privacy): learning a caller's name logs that a name was learned, never the name and
 * never the sentence it came from. A log line carries lengths and codes only.
 *
 * Before the fix, "Learned user name!" (user-learning-engine/engine.ts) logged `{ name, context }`
 * with the caller's whole sentence, and "Learned user name from conversation"
 * (realtime-persistence.ts) logged the name. The same shape sat in the memory diagnostics' small
 * detail line, name-sync's two lines and fast-session-init's "Name synced" line.
 *
 * Each row runs the REAL function with the logger faked to record every call (arguments and
 * message, as JSON), then asserts that none of the caller's words is in what was logged and that
 * the line ran (its message is there, with the name's length). All data is fictional.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.MEMORY_DIAGNOSTICS = 'true'; // the diagnostics module reads this once, at import
});
const logged = vi.hoisted(() => [] as string[]);
vi.mock('../../../utils/safe-logger.js', async (orig) => {
  const line = (...args: unknown[]): void => void logged.push(JSON.stringify(args));
  const logger: Record<string, unknown> = {
    debug: line,
    info: line,
    warn: line,
    error: line,
    trace: line,
    fatal: line,
  };
  logger.child = () => logger;
  return {
    ...(await orig<Record<string, unknown>>()),
    getLogger: () => logger,
    createLogger: () => logger,
  };
});

// persistExtractedDetails: a member's profile with no name; the update runs the real transformer.
vi.mock('../../../memory/firestore-store.js', () => ({
  getFirestoreStore: () => ({
    getProfile: async (userId: string) => ({ userId, extractedDetails: [] }),
    atomicProfileUpdate: async (_userId: string, update: (profile: object) => object) => update({}),
  }),
}));

// syncNameFromMemories: one stored memory that holds the caller's words.
const MEMORY = 'my name is Riley and I go hiking in Lakeview';
vi.mock('../../superhuman/firestore-utils.js', async (orig) => {
  const docs = [{ data: () => ({ content: MEMORY }) }];
  const doc = {
    collection: () => ({ limit: () => ({ get: async () => ({ docs, size: docs.length }) }) }),
    set: async () => undefined,
  };
  return {
    ...(await orig<Record<string, unknown>>()),
    getFirestoreDb: () => ({ collection: () => ({ doc: () => doc }) }),
  };
});

// fastSessionStart: a profile with no name, and name-sync that finds one.
vi.mock('../../../memory/store-factory.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getStore: async () => ({
    getProfileForWrite: async (id: string) => ({ id, name: undefined, totalConversations: 0 }),
    saveProfile: async () => undefined,
  }),
}));
vi.mock('../../data-layer/intelligent-loader.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getIntelligentLoader: () => ({ initializeSession: async () => undefined }),
  cleanupLoader: vi.fn(),
}));
vi.mock('../../data-layer/memory-cache-manager.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  startCacheCleanup: vi.fn(),
  clearUserCaches: vi.fn(),
}));
vi.mock('../../data-layer/name-sync.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  syncNameFromMemories: async () => 'Riley',
}));

import { diagnosticSmallDetailExtracted } from '../../../diagnostics/memory-pipeline-diagnostics.js';
import { UserLearningEngine } from '../../../intelligence/user-learning-engine/engine.js';
import { createUserProfile } from '../../../types/user-profile.js';
import { fastSessionStart } from '../../data-layer/fast-session-init.js';
import { persistExtractedDetails } from '../realtime-persistence.js';

const SAID = 'hi, my name is Riley Testwell and I just moved to Lakeview';
const WORDS = ['riley', 'testwell', 'just moved', 'lakeview', 'hiking', 'my name is'];

const carried = (): string[] =>
  WORDS.filter((word) => logged.join('\n').toLowerCase().includes(word));
const lines = (message: string): string[] => logged.filter((entry) => entry.includes(message));

beforeEach(() => {
  logged.length = 0;
});

describe('learning a caller name logs that it was learned, never the words (#4587)', () => {
  it("the learning engine's line carries the name's length, not the name or the sentence", () => {
    const profile = createUserProfile('learned-engine-user');
    expect(profile.name).toBeUndefined();

    new UserLearningEngine().processUserTurn(
      SAID,
      {
        emotion: { primary: 'neutral', intensity: 0.1, confidence: 0.5, distressLevel: 0 },
        intent: { primary: 'statement', confidence: 0.5 },
        state: {},
      } as never,
      profile
    );

    expect(profile.name).toBeTruthy(); // the precondition: a name was learned from the sentence
    expect(lines('Learned user name')).toHaveLength(1);
    expect(logged.join('')).toContain(`"nameLength":${profile.name?.length}`);
    expect(carried()).toEqual([]);
  });

  it("persistExtractedDetails' line carries the name's length, not the name", async () => {
    await persistExtractedDetails('Hp4vNw8QzR2tLx6Kc9Jm1Bd04587', [
      { type: 'user_name', value: 'Riley' },
    ]);

    expect(lines('Learned user name from conversation')).toHaveLength(1); // the line ran
    expect(logged.join('')).toContain('"nameLength":5');
    expect(carried()).toEqual([]);
  });

  it("the memory diagnostics' small-detail line carries the value's length, not the value", () => {
    diagnosticSmallDetailExtracted('learned-diag-session', {
      type: 'user_name',
      value: 'Riley Testwell',
    });

    expect(lines('Small detail extracted')).toHaveLength(1);
    expect(logged.join('')).toContain('"valueLength":14');
    expect(carried()).toEqual([]);
  });

  it("name-sync's lines carry the name's length and the memory's length, not their words", async () => {
    const { syncNameFromMemories } = await vi.importActual<
      typeof import('../../data-layer/name-sync.js')
    >('../../data-layer/name-sync.js');

    const found = await syncNameFromMemories('learned-sync-user'); // the memory holds a name
    expect(found).toBeTruthy();
    expect(lines('Extracted name from memory')).toHaveLength(1);
    expect(logged.join('')).toContain(`"nameLength":${found?.length}`);
    expect(carried()).toEqual([]);

    logged.length = 0;
    const profile = createUserProfile('learned-sync-user', 'Riley');
    await syncNameFromMemories('learned-sync-user', profile); // a name already on the profile
    expect(lines('Name already set in profile')).toHaveLength(1);
    expect(carried()).toEqual([]);
  });

  it("fast-session-init's 'Name synced' line carries the name's length, not the name", async () => {
    await fastSessionStart('learned-fast-user', 'learned-fast-session');
    await vi.waitFor(() => expect(lines('Name synced from memories')).toHaveLength(1));

    expect(logged.join('')).toContain('"nameLength":5');
    expect(carried()).toEqual([]);
  });
});
