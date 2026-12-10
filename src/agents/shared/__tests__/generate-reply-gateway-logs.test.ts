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

const { generateReply, markSessionReady, resetSessionState } =
  await import('../generate-reply-gateway.js');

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
