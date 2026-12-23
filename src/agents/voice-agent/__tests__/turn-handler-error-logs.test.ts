/**
 * The voice turn handler logs a failed turn, a failed error-recovery line, and three helpers
 * that fail beside the turn (the health refresh, unified intelligence, memory retrieval). An
 * error can quote the caller (a parse error quotes its input; a store error its query), so each
 * line carries the error class, never its message (#4949). The failed-turn line keeps the stack's
 * frames, which are code locations, but not its first line, which is the message.
 * Here the turn processor rejects, as on a failed turn; each row names the line it must see.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
const h = vi.hoisted(() => {
  process.env.LOG_LEVEL = 'debug'; // diag drops lines below its level, read once at import
  return {
    logged: [] as unknown[][],
    refresh: undefined as undefined | (() => Promise<void>),
  };
});
const failure = () => new Error(`turn failed for ${SENTINEL}`);

/** Both loggers the handler writes through: LiveKit's log() and diag's safe logger. */
function captureLogger(): Record<string, unknown> {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger: Record<string, unknown> = {
    trace: capture,
    debug: capture,
    info: capture,
    warn: capture,
    error: capture,
    fatal: capture,
  };
  logger.child = () => logger;
  return logger;
}

vi.mock('@livekit/agents', async (importOriginal) => {
  const real = await importOriginal<typeof import('@livekit/agents')>();
  const logger = captureLogger();
  return { ...real, log: () => logger };
});
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const logger = captureLogger();
  return {
    ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
vi.mock('../../processors/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  processTurn: vi.fn(() => Promise.reject(failure())),
}));
vi.mock('../../shared/session-health-monitor.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  initializeHealthMonitor: (_sessionId: string, refresh: () => Promise<void>) => {
    h.refresh = refresh;
  },
}));
vi.mock('../../shared/conversation-priming.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  applyConversationPriming: () => {
    throw failure();
  },
}));
vi.mock('../../integrations/unified-intelligence-integration.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getUnifiedIntelligence: () => Promise.reject(failure()),
}));
vi.mock(
  '../../../intelligence/context-builders/memory-retrieval-builder.js',
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    buildMemoryRetrievalContext: () => Promise.reject(failure()),
  })
);

const { handleUserTurn } = await import('../turn-handler.js');
type Ctx = Parameters<typeof handleUserTurn>[0];

let n = 0;
/** One turn whose processor rejects; `say` is the session's say (the error-recovery line). */
function failedTurn({ turnCount = 3, say = vi.fn() }: { turnCount?: number; say?: () => void }) {
  return handleUserTurn({
    turnCtx: llm.ChatContext.empty(),
    userText: 'How was the bus this morning?',
    contextOnly: true,
    persona: { id: 'ferni', name: 'Ferni', displayName: 'Ferni' },
    services: { sessionId: `turn-error-logs-${++n}`, userId: 'user-riley-test' },
    userData: { turnCount },
    currentSession: { say },
  } as unknown as Ctx);
}

/** The message of every captured line that holds the caller's words. */
const leaks = () =>
  h.logged.filter((a) => JSON.stringify(a).includes(SENTINEL)).map((a) => String(a[1]));
const linesFor = (message: string): Array<Record<string, unknown>> =>
  h.logged
    .filter((a) => String(a[1]).includes(message))
    .map((a) => a[0] as Record<string, unknown>);

/** The named line was logged, each time with the error class, and no line holds the words. */
function expectClassOnly(message: string): void {
  const lines = linesFor(message);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(line).toMatchObject({ error: 'Error' });
  expect(leaks()).toEqual([]);
}

afterEach(() => {
  h.logged.length = 0;
});

describe('a failed voice turn logs no caller words', () => {
  it('a failed turn logs the error class and the stack frames only', async () => {
    await failedTurn({});
    expectClassOnly('Turn processing failed');
    const [line] = linesFor('Turn processing failed');
    expect(String(line?.stack)).toMatch(/^\s+at /); // frames kept, the message line dropped
  });

  it('a failed error-recovery line logs the error class only', async () => {
    await failedTurn({
      say: () => {
        throw failure();
      },
    });
    expectClassOnly('Failed to speak error recovery');
  });

  it('a failed unified intelligence read logs the error class only', async () => {
    await failedTurn({});
    await vi.waitFor(() => expect(linesFor('Unified intelligence failed')).toHaveLength(1));
    expectClassOnly('Unified intelligence failed');
  });

  it('a failed memory retrieval logs the error class only', async () => {
    await failedTurn({});
    await vi.waitFor(() => expect(linesFor('Memory retrieval failed (non-fatal)')).toHaveLength(1));
    expectClassOnly('Memory retrieval failed (non-fatal)');
  });

  it('a failed session health refresh logs the error class only', async () => {
    await failedTurn({ turnCount: 1 });
    await h.refresh?.();
    expectClassOnly('Session health refresh failed');
  });
});
