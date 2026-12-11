/**
 * safeGenerateReply and safeSay log a failed reply, a failed fallback, the swallowed legacy
 * rejection and a failed say. A reply error can quote the prompt or the caller (a name, a place),
 * so each line carries the error class, never its message (#4949). The gateway's returned
 * `error` is that message, so the used-fallback line drops it: the gateway logs the class itself.
 * Each row names the line it must see, so it cannot pass by never logging.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
const h = vi.hoisted(() => ({
  logged: [] as unknown[][],
  gateway: vi.fn(),
  sayInOwnWords: vi.fn(),
}));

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
vi.mock('../generate-reply-gateway.js', () => ({ generateReply: h.gateway }));
vi.mock('../../../speech/direction/index.js', () => ({ sayInOwnWords: h.sayInOwnWords }));

const { safeGenerateReply, safeSay } = await import('../safe-generate-reply.js');

const failure = () => new Error(`reply failed for ${SENTINEL}`);
/** A fresh session per row: each gets its own guard, so no rate limit or open breaker. */
const session = (extra: Record<string, unknown> = {}) => ({
  say: vi.fn(),
  generateReply: vi.fn(),
  ...extra,
});
const linesFor = (message: string): Array<Record<string, unknown>> =>
  h.logged
    .filter((a) => String(a[1]).includes(message))
    .map((a) => a[0] as Record<string, unknown>);

function expectNoWords(): void {
  expect(JSON.stringify(h.logged)).not.toContain(SENTINEL);
}

/** The named line was logged, each time with the error class, and no line holds the words. */
function expectClassOnly(message: string): void {
  const lines = linesFor(message);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(line).toMatchObject({ error: 'Error' });
  expectNoWords();
}

beforeEach(() => {
  h.logged.length = 0;
  h.gateway.mockReset();
  h.sayInOwnWords.mockReset();
});

describe('safeGenerateReply failure logs', () => {
  it('a reply the gateway answered with its fallback logs no error text', async () => {
    h.gateway.mockResolvedValue({ success: false, usedFallback: true, error: `no ${SENTINEL}` });
    await safeGenerateReply(session() as never, { instructions: 'Say hello', sessionId: 's1' });
    const lines = linesFor('generateReply failed, used fallback');
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toHaveProperty('error');
    expectNoWords();
  });

  it('a thrown reply logs the error class only', async () => {
    h.gateway.mockRejectedValue(failure());
    await safeGenerateReply(session() as never, { instructions: 'Say hello', sessionId: 's1' });
    expectClassOnly('❌ generateReply failed');
  });

  it('a fallback that throws logs the error class only', async () => {
    h.gateway.mockRejectedValue(failure());
    h.sayInOwnWords.mockImplementation(() => {
      throw failure();
    });
    await safeGenerateReply(session() as never, {
      instructions: 'Say hello',
      sessionId: 's1',
      fallbackMessage: "I'm here.",
    });
    expectClassOnly('Fallback failed');
  });

  it('a legacy reply that rejects after the timeout logs the error class only', async () => {
    const late = () =>
      new Promise<void>((_, reject) => {
        setTimeout(() => reject(failure()), 30);
      });
    const legacy = session({ generateReply: vi.fn(() => ({ waitForPlayout: late })) });
    await safeGenerateReply(legacy as never, { instructions: 'Say hello', timeoutMs: 5 });
    await new Promise((resolve) => {
      setTimeout(resolve, 60);
    });
    expectClassOnly('Swallowed dangling generateReply rejection');
  });
});

describe('safeSay failure logs', () => {
  it('a say that throws logs the error class only', async () => {
    const throwing = session({
      say: vi.fn(() => {
        throw failure();
      }),
    });
    expect(await safeSay(throwing as never, 'hello', { timeoutMs: 20 })).toBe(false);
    expectClassOnly('safeSay() failed');
  });
});
