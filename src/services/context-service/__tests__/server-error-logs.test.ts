/**
 * The standalone context service logs a failed context build, a failed search, a failed request, an
 * unhandled request failure and a failed start. A build or search error can quote the caller (the
 * request carries the caller's message and query), so each line carries the error class, never its
 * message (#4949). The server starts at import, so http's createServer is replaced by a recorder:
 * each row sends a request to the real handler, or re-imports the module with a failing start, and
 * names the line it must see.
 */
import { EventEmitter } from 'node:events';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
type Handler = (req: unknown, res: unknown) => void;
const h = vi.hoisted(() => {
  const state: {
    logged: unknown[][];
    handler: Handler | undefined;
    createServer: (fn: Handler) => unknown;
    service: Record<string, unknown>;
  } = {
    logged: [],
    handler: undefined,
    createServer: (fn) => {
      state.handler = fn;
      return { listen: () => undefined, close: () => undefined };
    },
    service: {},
  };
  return state;
});
const failure = () => new Error(`context failed for ${SENTINEL}`);
const throws = () => {
  throw failure();
};

vi.mock('../../../utils/log-redaction-install.js', () => ({}));
vi.mock('../../../personas/roster/index.js', () => ({}));
vi.mock('http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('http')>()),
  createServer: (fn: Handler) => h.createServer(fn),
}));
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger: Record<string, unknown> = {
    debug: capture,
    info: capture,
    warn: capture,
    error: capture,
  };
  logger.child = () => logger;
  return {
    ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
    createLogger: () => logger,
  };
});
vi.mock('../index.js', () => ({ getContextService: () => h.service }));

/** Sends one request through the recorded handler and waits for the response to end. */
async function send(
  url: string,
  body: unknown,
  writeHead: () => void = () => undefined
): Promise<void> {
  const req = Object.assign(new EventEmitter(), { url, method: 'POST' });
  const ended = new Promise<void>((resolve) => {
    h.handler?.(req, { writeHead, end: () => resolve() });
  });
  req.emit('data', Buffer.from(JSON.stringify(body)));
  req.emit('end');
  await ended;
}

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

const build = {
  userId: 'user-riley-test',
  userMessage: SENTINEL,
  personaId: 'ferni',
  sessionId: 'context-error-logs',
};
// Each start adds SIGTERM and SIGINT handlers to this process; take them off again.
const signals = ['SIGTERM', 'SIGINT'] as const;
const before = new Map(signals.map((s) => [s, process.listeners(s)]));
afterAll(() => {
  for (const s of signals)
    for (const l of process.listeners(s)) if (!before.get(s)?.includes(l)) process.off(s, l);
});
await import('../server.js');

const recordServer = h.createServer;
afterEach(() => {
  h.logged.length = 0;
  h.service = {};
  h.createServer = recordServer;
  vi.restoreAllMocks();
});

describe('the context service logs failures without the caller words', () => {
  it('a context build that fails logs the error class only', async () => {
    h.service.buildContext = () => Promise.reject(failure());
    await send('/context/build', build);
    await expectClassOnly('Context build failed');
  });

  it('a search that fails logs the error class only', async () => {
    h.service.search = () => Promise.reject(failure());
    await send('/context/search', { query: SENTINEL, userId: 'user-riley-test' });
    await expectClassOnly('Search failed');
  });

  it('a request that fails logs the error class only', async () => {
    h.service.clearCache = throws;
    await send('/context/cache/clear', {});
    await expectClassOnly('Request handler error');
  });

  it('a request that fails after its handler logs the error class only', async () => {
    let first = true;
    await send('/health', {}, () => {
      if (first) {
        first = false;
        throw failure();
      }
    });
    await expectClassOnly('Unhandled request error');
  });

  it('a start that fails logs the error class only', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    h.createServer = throws; // afterEach puts the recorder back
    vi.resetModules();
    await import('../server.js');
    await expectClassOnly('Fatal error');
    expect(exit).toHaveBeenCalledWith(1);
  });
});
