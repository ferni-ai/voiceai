/**
 * The chat memory tools log the length of what the caller asked to recall, remember, reinforce or
 * update, never the words. Each row drives the real memoryExecutor with an invented line in every
 * free-text argument, captures every log call at every level, and asserts that no captured field
 * holds that line and that each tool's own log line carries its length. One row per tool.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolExecutionContext } from '../types.js';

const cap = vi.hoisted(() => {
  const calls: Array<{ level: string; fields: unknown; msg: unknown }> = [];
  const logger: Record<string, unknown> = {};
  for (const level of ['info', 'warn', 'error', 'debug', 'trace', 'fatal']) {
    logger[level] = (fields: unknown, msg?: unknown) => calls.push({ level, fields, msg });
  }
  logger.child = () => logger;
  // A Firestore that takes every write and reads back nothing.
  const empty = { docs: [], empty: true, size: 0, exists: false, data: () => undefined };
  const node = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, key) => {
        if (key === 'then') return undefined;
        if (key === 'get') return async () => ({ ...empty, forEach: () => {} });
        if (key === 'set' || key === 'update' || key === 'add' || key === 'delete') {
          return async () => node();
        }
        return () => node();
      },
    });
  return { calls, logger, db: node(), cached: null as string | null };
});

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getLogger: () => cap.logger,
  safeLog: () => cap.logger,
  createLogger: () => cap.logger,
}));
vi.mock('../../../../utils/firebase-admin-app.js', () => ({ getAdminFirestore: () => cap.db }));
vi.mock('../../../../memory/embeddings.js', () => ({
  embed: vi.fn().mockRejectedValue(new Error('no embeddings in tests')),
  cosineSimilarity: vi.fn(),
}));
vi.mock('../../../../memory/semantic-rag.js', () => ({
  getRAGContext: vi.fn().mockResolvedValue({ results: [] }),
}));
vi.mock('../recall-forget-guard.js', () => ({
  loadRecallForgetGuard: async () => ({ hides: () => false, keep: async (r: unknown[]) => r }),
}));
vi.mock('../../performance/session-optimizations.js', () => ({
  getCachedMemoryResult: () => (cap.cached === null ? null : { result: cap.cached }),
  cacheMemoryResult: vi.fn(),
  clearSessionMemoryCache: vi.fn(),
}));

const { memoryExecutor } = await import('../memory-executor.js');

/** Invented caller words: if any log field holds this, the words reached the logger. */
const WORDS = 'quill test the lantern shop on ninth street';
const ctx: ToolExecutionContext = { userId: 'quill-test-1', sessionId: 'quill-session-1' };

beforeEach(() => {
  cap.calls.length = 0;
  cap.cached = null;
});

const run = async (fn: string, args: Record<string, unknown>): Promise<void> => {
  try {
    await memoryExecutor.execute(fn, args, ctx);
  } catch {
    // Some tools fail later against the stub store; the log line under test came first.
  }
};

/** No captured call holds the words, and the line `msg` carries `len` = the text's length. */
function wordsNeverLogged(msg: string, len: number | number[] = WORDS.length): void {
  for (const c of cap.calls) expect(JSON.stringify(c.fields) ?? '').not.toContain(WORDS);
  const line = cap.calls.find((c) => c.msg === msg);
  expect(line, `no "${msg}" line`).toBeDefined();
  expect(line?.fields).toHaveProperty('len', len);
}

describe('chat memory tools never log the caller words', () => {
  it('recallFromMemory: the topic as a length, searched or from the session cache', async () => {
    await run('recallFromMemory', { topic: WORDS });
    wordsNeverLogged('🧠 Recalling from memory');
    cap.calls.length = 0;
    cap.cached = 'I remember a little about that.';
    await run('recallFromMemory', { topic: WORDS });
    wordsNeverLogged('💾 Memory recall from cache');
  });

  it('rememberAboutUser: the fact as a length', async () => {
    await run('rememberAboutUser', { fact: WORDS, category: 'personal', importance: 'high' });
    wordsNeverLogged('💾 Remembering fact');
  });

  it('reinforceMemory: the memory as a length', async () => {
    await run('reinforceMemory', { memory: WORDS });
    wordsNeverLogged('💪 Reinforcing memory');
  });

  it('updateMemory: the old and new facts as lengths', async () => {
    const newFact = `${WORDS} by the river`;
    await run('updateMemory', { oldFact: WORDS, newFact });
    wordsNeverLogged('✏️ Updating memory', [WORDS.length, newFact.length]);
  });
});
