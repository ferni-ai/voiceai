/**
 * A live call logs five failures from code that wraps the session: the LiveKit patch check, the
 * barge-in fast path's interrupt, the turn keeper's clearUserTurn and generateReply, and a
 * confirm note that could not be added. An error can quote the caller (a reply's prompt, a note's
 * text), so each line carries the error class, never its message (#4949). Each row drives the
 * callback live-call-behaviors hands to the real collaborator, and names the line it must see.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
const h = vi.hoisted(() => ({
  logged: [] as unknown[][],
  fastPath: undefined as undefined | { interrupt: () => boolean | void },
  keeper: undefined as undefined | { reply: (userInput?: string) => void },
  note: undefined as undefined | ((text: string) => void),
}));
const failure = () => new Error(`failed for ${SENTINEL}`);

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger = { debug: capture, info: capture, warn: capture, error: capture };
  Object.assign(logger, { child: () => logger });
  return {
    ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
// The patch check reads LiveKit's agent_activity.js; that read fails with the caller's words.
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const readFile = ((path: unknown, ...rest: unknown[]) =>
    String(path).endsWith('agent_activity.js')
      ? Promise.reject(failure())
      : (real.readFile as (...a: unknown[]) => unknown)(path, ...rest)) as typeof real.readFile;
  return { ...real, default: { ...real, readFile }, readFile };
});
vi.mock('../barge-in-fastpath.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../barge-in-fastpath.js')>();
  const create: typeof real.createBargeInFastPath = (deps) =>
    real.createBargeInFastPath((h.fastPath = deps));
  return { ...real, createBargeInFastPath: create };
});
vi.mock('../turn-keeper.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../turn-keeper.js')>();
  const create: typeof real.createTurnKeeper = (deps) => real.createTurnKeeper((h.keeper = deps));
  return { ...real, createTurnKeeper: create };
});
vi.mock(
  '../../../tools/domains/communication/outreach/outreach-confirm.js',
  async (importOriginal) => {
    const real =
      await importOriginal<
        typeof import('../../../tools/domains/communication/outreach/outreach-confirm.js')
      >();
    const listeners: typeof real.outreachConfirmListeners = (session, owner, note) =>
      real.outreachConfirmListeners(session, owner, (h.note = note));
    return { ...real, outreachConfirmListeners: listeners };
  }
);
vi.mock('../recall-note.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../recall-note.js')>()),
  addRecallNote: () => {
    throw failure();
  },
}));

const { installLiveCallBehaviors } = await import('../live-call-behaviors.js');

/** installLiveCallBehaviors on a fake session whose every call throws with the caller's words. */
function liveCall(trace: 'on' | 'off' = 'off') {
  vi.stubEnv('INTERRUPT_TRACE', trace);
  const session = {
    on: () => undefined,
    interrupt: () => {
      throw failure();
    },
    clearUserTurn: vi.fn(),
    generateReply: vi.fn(),
    currentAgent: {},
  };
  installLiveCallBehaviors({
    session: session as never,
    sessionWithEvents: session,
    sessionEventHandlers: [],
    cleanupFunctions: [],
    sessionId: 's1',
    userId: 'u1',
  });
  return session;
}

const linesFor = (message: string): Array<Record<string, unknown>> =>
  h.logged
    .filter((a) => String(a[1]).includes(message))
    .map((a) => a[0] as Record<string, unknown>);

/** The named line was logged, each time with the error class, and no line holds the words. */
function expectClassOnly(message: string): void {
  const lines = linesFor(message);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(line).toMatchObject({ error: 'Error' });
  expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
}

afterEach(() => {
  h.logged.length = 0;
  vi.unstubAllEnvs();
});

describe('a live call logs failures without the caller words', () => {
  it('a failed LiveKit patch check logs the error class only', async () => {
    liveCall('on');
    await vi.waitFor(() => expect(linesFor('LK_PATCH_CHECK failed')).toHaveLength(1));
    expectClassOnly('LK_PATCH_CHECK failed');
  });

  it('a barge-in whose interrupt throws logs the error class only', () => {
    liveCall();
    expect(h.fastPath?.interrupt()).toBe(false);
    expectClassOnly('barge-in fast path: interrupt failed');
  });

  it('a turn keeper whose clearUserTurn throws logs the error class only', () => {
    const session = liveCall();
    session.clearUserTurn.mockImplementation(() => {
      throw failure();
    });
    h.keeper?.reply('the words LiveKit never committed');
    expectClassOnly('turn keeper: clearUserTurn failed');
  });

  it('a turn keeper whose generateReply throws logs the error class only', () => {
    const session = liveCall();
    session.generateReply.mockImplementation(() => {
      throw failure();
    });
    h.keeper?.reply();
    expectClassOnly('turn keeper: generateReply failed');
  });

  it('a confirm note that cannot be added logs the error class only', () => {
    liveCall();
    h.note?.(`texted ${SENTINEL}`);
    expectClassOnly('OUTREACH_SERVER_CONFIRM: note not added');
  });
});
