/**
 * The standalone tool service logs a failed tool run, a failed tool list, a failed tool lookup and
 * a failed start. A tool's error can quote the caller (its parameters are the caller's request), so
 * each line carries the error class, never its message (#4949). The server starts at import, so
 * express is replaced by a recorder: each row calls the real route handler, or re-imports the module
 * with a failing start, and names the line it must see.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
type Handler = (req: { body: unknown }, res: Record<string, unknown>) => unknown;
const h = vi.hoisted(() => {
  const state: {
    logged: unknown[][];
    routes: Map<string, Handler>;
    init: () => Promise<void>;
    registry: Record<string, unknown>;
  } = { logged: [], routes: new Map(), init: () => Promise.resolve(), registry: {} };
  return state;
});
const failure = () => new Error(`tool failed for ${SENTINEL}`);
const throws = () => {
  throw failure();
};

vi.mock('../../../utils/log-redaction-install.js', () => ({}));
vi.mock('../../../personas/roster/index.js', () => ({}));
vi.mock('express', () => {
  const app = {
    use: () => app,
    get: (path: string, fn: Handler) => void h.routes.set(`GET ${path}`, fn),
    post: (path: string, fn: Handler) => void h.routes.set(`POST ${path}`, fn),
    listen: () => ({}),
  };
  return { default: Object.assign(() => app, { json: () => () => undefined }) };
});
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
    getLogger: () => logger,
  };
});
vi.mock('../../../tools/registry/index.js', () => ({
  toolRegistry: new Proxy({}, { get: (_t, key: string) => h.registry[key] }),
}));
vi.mock('../../../tools/registry/loader.js', () => ({ initializeToolRegistry: () => h.init() }));
vi.mock('../../messaging/consent.js', () => ({ registerMessagingConsent: () => undefined }));

/** A response that records its status and body. */
function response(): Record<string, unknown> {
  const res: Record<string, unknown> = {};
  res.status = (code: number) => Object.assign(res, { code });
  res.json = (body: unknown) => Object.assign(res, { body });
  return res;
}
async function call(path: string, body: unknown): Promise<void> {
  const route = h.routes.get(`POST ${path}`);
  expect(route).toBeDefined();
  await route?.({ body }, response());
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

h.registry = { getAll: () => [] };
await import('../server.js');

afterEach(() => {
  h.logged.length = 0;
  h.registry = { getAll: () => [] };
  vi.restoreAllMocks();
});

describe('the tool service logs failures without the caller words', () => {
  it('a tool run that throws logs the error class only', async () => {
    h.registry.get = () => ({ create: () => ({ execute: () => Promise.reject(failure()) }) });
    await call('/ferni.tools.v1.ToolService/Execute', {
      toolId: 'notes.save',
      parameters: { text: SENTINEL },
      context: { userId: 'user-riley-test', agentId: 'ferni', agentDisplayName: 'Ferni' },
    });
    await expectClassOnly('Tool execution failed');
  });

  it('a tool list that throws logs the error class only', async () => {
    h.registry.getAll = throws;
    await call('/ferni.tools.v1.ToolService/ListTools', {});
    await expectClassOnly('Failed to list tools');
  });

  it('a tool lookup that throws logs the error class only', async () => {
    h.registry.get = throws;
    await call('/ferni.tools.v1.ToolService/GetTool', { toolId: 'notes.save' });
    await expectClassOnly('Failed to get tool');
  });

  it('a start that fails logs the error class only', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    h.init = () => Promise.reject(failure());
    vi.resetModules();
    await import('../server.js');
    await expectClassOnly('Failed to start tool service');
    expect(exit).toHaveBeenCalledWith(1);
  });
});
