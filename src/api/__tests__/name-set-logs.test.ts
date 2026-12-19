/**
 * #4587 (privacy): the lines that record a caller's name being set carry its length, never the
 * name. A log line carries lengths and codes only.
 *
 * Before the fix, three more lines logged `{ name }`: fast-session-init's "Created new user
 * profile" and user-routes' "Name set from onboarding" (POST /profile) and "Name set from
 * onboarding step" (POST /onboarding). Each row runs the REAL function with the logger faked to
 * record every call (arguments and message, as JSON), asserts the line ran (its message is there,
 * with the name's length) and that none of the caller's words is in anything that was logged.
 * All data is fictional.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logged = vi.hoisted(() => [] as string[]);
vi.mock('../../utils/safe-logger.js', async (orig) => {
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

// One member with no name on the account; saveProfile records what the route wrote.
const account = vi.hoisted(() => {
  const saved: Array<{ name?: string }> = [];
  return { saved };
});
vi.mock('../../memory/store-factory.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getStore: async () => ({
    getProfileForWrite: async () => null, // a brand-new user: fastSessionStart creates the profile
    getProfile: async (id: string) => ({ id, name: undefined, linkedIdentifiers: [] }),
    getOrCreateProfile: async (id: string) => ({ id, name: undefined, linkedIdentifiers: [] }),
    saveProfile: async (profile: { name?: string }) => void account.saved.push(profile),
  }),
}));
vi.mock('../../services/data-layer/intelligent-loader.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getIntelligentLoader: () => ({ initializeSession: async () => undefined }),
  cleanupLoader: vi.fn(),
}));
vi.mock('../../services/data-layer/memory-cache-manager.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  startCacheCleanup: vi.fn(),
  clearUserCaches: vi.fn(),
}));

// The route reads its caller and body from these two; everything between them and the log is real.
const request = vi.hoisted(() => {
  const body: Record<string, unknown> = {};
  return { body };
});
vi.mock('../auth-middleware.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  requireAuth: async () => ({ userId: 'name-log-user' }),
  rateLimit: () => false,
}));
vi.mock('../helpers.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  parseBody: async () => request.body,
}));

import { fastSessionStart } from '../../services/data-layer/fast-session-init.js';
import { handleUserRoutes } from '../user-routes.js';

const NAME = 'Riley Testwell'; // 14 characters
const WORDS = ['riley', 'testwell'];

const carried = (): string[] =>
  WORDS.filter((word) => logged.join('\n').toLowerCase().includes(word));
const lines = (message: string): string[] =>
  logged.filter((entry) => entry.includes(`"${message}"`));

async function post(path: string, body: Record<string, unknown>): Promise<{ status: number }> {
  request.body = body;
  const res = {
    setHeader: vi.fn(),
    writeHead: vi.fn(),
    end: vi.fn(),
    headersSent: false,
  };
  const req = { method: 'POST', headers: {} } as unknown as IncomingMessage;
  const handled = await handleUserRoutes(
    req,
    res as unknown as ServerResponse,
    path,
    new URL(`http://localhost${path}`)
  );
  expect(handled).toBe(true);
  return { status: res.writeHead.mock.calls.at(-1)?.[0] as number };
}

beforeEach(() => {
  logged.length = 0;
  account.saved.length = 0;
});

describe('setting a caller name logs its length, never the name (#4587)', () => {
  it("fast-session-init's 'Created new user profile' line carries the name's length", async () => {
    await fastSessionStart('name-log-user', 'name-log-session', { userName: NAME });

    expect(account.saved).toHaveLength(1); // the precondition: the profile was created with it
    expect(account.saved[0].name).toBe(NAME);
    expect(lines('🆕 Created new user profile')).toHaveLength(1);
    expect(logged.join('')).toContain(`"nameLength":${NAME.length}`);
    expect(carried()).toEqual([]);
  });

  it("POST /api/user/profile's 'Name set from onboarding' line carries the name's length", async () => {
    const { status } = await post('/api/user/profile', { name: NAME });

    expect(status).toBe(200);
    expect(account.saved.at(-1)?.name).toBe(NAME); // the precondition: the name was set
    expect(lines('✨ Name set from onboarding')).toHaveLength(1);
    expect(logged.join('')).toContain(`"nameLength":${NAME.length}`);
    expect(carried()).toEqual([]);
  });

  it("POST /api/user/onboarding's 'Name set from onboarding step' line carries the length", async () => {
    const { status } = await post('/api/user/onboarding', { step: 'name', userName: NAME });

    expect(status).toBe(200);
    expect(account.saved.at(-1)?.name).toBe(NAME);
    expect(lines('✨ Name set from onboarding step')).toHaveLength(1);
    expect(logged.join('')).toContain(`"nameLength":${NAME.length}`);
    expect(carried()).toEqual([]);
  });
});
