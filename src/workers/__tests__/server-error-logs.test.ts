/**
 * The worker server logs a failed worker start and a failed server start. A worker's start error
 * can quote what it read, so each line carries the error class, never its message (#4949). The
 * server starts at import, so http's createServer and the workers are replaced: each row imports
 * the real module with one start failing and names the line it must see.
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
const h = vi.hoisted(() => {
  const state: {
    logged: unknown[][];
    createServer: () => unknown;
    startAll: () => Promise<void>;
  } = {
    logged: [],
    createServer: () => ({
      listen: (_port: number, ready: () => void) => ready(),
      close: () => undefined,
    }),
    startAll: () => Promise.resolve(),
  };
  return state;
});
const failure = () => new Error(`worker failed for ${SENTINEL}`);

vi.mock('http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('http')>()),
  createServer: () => h.createServer(),
}));
vi.mock('../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger: Record<string, unknown> = {
    debug: capture,
    info: capture,
    warn: capture,
    error: capture,
  };
  logger.child = () => logger;
  return {
    ...(await importOriginal<typeof import('../../utils/safe-logger.js')>()),
    createLogger: () => logger,
  };
});
vi.mock('../index.js', () => {
  const idle = () => Promise.resolve();
  const worker = () => ({ getStats: () => ({}) });
  return {
    getAnalyticsWorker: worker,
    getTrustWorker: worker,
    getEmbeddingWorker: worker,
    getSummarizationWorker: worker,
    getPredictionsWorker: worker,
    startAllWorkers: () => h.startAll(),
    startAnalyticsWorker: idle,
    startTrustWorker: idle,
    startEmbeddingWorker: idle,
    startSummarizationWorker: idle,
    startPredictionsWorker: idle,
    stopAllWorkers: idle,
  };
});

/** The message of every captured line that holds the caller's words. */
const leaks = () =>
  h.logged.filter((a) => JSON.stringify(a).includes(SENTINEL)).map((a) => String(a[1]));
const linesFor = (message: string): Array<Record<string, unknown>> =>
  h.logged
    .filter((a) => String(a[1] ?? a[0]).includes(message))
    .map((a) => a[0] as Record<string, unknown>);

/** The named line was logged, each time with the error class, and no line holds the words. */
async function expectClassOnly(message: string): Promise<void> {
  await vi.waitFor(() => expect(linesFor(message).length).toBeGreaterThan(0));
  for (const line of linesFor(message)) expect(line).toMatchObject({ error: 'Error' });
  expect(leaks()).toEqual([]);
}

/** Imports the server afresh (it starts at import) with process.exit stubbed. */
async function start(): Promise<ReturnType<typeof vi.spyOn>> {
  const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  vi.resetModules();
  await import('../server.js');
  return exit;
}

// Each start adds SIGTERM and SIGINT handlers to this process; take them off again.
const signals = ['SIGTERM', 'SIGINT'] as const;
const before = new Map(signals.map((s) => [s, process.listeners(s)]));
afterAll(() => {
  for (const s of signals)
    for (const l of process.listeners(s)) if (!before.get(s)?.includes(l)) process.off(s, l);
});

const recordServer = h.createServer;
afterEach(() => {
  h.logged.length = 0;
  h.startAll = () => Promise.resolve();
  h.createServer = recordServer;
  vi.restoreAllMocks();
});

describe('the worker server logs failures without the caller words', () => {
  it('a worker start that fails logs the error class only', async () => {
    h.startAll = () => Promise.reject(failure());
    const exit = await start();
    await expectClassOnly('Worker startup failed');
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('a server start that fails logs the error class only', async () => {
    h.createServer = () => {
      throw failure();
    }; // afterEach puts the recorder back
    const exit = await start();
    await expectClassOnly('Fatal error');
    expect(exit).toHaveBeenCalledWith(1);
  });
});
