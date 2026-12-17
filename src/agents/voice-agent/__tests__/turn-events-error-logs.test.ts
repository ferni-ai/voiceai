/**
 * The turn's event dispatch (turn-events.ts) logs a failed emotion dispatch, a behavior signal
 * that could not be sent, and a failed behavior dispatch. An error can quote the caller, so each
 * line carries the error class, never its message (#4949). Each row calls the real dispatch with
 * its collaborator failing and names the line it must see.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
const h = vi.hoisted(() => ({
  logged: [] as unknown[][],
  behavior: (() => []) as () => unknown[],
}));
const failure = () => new Error(`dispatch failed for ${SENTINEL}`);

vi.mock('@livekit/agents', async (importOriginal) => {
  const real = await importOriginal<typeof import('@livekit/agents')>();
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger: Record<string, unknown> = {
    debug: capture,
    info: capture,
    warn: capture,
    error: capture,
  };
  logger.child = () => logger;
  return { ...real, log: () => logger };
});
vi.mock('../../realtime/emotion-event-dispatcher.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  dispatchEmotionEvents: () => Promise.reject(failure()),
}));
vi.mock('../../realtime/behavior-event-dispatcher.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  dispatchBehaviorEvents: () => h.behavior(),
}));

const { dispatchTurnBehaviorEvents, dispatchTurnEmotionEvents } = await import('../turn-events.js');
type Ctx = Parameters<typeof dispatchTurnEmotionEvents>[0];

const ctx = (sendDataMessage: Ctx['sendDataMessage'] = async () => undefined): Ctx =>
  ({
    userId: 'user-riley-test',
    personaId: 'ferni',
    sessionId: 'turn-events-error-logs',
    turnCount: 3,
    emotionalResult: { primary: 'sad', intensity: 0.6, distressLevel: 0.2 },
    injections: [],
    turnCtx: llm.ChatContext.empty(),
    sendDataMessage,
  }) as unknown as Ctx;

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
  h.behavior = () => [];
});

describe('turn event dispatch logs failures without the caller words', () => {
  it('a failed emotion dispatch logs the error class only', async () => {
    expect(await dispatchTurnEmotionEvents(ctx())).toBe(0);
    expectClassOnly('Emotion event dispatch (non-critical)');
  });

  it('a behavior signal that cannot be sent logs the error class only', async () => {
    h.behavior = () => [{ event: 'stress_rising', suggestedResponse: { mode: 'calm' } }];
    await dispatchTurnBehaviorEvents(ctx(() => Promise.reject(failure())));
    expectClassOnly('Failed to emit behavior signal (non-critical)');
  });

  it('a failed behavior dispatch logs the error class only', async () => {
    h.behavior = () => {
      throw failure();
    };
    expect(await dispatchTurnBehaviorEvents(ctx())).toBe(0);
    expectClassOnly('Behavior event dispatch (non-critical)');
  });
});
