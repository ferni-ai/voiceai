/**
 * generateReply's failure path logs a failed reply in several lines: the error line (or a debug
 * line for a low-priority skip), the "generateReply failed" warn, the two swallowed-rejection
 * debug lines, the session-draining debug line, and the proactive-reconnection and graceful-exit
 * failure lines. A reply error can quote the
 * prompt or the caller (a name, a place), and an error's stack starts with its message, so each
 * line carries the error class, never its message or stack (#4949). Each row names the lines it
 * must see, so it cannot pass by never logging.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
const h = vi.hoisted(() => ({ logged: [] as unknown[][] }));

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

vi.mock('../../../speech/direction/index.js', () => ({ sayInOwnWords: vi.fn() }));

vi.mock('../gateway/reconnection.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../gateway/reconnection.js')>()),
  handleGeminiDeath: () => Promise.reject(new Error(`reconnect failed for ${SENTINEL}`)),
  triggerGracefulExit: () => Promise.reject(new Error(`exit failed for ${SENTINEL}`)),
}));

const { generateReply, markSessionReady, prewarmSession, prewarmSessionAsync, resetSessionState } =
  await import('../generate-reply-gateway.js');
const { PREWARM_TIMEOUT_MS } = await import('../../../config/timeouts.js');

const SESSION = 'gateway-logs-session';

function failingSession(message: string, onPlayout = false) {
  const playout = () => Promise.reject(new Error(message));
  return {
    generateReply: vi.fn(() => {
      if (onPlayout) return { waitForPlayout: playout };
      throw new Error(message);
    }),
    say: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  };
}

async function fail(message: string, priority: 'low' | 'high' = 'high', onPlayout = false) {
  const session = failingSession(message, onPlayout);
  const out = await generateReply(session as never, SESSION, {
    instructions: 'Say hello',
    context: 'logs-row',
    priority,
  });
  // Let the fire-and-forget reconnection and exit handlers log.
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  return out;
}

const linesFor = (match: (message: string) => boolean): Array<Record<string, unknown>> =>
  h.logged.filter((a) => match(String(a[1]))).map((a) => a[0] as Record<string, unknown>);

beforeEach(() => {
  h.logged.length = 0;
  resetSessionState(SESSION);
  markSessionReady(SESSION);
});

describe('generateReply failure logs', () => {
  it('the error line and the failed warn carry the error class, not the caller words', async () => {
    const out = await fail(`model rejected the turn about ${SENTINEL}`);
    expect(out.success).toBe(false);

    const errors = linesFor((m) => m.startsWith('🚨 [GATEWAY] Gemini error:'));
    const failed = linesFor((m) => m === '❌ [GATEWAY] generateReply failed');
    const swallowed = linesFor(
      (m) => m === '🔇 [GATEWAY] Swallowed dangling generateReply rejection'
    );
    expect(errors).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(swallowed).toHaveLength(1);
    expect(swallowed[0]).toMatchObject({ error: 'Error' });
    expect(errors[0]).toMatchObject({ sessionId: SESSION, error: 'Error' });
    expect(errors[0]).not.toHaveProperty('stackPreview');
    expect(failed[0]).toMatchObject({ sessionId: SESSION, error: 'Error' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });

  it("a low-priority skip's debug line carries the error class, not the caller words", async () => {
    await fail(`backchannel rejected near ${SENTINEL}`, 'low');

    const skips = linesFor((m) => m.startsWith('⏭️ [GATEWAY] Gemini low-priority skip:'));
    expect(skips).toHaveLength(1);
    expect(skips[0]).toMatchObject({ priority: 'low', error: 'Error' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });

  it('the swallowed playout rejection carries the error class, not the caller words', async () => {
    await fail(`playout dropped while saying ${SENTINEL}`, 'high', true);

    const playout = linesFor((m) => m === '🔇 [GATEWAY] Swallowed dangling playout rejection');
    expect(playout).toHaveLength(1);
    expect(playout[0]).toMatchObject({ error: 'Error' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });

  it('the session-draining debug line carries the error class, not the caller words', async () => {
    await fail(`AgentSession is not running (last turn: ${SENTINEL})`);

    const draining = linesFor((m) => m.startsWith('🔄 [GATEWAY] Session draining'));
    expect(draining).toHaveLength(1);
    expect(draining[0]).toMatchObject({ sessionId: SESSION, error: 'Error' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });

  it('the reconnection and graceful-exit failure lines carry the error class, not the caller words', async () => {
    // A dead socket marks the model dead: the second failure tries to reconnect, the third exits.
    const dead = `WebSocket is not open while saying ${SENTINEL}`;
    await fail(dead);
    await fail(dead);
    await fail(dead);

    const reconnect = linesFor((m) => m === 'Proactive reconnection failed');
    const exit = linesFor((m) => m === 'Graceful exit failed');
    expect(reconnect.length).toBeGreaterThanOrEqual(1);
    expect(exit).toHaveLength(1);
    for (const line of [...reconnect, ...exit]) expect(line).toMatchObject({ error: 'Error' });
    expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
  });
});

/** A session whose replies play out (or never do), and whose interrupt throws with caller words. */
function interruptingSession(playout: () => Promise<void> = () => Promise.resolve()) {
  return {
    generateReply: vi.fn(() => ({ waitForPlayout: playout })),
    interrupt: vi.fn(() => {
      throw new Error(`interrupt refused while saying ${SENTINEL}`);
    }),
    say: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  };
}

const reply = (session: unknown, options: Record<string, unknown>) =>
  generateReply(session as never, SESSION, { instructions: 'Say hello', ...options } as never);

const tick = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** The named line was logged, carries the error class, and no logged field holds the caller words. */
function expectClassOnly(message: string) {
  const lines = linesFor((m) => m === message);
  expect(lines.length).toBeGreaterThanOrEqual(1);
  for (const line of lines) expect(line).toMatchObject({ error: 'Error' });
  expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
}

describe('interrupt failure logs', () => {
  it('a failed interrupt of an active response logs the error class only', async () => {
    const session = interruptingSession();
    // A reply that does not wait for playout keeps the response marked active.
    await reply(session, { context: 'first', priority: 'high', waitForPlayout: false });
    await reply(session, { context: 'second', priority: 'high' });
    expectClassOnly('Active response interrupt failed (non-critical, continuing anyway)');
  });

  it('a failed interrupt of a low-priority response logs the error class only', async () => {
    const session = interruptingSession();
    // The low-priority reply is still in flight when the high-priority one starts.
    const low = reply(session, { context: 'backchannel', priority: 'low', waitForPlayout: false });
    const high = reply(session, { context: 'answer', priority: 'high' });
    await Promise.all([low, high]);
    expectClassOnly('Low-priority interrupt failed (non-critical, continuing anyway)');
  });

  it('a failed interrupt on a reply timeout logs the error class only', async () => {
    const session = interruptingSession(() => new Promise<void>(() => {}));
    const out = await reply(session, { context: 'slow', priority: 'high', timeoutMs: 20 });
    expect(out.success).toBe(false);
    expectClassOnly('Session interrupt failed (non-critical)');
  });
});

describe('prewarm failure logs', () => {
  beforeEach(() => {
    vi.stubEnv('SKIP_PREWARM_GENERATEREPLY', 'false');
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    return () => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
  });

  it('a failed interrupt on the prewarm timeout logs the error class only', async () => {
    vi.useFakeTimers();
    const session = interruptingSession(() => new Promise<void>(() => {}));
    const done = prewarmSession(session as never, SESSION);
    await vi.advanceTimersByTimeAsync(PREWARM_TIMEOUT_MS);
    expect(await done).toBe(false);
    expectClassOnly('🔇 [GATEWAY] Prewarm interrupt failed (non-critical)');
    expectClassOnly('⚠️ [GATEWAY] Prewarm timeout - session marked ready for lazy connection');
  });

  it('a prewarm that times out with caller words logs the error class only', async () => {
    const session = interruptingSession(() =>
      Promise.reject(new Error(`timeout while greeting ${SENTINEL}`))
    );
    expect(await prewarmSession(session as never, SESSION)).toBe(false);
    await tick();
    expectClassOnly('🔇 [GATEWAY] Swallowed prewarm rejection');
    expectClassOnly('⚠️ [GATEWAY] Prewarm timeout - session marked ready for lazy connection');
  });

  it('a prewarm that fails with caller words logs the error class only', async () => {
    const session = interruptingSession(() =>
      Promise.reject(new Error(`socket closed while greeting ${SENTINEL}`))
    );
    expect(await prewarmSession(session as never, SESSION)).toBe(false);
    await tick();
    expectClassOnly('🔇 [GATEWAY] Swallowed prewarm rejection');
    expectClassOnly('⚠️ [GATEWAY] Prewarm failed');
  });

  it('an async prewarm that throws logs the error class only', async () => {
    // The debug write before the prewarm's try is the one statement whose throw rejects it.
    vi.mocked(process.stderr.write).mockImplementationOnce(() => {
      throw new Error(`stderr closed mid-call with ${SENTINEL}`);
    });
    prewarmSessionAsync(interruptingSession() as never, SESSION);
    await tick();
    expectClassOnly('🔇 [GATEWAY] Async prewarm error');
  });
});
