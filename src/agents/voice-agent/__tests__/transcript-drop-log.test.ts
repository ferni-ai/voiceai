/**
 * A final caller transcript that never becomes a saved turn leaves at one of three exits in
 * transcript-handler.ts: the validator, the short-speech filter, or the phantom check after an
 * interruption. Each exit now writes one info line naming the exit, with counts only. The real
 * handler runs; every log call it makes is captured (safe-logger, the LiveKit logger, diag),
 * and the drop lines are kept apart. Every input carries an invented marker that must never reach
 * a field or any log call. Invented lines only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => {
  const lines: Array<{ fields: Record<string, unknown>; msg: string }> = [];
  /** Every log call on any logger, as text: the words must reach none of them. */
  const all: string[] = [];
  const asText = (args: unknown[]): string => {
    try {
      return JSON.stringify(args, (_k, v: unknown) => (v instanceof Error ? v.message : v));
    } catch {
      return args.map(String).join(' ');
    }
  };
  /** A logger whose every method (and child) records its arguments. */
  const recorder = (): unknown => {
    const record = (...args: unknown[]): void => {
      all.push(asText(args));
    };
    const logger: unknown = new Proxy(record, {
      get: (_t, k) => (k === 'then' ? undefined : k === 'child' ? () => logger : record),
    });
    return logger;
  };
  return { lines, all, asText, recorder };
});
vi.mock('../../../utils/safe-logger.js', async (orig) => {
  const real = await orig<typeof import('../../../utils/safe-logger.js')>();
  const createLogger = (bindings: Record<string, unknown>) => {
    if (bindings.module !== 'TranscriptDrop') return cap.recorder();
    const record = (fields: Record<string, unknown>, msg: string): void => {
      cap.all.push(cap.asText([fields, msg]));
      cap.lines.push({ fields, msg });
    };
    return { debug: record, info: record, warn: record, error: record };
  };
  const safeLog = () => cap.recorder();
  return { ...real, createLogger, safeLog, getLogger: safeLog, default: safeLog };
});
vi.mock('@livekit/agents', async (orig) => ({
  ...(await orig<typeof import('@livekit/agents')>()),
  log: () => cap.recorder(),
}));
vi.mock('../../../services/diagnostic-logger.js', () => {
  const diag = cap.recorder();
  return { diag, default: diag };
});

import { createTranscriptHandler } from '../transcript-handler.js';
import { logTranscriptDrop } from '../transcript-drop-log.js';

const MARKER = 'Vorquellinax';
/** Sorted: exit name, reason enum, the three counts, the call, and drops held back by the limit. */
const ALLOWED = [
  'exit',
  'msSinceAgentSpoke',
  'reason',
  'sessionId',
  'speechMs',
  'suppressed',
  'textLength',
];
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
  const sessionId = `drop-log-${++n}`;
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
  return { sessionId, say };
}

/** The one drop line for this call: exactly the allowed fields, and no trace of the words. */
function onlyLine(sessionId: string) {
  const mine = cap.lines.filter((l) => l.fields.sessionId === sessionId);
  expect(mine).toHaveLength(1);
  const { fields, msg } = mine[0];
  expect(Object.keys(fields).sort()).toEqual(ALLOWED);
  expect(msg).toBe('Caller transcript dropped before the turn was saved');
  expect(JSON.stringify(fields).toLowerCase()).not.toContain(MARKER.toLowerCase());
  expect(typeof fields.textLength).toBe('number');
  return fields;
}

beforeEach(() => {
  cap.lines.length = 0;
  cap.all.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/**
 * Runs `act` on prod's database (dev logs words by design, #4392) and returns every log call it
 * made: the captured loggers plus anything written to the console, stdout or stderr.
 */
async function everyLogCall(act: () => Promise<void>): Promise<string[]> {
  vi.stubEnv('FIRESTORE_DATABASE', '(default)');
  const raw: string[] = [];
  const keep = (...args: unknown[]): void => {
    raw.push(cap.asText(args));
  };
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, m).mockImplementation(keep);
  }
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => (keep(String(chunk)), true));
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => (keep(String(chunk)), true));
  await act();
  vi.restoreAllMocks();
  return [...cap.all, ...raw];
}

describe('no log call on a drop path carries what the caller said', () => {
  it('each exit: the marker reaches no log call, though the turn trace and drop line are logged', async () => {
    const echo = `The ${MARKER} lantern is on the porch tonight`;
    const drops = [
      call({ lastAgentResponse: echo, lastAgentSpeechEndTime: Date.now() - 300 }),
      call({ lastSpeechDurationMs: 80 }),
      call({
        wasInterrupted: true,
        lastAgentResponse: 'Tell me how the garden is doing this spring',
        lastAgentSpeechEndTime: Date.now() - 500,
      }),
    ];
    const said = [echo, `I booked the ${MARKER} trip for March`, `Okay ${MARKER}`];
    const logged = await everyLogCall(async () => {
      await drops[0].say(said[0]);
      await drops[1].say(said[1]);
      await drops[2].say(said[2]);
    });
    // Must-hit controls: the capture saw the turn trace (as a length) and all three drop lines.
    expect(logged.filter((t) => t.includes('E2E_USER_INPUT'))).toHaveLength(3);
    expect(cap.lines.map((l) => l.fields.exit)).toEqual([
      'validator',
      'short_speech',
      'interrupt_echo',
    ]);
    expect(logged.filter((t) => t.toLowerCase().includes(MARKER.toLowerCase()))).toEqual([]);
  });

  it('a crisis turn dropped as short speech logs the reason code only: no words, no crisis read', async () => {
    const words = `Honestly I want to kill myself, I am done with all of it ${MARKER}`;
    const { sessionId, say } = call({ lastSpeechDurationMs: 80 });
    const logged = await everyLogCall(() => say(words));
    const fields = onlyLine(sessionId);
    expect(fields).toMatchObject({ exit: 'short_speech', reason: 'below_min_speech' });
    expect(JSON.stringify(fields)).not.toMatch(/crisis|ideation|imminent|suicid|risk|kill/i);
    const leaks = logged.filter(
      (t) => /kill myself|done with all of it/i.test(t) || t.includes(MARKER)
    );
    expect(leaks).toEqual([]);
  });
});

describe('transcript-handler: each drop exit logs why, with counts only', () => {
  it('validator: an echo of Ferni’s last reply logs exit validator, reason echo_detected', async () => {
    const echo = `The ${MARKER} lantern is on the porch tonight`;
    const userData = {
      lastAgentResponse: echo,
      lastAgentSpeechEndTime: Date.now() - 300,
      lastSpeechDurationMs: 900,
    };
    const { sessionId, say } = call(userData);
    await say(echo);
    const fields = onlyLine(sessionId);
    expect(fields).toMatchObject({
      exit: 'validator',
      reason: 'echo_detected',
      textLength: echo.length,
      speechMs: 900,
      suppressed: 0,
    });
    expect(fields.msSinceAgentSpoke).toBeGreaterThanOrEqual(300);
    expect(fields.msSinceAgentSpoke).toBeLessThan(2_500);
  });

  it('short speech: under 150 ms logs exit short_speech, reason below_min_speech', async () => {
    const words = `I booked the ${MARKER} trip for March with my sister`;
    const userData: Record<string, unknown> = { lastSpeechDurationMs: 80 };
    const { sessionId, say } = call(userData);
    await say(words);
    expect(onlyLine(sessionId)).toMatchObject({
      exit: 'short_speech',
      reason: 'below_min_speech',
      textLength: words.length,
      speechMs: 80,
      msSinceAgentSpoke: null,
      suppressed: 0,
    });
    expect(userData.lastSpeechDurationMs).toBeUndefined();
  });

  it('after an interruption: a short phantom logs exit interrupt_echo, reason phantom_after_interrupt', async () => {
    const words = `Okay ${MARKER}`;
    const userData: Record<string, unknown> = {
      wasInterrupted: true,
      lastAgentResponse: 'Tell me how the garden is doing this spring',
      lastAgentSpeechEndTime: Date.now() - 500,
      lastSpeechDurationMs: 600,
    };
    const { sessionId, say } = call(userData);
    await say(words);
    const fields = onlyLine(sessionId);
    expect(fields).toMatchObject({
      exit: 'interrupt_echo',
      reason: 'phantom_after_interrupt',
      textLength: words.length,
      speechMs: 600,
      suppressed: 0,
    });
    expect(fields.msSinceAgentSpoke).toBeGreaterThanOrEqual(500);
    expect(userData.wasInterrupted).toBe(false);
  });

  it('a turn that passes every exit logs no drop line', async () => {
    const { sessionId, say } = call({ lastSpeechDurationMs: 1_200 });
    await say(`We drove out to the ${MARKER} lake on Saturday and the water was freezing`);
    expect(cap.lines.filter((l) => l.fields.sessionId === sessionId)).toHaveLength(0);
  });

  it('two quick drops at one exit in one call write one line', async () => {
    const userData: Record<string, unknown> = { lastSpeechDurationMs: 80 };
    const { sessionId, say } = call(userData);
    await say(`First ${MARKER} try at saying this`);
    userData.lastSpeechDurationMs = 90;
    await say(`Second ${MARKER} try at saying this`);
    expect(onlyLine(sessionId)).toMatchObject({ exit: 'short_speech', speechMs: 80 });
  });
});

describe('logTranscriptDrop: about one line per exit per call every 5 s', () => {
  const times = { lastSpeechDurationMs: 100, lastAgentSpeechEndTime: 1_000 };
  const lines = (sessionId: string) =>
    cap.lines.filter((l) => l.fields.sessionId === sessionId).map((l) => l.fields);

  it('drops inside the window are counted, and the next line carries the count', () => {
    const s = `rate-${++n}`;
    expect(logTranscriptDrop(s, times, 'short_speech', 10, 10_000)).toBe(true);
    expect(logTranscriptDrop(s, times, 'short_speech', 11, 11_000)).toBe(false);
    expect(logTranscriptDrop(s, times, 'short_speech', 12, 14_999)).toBe(false);
    expect(logTranscriptDrop(s, times, 'short_speech', 13, 15_000)).toBe(true);
    expect(lines(s)).toEqual([
      expect.objectContaining({ textLength: 10, suppressed: 0, msSinceAgentSpoke: 9_000 }),
      expect.objectContaining({ textLength: 13, suppressed: 2, msSinceAgentSpoke: 14_000 }),
    ]);
  });

  it('each exit and each call has its own window', () => {
    const a = `rate-${++n}`;
    const b = `rate-${++n}`;
    logTranscriptDrop(a, times, 'short_speech', 5, 20_000);
    logTranscriptDrop(a, times, 'interrupt_echo', 5, 20_001);
    logTranscriptDrop(a, times, 'echo_detected', 5, 20_002);
    logTranscriptDrop(b, times, 'short_speech', 5, 20_003);
    expect(lines(a).map((f) => f.exit)).toEqual(['short_speech', 'interrupt_echo', 'validator']);
    expect(lines(b).map((f) => f.exit)).toEqual(['short_speech']);
  });

  it('a validator drop with no reason reads unknown; no agent speech yet reads null', () => {
    const s = `rate-${++n}`;
    logTranscriptDrop(s, { lastSpeechDurationMs: undefined }, undefined, 4, 30_000);
    expect(lines(s)).toEqual([
      expect.objectContaining({ exit: 'validator', reason: 'unknown', speechMs: null }),
    ]);
    expect(lines(s)[0].msSinceAgentSpoke).toBeNull();
  });
});
