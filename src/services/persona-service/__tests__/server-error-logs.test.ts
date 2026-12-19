/**
 * The standalone persona service logs a failed persona bundle, a failed system prompt, a failed
 * persona lookup, a failed persona list and a failed start. An error can quote what it was given,
 * so each line carries the error class, never its message (#4949). The server starts at import, so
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
    getAgentOrNull: (id: string) => Promise<unknown>;
    getAllAgents: () => Promise<unknown[]>;
    loadBundle: (id: string) => Promise<unknown>;
  } = {
    logged: [],
    routes: new Map(),
    getAgentOrNull: () => Promise.resolve(null),
    getAllAgents: () => Promise.resolve([]),
    loadBundle: () => Promise.resolve(null),
  };
  return state;
});
const failure = () => new Error(`persona failed for ${SENTINEL}`);
const fails = () => Promise.reject(failure());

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
vi.mock('../../../personas/registry/unified-registry.js', () => ({
  AgentRegistry: {
    getAgentOrNull: (id: string) => h.getAgentOrNull(id),
    getAllAgents: () => h.getAllAgents(),
  },
}));
vi.mock('../../../personas/bundles/loader.js', () => ({
  loadBundle: (id: string) => h.loadBundle(id),
}));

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

const agent = { id: 'ferni', name: 'Ferni', description: 'A friend' };
const P = '/ferni.personas.v1.PersonaService';
await import('../server.js');

afterEach(() => {
  h.logged.length = 0;
  h.getAgentOrNull = () => Promise.resolve(null);
  h.getAllAgents = () => Promise.resolve([]);
  h.loadBundle = () => Promise.resolve(null);
  vi.restoreAllMocks();
});

describe('the persona service logs failures without the caller words', () => {
  it('a persona bundle that fails to load logs the error class only', async () => {
    h.getAgentOrNull = () => Promise.resolve(agent);
    h.loadBundle = fails;
    await call(`${P}/GetSystemPrompt`, { personaId: 'ferni', userId: 'user-riley-test' });
    await expectClassOnly('Bundle load failed, using defaults');
  });

  it('a system prompt that fails logs the error class only', async () => {
    h.getAgentOrNull = fails;
    await call(`${P}/GetSystemPrompt`, { personaId: 'ferni', userId: 'user-riley-test' });
    await expectClassOnly('Failed to get system prompt');
  });

  it('a persona lookup that fails logs the error class only', async () => {
    h.getAgentOrNull = fails;
    await call(`${P}/GetPersona`, { personaId: 'ferni' });
    await expectClassOnly('Failed to get persona');
  });

  it('a persona list that fails logs the error class only', async () => {
    h.getAllAgents = fails;
    await call(`${P}/ListPersonas`, {});
    await expectClassOnly('Failed to list personas');
  });

  it('a start that fails logs the error class only', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    h.getAllAgents = fails;
    vi.resetModules();
    await import('../server.js');
    await expectClassOnly('Failed to start persona service');
    expect(exit).toHaveBeenCalledWith(1);
  });
});
