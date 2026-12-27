/**
 * The speech duration filter in transcript-handler.ts: a final caller transcript whose speech
 * lasted more than 0 and less than 150 ms is noise (a click, a pop), so it is dropped before it
 * becomes a turn, and the stored duration is cleared so the next transcript is judged afresh.
 * The real handler runs on a final transcript; everything it touches outside the filter is a
 * no-op stub. A saved turn is read from `userData.lastUserMessage`, which the handler writes
 * synchronously once a transcript passes every filter. Invented lines only.
 */
import { describe, expect, it, vi } from 'vitest';

const quiet = vi.hoisted(() => {
  /** A logger whose every method (and child) does nothing. */
  const silent = (): unknown => {
    const noop = (): void => undefined;
    const logger: unknown = new Proxy(noop, {
      get: (_t, k) => (k === 'then' ? undefined : k === 'child' ? () => logger : noop),
    });
    return logger;
  };
  return { silent };
});
vi.mock('@livekit/agents', async (orig) => ({
  ...(await orig<typeof import('@livekit/agents')>()),
  log: () => quiet.silent(),
}));
vi.mock('../../../services/diagnostic-logger.js', () => {
  const diag = quiet.silent();
  return { diag, default: diag };
});

import { createTranscriptHandler } from '../transcript-handler.js';

const LINE = 'I put the green watering can back in the shed';
const persona = { id: 'ferni', name: 'Ferni' };
const listening = { isAgentSpeaking: () => false };
const silence = { topicsDiscussed: [], memorableMoments: [] };
let n = 0;

/** Anything the handler touches that isn't under test: every property is a no-op. */
function stub(): never {
  const fn = (): unknown => proxy;
  const proxy: unknown = new Proxy(fn, {
    get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : proxy),
    apply: () => proxy,
  });
  return proxy as never;
}

/** A real transcript handler for one call; `userData` is the call's live state. */
function call(userData: Record<string, unknown>) {
  const sessionId = `short-speech-${++n}`;
  const userId = `user-${sessionId}`;
  Object.assign(userData, { userId, turnCount: 3 });
  const { handler } = createTranscriptHandler({
    room: stub(),
    session: stub(),
    services: stub(),
    sessionPersona: persona as never,
    conversationManager: listening as never,
    voiceHumanization: null,
    userData: userData as never,
    userId,
    sessionId,
    silenceContext: silence as never,
    dynamicToolLoader: {
      processMessage: async () => [],
      getLoadedDomains: () => [],
      getToolsForDomains: () => ({}),
    },
    agent: stub(),
    autoOptimizer: { processUserMessage: () => undefined },
  });
  const say = async (words: string) => {
    handler({ transcript: words, isFinal: true } as never);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 30);
    });
  };
  return { say };
}

describe('speech under 150 ms is dropped before it becomes a turn', () => {
  it('80 ms of speech: no turn is saved, and the stored duration is cleared', async () => {
    const userData: Record<string, unknown> = { lastSpeechDurationMs: 80 };
    const { say } = call(userData);
    await say(LINE);
    expect(userData.lastUserMessage).toBeUndefined();
    expect(userData.lastSpeechDurationMs).toBeUndefined();
  });

  it('control: the same line after 400 ms of speech is saved as the turn', async () => {
    const userData: Record<string, unknown> = { lastSpeechDurationMs: 400 };
    const { say } = call(userData);
    await say(LINE);
    expect(userData.lastUserMessage).toBe(LINE);
  });

  it.each([
    [149, false],
    [150, true],
    [0, true],
    [undefined, true],
  ])('a duration of %s ms: saved as the turn = %s', async (ms, saved) => {
    const userData: Record<string, unknown> = { lastSpeechDurationMs: ms };
    const { say } = call(userData);
    await say(LINE);
    expect(userData.lastUserMessage).toBe(saved ? LINE : undefined);
  });

  it('after a drop, the next final transcript is judged afresh and saved', async () => {
    const userData: Record<string, unknown> = { lastSpeechDurationMs: 80 };
    const { say } = call(userData);
    await say('The shed door sticks when it rains');
    expect(userData.lastUserMessage).toBeUndefined();
    await say(LINE);
    expect(userData.lastUserMessage).toBe(LINE);
  });
});
