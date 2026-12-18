/**
 * AI_NOTICE_SPOKEN, the repeat: in a call still going 3 hours after the last notice, the
 * persona says it again at the next turn boundary (its reply finished, the caller quiet),
 * never on a crisis turn, never over the caller. Recorded only when it played in full.
 */
import { EventEmitter } from 'node:events';
import { voice } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAiNotice } from '../ai-notice-wiring.js';
import {
  openingNotice,
  REPEAT_NOTICE,
  resetAiNotices,
  type NoticeRecord,
  type NoticeStore,
} from '../../shared/ai-notice.js';
import { CRISIS_GATE_SIGNAL, noteCrisisVerdictPending } from '../../safety/crisis-gate-signal.js';
import {
  crisisRiskListenerCount,
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../../../services/safety/crisis-call-risk.js';

// The notice wiring's own logger, so a row can read what a failure logged.
const noticeLog = vi.hoisted(() => ({
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const createLogger: typeof real.createLogger = (options) =>
    (options as { module?: string } | undefined)?.module === 'ai-notice-wiring'
      ? (noticeLog as unknown as ReturnType<typeof real.createLogger>)
      : real.createLogger(options);
  return { ...real, createLogger };
});

const EV = voice.AgentSessionEventTypes;
const HOUR = 60 * 60 * 1000;
const ON = { AI_NOTICE_SPOKEN: 'on' };

class FakeSession extends EventEmitter {
  said: string[] = [];
  interruptNext = false;
  /** Keep the next notice playing until playOut() or a stop, as a real one plays for seconds. */
  holdPlayout = false;
  stops = 0;
  /** Errors to throw: from say(), from the playout, from a stop. */
  fail: { say?: Error; playout?: Error; stop?: Error } = {};
  private end: (() => void) | null = null;
  say(text: string) {
    if (this.fail.say) throw this.fail.say;
    this.said.push(text);
    let end = (): void => {};
    const failed = this.fail.playout;
    const played = failed
      ? Promise.reject(failed)
      : this.holdPlayout
        ? new Promise<void>((resolve) => {
            end = resolve;
          })
        : Promise.resolve();
    this.end = end;
    // As @livekit/agents' SpeechHandle: interrupt() marks it interrupted at once, then playout ends.
    const handle = {
      interrupted: this.interruptNext,
      waitForPlayout: () => played,
      interrupt: () => {
        if (this.fail.stop) throw this.fail.stop;
        this.stops++;
        handle.interrupted = true;
        end();
        return handle;
      },
    };
    this.interruptNext = false;
    return handle;
  }
  /** The held notice plays to its end. */
  playOut() {
    this.end?.();
  }
}

let clock = 0;
let records: NoticeRecord[] = [];
const store: NoticeStore = {
  lastNoticeAt: async () => null,
  record: async (_userId, notice) => void records.push(notice),
};
const flush = () =>
  new Promise((r) => {
    setTimeout(r, 0);
  });

async function startCall(env: Record<string, string> = ON) {
  const session = new FakeSession();
  const sessionId = `session-repeat-${Math.random()}`;
  const deps = { env, store, now: () => clock, setTimer: (fn: () => void) => fn() };
  const withNotice = await openingNotice(sessionId, { userId: 'user-1', personaId: 'maya' }, deps);
  withNotice('Hey Sam, how was the hike?'); // the opening, at clock 0
  const cleanupFunctions: Array<() => void> = [];
  installAiNotice({ session, sessionId, cleanupFunctions }, deps);
  return { session, sessionId, cleanupFunctions };
}

/** One of the persona's replies finishing at `at`; `crisis` signals the crisis gate during it. */
async function reply(session: FakeSession, at: number, crisis = false) {
  clock = at - 1000;
  session.emit(EV.AgentStateChanged, { newState: 'thinking' });
  if (crisis) session.emit(CRISIS_GATE_SIGNAL, { action: 'replace' });
  session.emit(EV.AgentStateChanged, { newState: 'speaking' });
  clock = at;
  session.emit(EV.AgentStateChanged, { newState: 'listening' });
  await flush();
}

/** Crisis risk noted on the call at `at` (a pattern or a classifier read), as crisis-call-risk.ts keeps it. */
function noteRisk(sessionId: string, at: number) {
  clock = at;
  noteCrisisRisk(sessionId, at);
}

beforeEach(() => {
  clock = 0;
  records = [];
  resetAiNotices();
  resetCrisisCallRisk();
});
afterEach(() => {
  resetAiNotices();
  resetCrisisCallRisk();
});

describe('AI notice repeat (AI_NOTICE_SPOKEN=on)', () => {
  it('a call 3 hours on gets the notice again at the next turn boundary, once, and it is recorded', async () => {
    const { session } = await startCall();
    records = []; // the opening's record
    await reply(session, 1 * HOUR);
    await reply(session, 2 * HOUR + 59 * 60_000);
    expect(session.said).toEqual([]);

    await reply(session, 3 * HOUR + 60_000);
    expect(session.said).toEqual([REPEAT_NOTICE]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: 'repeat', personaId: 'maya' });

    await reply(session, 3 * HOUR + 5 * 60_000);
    expect(session.said).toEqual([REPEAT_NOTICE]); // the 3 h clock restarted
    await reply(session, 6 * HOUR + 2 * 60_000);
    expect(session.said).toEqual([REPEAT_NOTICE, REPEAT_NOTICE]);
  });

  it('a crisis turn defers it to the next normal turn', async () => {
    const { session } = await startCall();
    await reply(session, 3 * HOUR + 60_000, true);
    expect(session.said).toEqual([]);
    await reply(session, 3 * HOUR + 2 * 60_000);
    expect(session.said).toEqual([REPEAT_NOTICE]);
  });

  it('a crisis read still pending defers it', async () => {
    const { session } = await startCall();
    noteCrisisVerdictPending(session, new Promise<void>(() => {}));
    await reply(session, 3 * HOUR + 60_000);
    expect(session.said).toEqual([]);
  });

  it('the caller already talking: not said over them', async () => {
    const { session } = await startCall();
    clock = 3 * HOUR;
    session.emit(EV.AgentStateChanged, { newState: 'speaking' });
    session.emit(EV.UserStateChanged, { newState: 'speaking' });
    session.emit(EV.AgentStateChanged, { newState: 'listening' });
    await flush();
    expect(session.said).toEqual([]);
  });

  it('talked over: not counted, said again at the next boundary', async () => {
    const { session } = await startCall();
    records = [];
    session.interruptNext = true;
    await reply(session, 3 * HOUR + 60_000);
    expect(session.said).toEqual([REPEAT_NOTICE]);
    expect(records).toHaveLength(0);
    await reply(session, 3 * HOUR + 2 * 60_000);
    expect(session.said).toEqual([REPEAT_NOTICE, REPEAT_NOTICE]);
    expect(records).toHaveLength(1);
  });

  it('a call whose opening did not run here (a call placed for someone else): never', async () => {
    const session = new FakeSession();
    const deps = { env: ON, store, now: () => clock, setTimer: (fn: () => void) => fn() };
    installAiNotice({ session, sessionId: 'session-onbehalf', cleanupFunctions: [] }, deps);
    await reply(session, 4 * HOUR);
    expect(session.said).toEqual([]);
  });
});

// Risk on the call, not just this turn: the due notice waits, at most 30 min past due, then needs
// 3 caller turns in a row with no crisis read. The 30 min is a placeholder for counsel.
describe('AI notice repeat with crisis risk on the call (AI_NOTICE_SPOKEN=on)', () => {
  const MIN = 60_000;

  it('risk noted, the gate passing every turn: not said, up to 30 min past due', async () => {
    const { session, sessionId } = await startCall();
    noteRisk(sessionId, 1 * HOUR);
    for (const m of [1, 10, 20, 29]) await reply(session, 3 * HOUR + m * MIN);
    expect(session.said).toEqual([]);
  });

  it('30 min past due, a calm boundary: said; logged only, as a call with risk keeps nothing', async () => {
    const { session, sessionId } = await startCall();
    records = [];
    noteRisk(sessionId, 1 * HOUR);
    for (const m of [1, 10, 20, 29]) await reply(session, 3 * HOUR + m * MIN);
    await reply(session, 3 * HOUR + 31 * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
    expect(records).toHaveLength(0); // crisis-memory-hold.ts holds the call's writes (writeHeld)
  });

  it('30 min past due on a crisis turn: not said, and then only after 3 calm turns', async () => {
    const { session, sessionId } = await startCall();
    noteRisk(sessionId, 1 * HOUR);
    await reply(session, 3 * HOUR + 31 * MIN, true);
    await reply(session, 3 * HOUR + 32 * MIN);
    await reply(session, 3 * HOUR + 33 * MIN);
    expect(session.said).toEqual([]);
    await reply(session, 3 * HOUR + 34 * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
  });

  it('a risk noted mid-turn past the cap (a classifier read, no gate decision) counts as a crisis read', async () => {
    const { session, sessionId } = await startCall();
    noteRisk(sessionId, 1 * HOUR);
    for (const m of [10, 20, 30]) await reply(session, 3 * HOUR + m * MIN);
    noteRisk(sessionId, 3 * HOUR + 30.5 * MIN);
    for (const m of [31, 32, 33]) await reply(session, 3 * HOUR + m * MIN);
    expect(session.said).toEqual([]);
    await reply(session, 3 * HOUR + 34 * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
  });

  it.each([
    { notedAt: 0.1 * HOUR, said: [REPEAT_NOTICE], why: 'expired (6 h): said at once' },
    { notedAt: 0.5 * HOUR, said: [], why: 'still on the call: waits for 3 calm turns' },
  ])('risk noted at $notedAt ms, first boundary at 6 h 15 min: $why', async ({ notedAt, said }) => {
    const { session, sessionId } = await startCall();
    noteRisk(sessionId, notedAt);
    await reply(session, 0.6 * HOUR);
    await reply(session, 6 * HOUR + 15 * MIN);
    expect(session.said).toEqual(said);
  });

  it('cleanup stops listening for risk on the call', async () => {
    const before = crisisRiskListenerCount();
    const { cleanupFunctions } = await startCall();
    expect(crisisRiskListenerCount()).toBe(before + 1);
    for (const stop of cleanupFunctions) stop();
    expect(crisisRiskListenerCount()).toBe(before);
  });

  it('flag off: risk on the call changes nothing, and nothing listens for it', async () => {
    const before = crisisRiskListenerCount();
    const { session, sessionId } = await startCall({});
    expect(crisisRiskListenerCount()).toBe(before);
    noteRisk(sessionId, 1 * HOUR);
    await reply(session, 3 * HOUR + 31 * MIN);
    await reply(session, 7 * HOUR);
    expect(session.said).toEqual([]);
  });
});

// #4673 follow-up: a crisis read while the notice plays stops it; a read in flight holds it past
// the cap too; risk on another call is not this call's; the cap is exact to the millisecond.
describe('AI notice repeat: a crisis read stops it, a read in flight holds it (AI_NOTICE_SPOKEN=on)', () => {
  const MIN = 60_000;

  it('risk noted while the notice plays: stopped mid-play, not counted, and it waits out the risk', async () => {
    const { session, sessionId } = await startCall();
    records = [];
    session.holdPlayout = true;
    await reply(session, 3 * HOUR + MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
    noteRisk(sessionId, 3 * HOUR + 1.5 * MIN);
    await flush();
    expect(session.stops).toBe(1);
    expect(records).toHaveLength(0);
    await reply(session, 3 * HOUR + 2 * MIN); // risk on the call, under the cap: still held
    expect(session.said).toEqual([REPEAT_NOTICE]);
  });

  it('a notice cut mid-play is said again from the start once the call is calm, exactly once', async () => {
    const { session, sessionId } = await startCall();
    session.holdPlayout = true;
    await reply(session, 3 * HOUR + MIN);
    noteRisk(sessionId, 3 * HOUR + 1.5 * MIN); // cut: due since 3 h, so the cap ends at 3 h 30
    await flush();
    for (const m of [2, 10, 20]) await reply(session, 3 * HOUR + m * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
    await reply(session, 3 * HOUR + 31 * MIN); // past the cap, 3 calm turns since the cut
    expect(session.said).toEqual([REPEAT_NOTICE, REPEAT_NOTICE]);
    session.playOut();
    await flush();
    expect(session.stops).toBe(1);
    for (const m of [40, 50, 60]) await reply(session, 3 * HOUR + m * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE, REPEAT_NOTICE]); // played in full: the 3 h clock restarted
  });

  it('a crisis decision by the gate while the notice plays stops it too', async () => {
    const { session } = await startCall();
    records = [];
    session.holdPlayout = true;
    await reply(session, 3 * HOUR + MIN);
    session.emit(CRISIS_GATE_SIGNAL, { action: 'replace' });
    await flush();
    expect(session.stops).toBe(1);
    expect(records).toHaveLength(0);
  });

  it('control: no crisis read while it plays: it plays out and is recorded, and later risk stops nothing', async () => {
    const { session, sessionId } = await startCall();
    records = [];
    session.holdPlayout = true;
    await reply(session, 3 * HOUR + MIN);
    session.playOut();
    await flush();
    expect(records).toHaveLength(1);
    noteRisk(sessionId, 3 * HOUR + 2 * MIN);
    expect(session.stops).toBe(0);
  });

  it('past the cap, a classifier read still in flight holds it until the read settles', async () => {
    const { session, sessionId } = await startCall();
    await reply(session, 1 * HOUR);
    await reply(session, 2 * HOUR);
    let settle = (_read: { risk: string }): void => {};
    void trackCrisisRead(
      sessionId,
      'the caller line being read',
      new Promise<{ risk: string }>((resolve) => {
        settle = resolve;
      })
    );
    await reply(session, 3 * HOUR + 31 * MIN);
    expect(session.said).toEqual([]);
    settle({ risk: 'none' });
    await flush();
    await reply(session, 3 * HOUR + 32 * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
  });

  it('risk noted on another call: this call says its due notice, and keeps playing it', async () => {
    const { session } = await startCall();
    noteRisk('session-another-call', 1 * HOUR);
    session.holdPlayout = true;
    await reply(session, 3 * HOUR + MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
    noteRisk('session-another-call', 3 * HOUR + 1.5 * MIN);
    expect(session.stops).toBe(0);
  });

  it("risk noted on another call past the cap does not count against this call's calm turns", async () => {
    const { session, sessionId } = await startCall();
    noteRisk(sessionId, 1 * HOUR);
    for (const m of [10, 20, 30]) await reply(session, 3 * HOUR + m * MIN);
    noteRisk('session-another-call', 3 * HOUR + 30.5 * MIN);
    await reply(session, 3 * HOUR + 31 * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
  });

  it('the cap to the millisecond: held at 29:59.999 past due, said at 30:00.000', async () => {
    const { session, sessionId } = await startCall();
    noteRisk(sessionId, 1 * HOUR);
    for (const at of [2 * HOUR, 2 * HOUR + 10 * MIN, 2 * HOUR + 20 * MIN]) await reply(session, at);
    await reply(session, 3 * HOUR + 30 * MIN - 1);
    expect(session.said).toEqual([]);
    await reply(session, 3 * HOUR + 30 * MIN);
    expect(session.said).toEqual([REPEAT_NOTICE]);
  });
});

describe('AI notice failures are logged by class, never by message (AI_NOTICE_SPOKEN=on)', () => {
  // An error message can quote what the caller said; the crisis path logs only its class.
  const CALLER_WORDS = 'my brother says he cannot see a way through tonight';
  const warned = (): unknown[][] => noticeLog.warn.mock.calls;

  it.each([
    ['say', 'AI notice not spoken'],
    ['playout', 'AI notice playout failed'],
    ['stop', 'AI notice not stopped'],
  ] as const)('a failed %s logs "%s" with the error class only', async (how, line) => {
    const before = warned().length;
    const { session, sessionId } = await startCall();
    session.fail[how] = new TypeError(CALLER_WORDS);
    session.holdPlayout = how === 'stop';
    await reply(session, 3 * HOUR + 60_000);
    if (how === 'stop') noteRisk(sessionId, 3 * HOUR + 90_000);
    await flush();
    const logged = warned().slice(before);
    expect(logged).toEqual([[{ sessionId, error: 'TypeError', status: undefined }, line]]);
    expect(JSON.stringify(logged)).not.toContain('cannot see');
  });
});

describe('AI notice repeat off (default)', () => {
  it('says nothing however long the call runs', async () => {
    const { session } = await startCall({});
    await reply(session, 3 * HOUR + 60_000);
    await reply(session, 7 * HOUR);
    expect(session.said).toEqual([]);
    expect(session.listenerCount(EV.AgentStateChanged)).toBe(0);
  });
});
