/**
 * QUIRK_AWARENESS: a snore, whistle or laugh that plays on the clip track
 * reaches the next reply request as one line, through the real paths: the
 * presence watcher in clip-player.ts plays it, withTurnReminder carries it.
 * A quirk that landed becomes one ledger line after the call.
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mixer = vi.hoisted(() => ({ plays: 0 }));
const loggedCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (...args: unknown[]) => {
      loggedCalls.push({ level, args });
    };
  const make = () => ({
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    trace: record('trace'),
    fatal: record('fatal'),
    child: () => make(),
  });
  return {
    ...actual,
    createLogger: () => make(),
    getLogger: () => make(),
    safeLog: () => make(),
  };
});
vi.mock('@livekit/agents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@livekit/agents')>();
  class FakeBackgroundAudioPlayer {
    async start(): Promise<void> {}
    play() {
      mixer.plays++;
      return { done: () => true, stop: () => {} };
    }
    async close(): Promise<void> {}
  }
  return {
    ...actual,
    voice: { ...actual.voice, BackgroundAudioPlayer: FakeBackgroundAudioPlayer },
  };
});

const { startBackchannelClips } = await import('../../integrations/clip-player.js');
const { withTurnReminder } = await import('../turn-request.js');
const { quirkEvents, recordQuirk, takeQuirks } =
  await import('../../../services/session/quirk-log.js');
const { ASK_WINDOW_MS, quirkTurnNote } = await import('../quirk-note.js');
const { InsideJokeLedger } = await import('../../../intelligence/quirks/index.js');
const { rememberQuirks } = await import('../../integrations/quirk-memory-register.js');
const { drainAfterCallTasks, runAfterCallTasks } =
  await import('../../../services/session/after-call-tasks.js');
const { getEnvironmentTracker, resetEnvironmentTracker } =
  await import('../../../speech/ambient-reactivity/index.js');
const { DoorbellHoldController } = await import('../../shared/turn-patience.js');

const pcm = () => new Int16Array(2400).fill(8000).buffer;
let sid = 0;

/** A call: clip player started on a fake session, three exchanges done. */
async function call(lastCallerLine = 'Okay, give me a second.') {
  const sessionId = `quirk-${++sid}`;
  const handlers = new Map<string, (ev: { newState?: string }) => void>();
  const history = llm.ChatContext.empty();
  history.addMessage({ role: 'user', content: lastCallerLine });
  const session = {
    on: (e: string, fn: (ev: { newState?: string }) => void) => handlers.set(e, fn),
    off: () => {},
    userData: { services: { sessionId } },
    history,
  };
  const clips = await startBackchannelClips({} as never, session as never, () => 'ferni', pcm);
  const agent = (s: string) => handlers.get('agent_state_changed')?.({ newState: s });
  for (let i = 0; i < 3; i++) {
    agent('speaking');
    agent('listening');
  }
  return { session, sessionId, clips: clips! };
}

/** What the next reply request carries after the caller's words, his last reply at `replyAt`. */
function nextRequest(session: object, words: string, replyAt: number): string {
  const chat = llm.ChatContext.empty();
  chat.addMessage({
    role: 'user',
    content: 'Ha, burned the toast again.',
    createdAt: replyAt - 5000,
  });
  chat.addMessage({ role: 'assistant', content: 'Classic you.', createdAt: replyAt });
  chat.addMessage({ role: 'user', content: words, createdAt: Date.now() });
  return (withTurnReminder(chat, session).items.at(-1) as llm.ChatMessage).textContent ?? '';
}

const QUIRK_NOTE = /\[You [^\]]*\]/g;

beforeEach(() => {
  mixer.plays = 0;
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0); // every roll passes: a hum (under 0.5), then snore
  vi.stubEnv('PRESENCE_SOUNDS', 'on');
  vi.stubEnv('PRESENCE_SNORE', 'on');
  vi.stubEnv('QUIRK_AWARENESS', 'on');
  vi.stubEnv('TURN_STYLE_REMINDER', 'off'); // only the note, so the assertions read it plainly
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('quirk awareness on the next reply', () => {
  it('a snore the presence watcher played reaches the next request, with its reason', async () => {
    const { session, sessionId } = await call();
    const replyAt = Date.now();
    expect(nextRequest(session, 'Okay, I am back.', replyAt)).not.toMatch(QUIRK_NOTE); // nothing yet
    vi.advanceTimersByTime(30_000); // a long quiet: hum (~4.5 s), then snore (~18 s)
    expect(quirkEvents(sessionId).map((e) => e.kind)).toEqual(['hum', 'snore']);
    const sent = nextRequest(session, 'Okay, I am back.', replyAt);
    expect(sent).toContain('mock snore');
    expect(sent).toContain('the line went quiet for about 18 seconds');
    expect(sent).toContain("don't announce it yourself");
    expect(sent.match(QUIRK_NOTE)).toHaveLength(1); // the cap: one line, the most notable
  });

  it('a caller asking "did you just snore?" gets the note that he owns it', async () => {
    const { session, sessionId } = await call();
    const replyAt = Date.now();
    vi.advanceTimersByTime(30_000);
    const sent = nextRequest(session, 'Wait, did you just snore?', replyAt);
    expect(sent).toContain('mock snore');
    expect(sent).toContain(
      "They seem to be asking about it: own it playfully, say why if they want to know, and don't deny it"
    );
    expect(quirkEvents(sessionId).find((e) => e.kind === 'snore')?.landed).toBe('mentioned');
  });

  it('after his next reply, only the caller bringing it up brings it back, and only for a few minutes', async () => {
    const { session } = await call();
    vi.advanceTimersByTime(30_000);
    const repliedSince = Date.now() + 1;
    vi.advanceTimersByTime(10);
    expect(nextRequest(session, 'So anyway, the toast.', repliedSince)).not.toMatch(QUIRK_NOTE);
    expect(nextRequest(session, 'Were you snoring earlier?', repliedSince)).toContain('mock snore');
    vi.advanceTimersByTime(ASK_WINDOW_MS);
    expect(nextRequest(session, 'Were you snoring earlier?', repliedSince)).not.toMatch(QUIRK_NOTE);
  });

  it('no note when nothing played, and none with QUIRK_AWARENESS off', async () => {
    vi.stubEnv('PRESENCE_SNORE', 'off');
    vi.stubEnv('PRESENCE_SOUNDS', 'off');
    const quiet = await call();
    const at = Date.now();
    vi.advanceTimersByTime(30_000);
    expect(nextRequest(quiet.session, 'Did you just snore?', at)).not.toMatch(QUIRK_NOTE);

    vi.stubEnv('PRESENCE_SOUNDS', 'on');
    vi.stubEnv('PRESENCE_SNORE', 'on');
    vi.stubEnv('QUIRK_AWARENESS', 'off');
    const off = await call();
    const at2 = Date.now();
    vi.advanceTimersByTime(30_000);
    expect(mixer.plays).toBeGreaterThan(2); // the snore did play
    expect(nextRequest(off.session, 'Did you just snore?', at2)).not.toMatch(QUIRK_NOTE);
  });

  it('a laugh-along clip is a laugh he knows about; an "mm-hm" never makes a note', async () => {
    vi.stubEnv('PRESENCE_SOUNDS', 'off');
    const { session, sessionId, clips } = await call();
    const at = Date.now();
    vi.advanceTimersByTime(10);
    expect(clips.playClip('Mm-hmm')).toBe(true);
    expect(nextRequest(session, 'and then the toaster caught fire', at)).not.toMatch(QUIRK_NOTE);
    expect(clips.playClip('[laughter]')).toBe(true);
    expect(nextRequest(session, 'haha it was a mess', at)).toContain('You laughed along with them');
    expect(quirkEvents(sessionId).map((e) => e.kind)).toEqual(['backchannel', 'laugh']);
  });
});

describe('motivation: no playful sound into a serious silence', () => {
  it('with QUIRK_AWARENESS on, venting words keep him quiet even if their voice read neutral', async () => {
    const { sessionId } = await call("I'm so stressed, I got fired today.");
    vi.advanceTimersByTime(30_000);
    expect(mixer.plays).toBe(1); // only the keep-alive silence
    expect(quirkEvents(sessionId)).toEqual([]);
  });

  it('off, the words are still read: a safety gate, not a quirk (presence-heavy.ts)', async () => {
    vi.stubEnv('QUIRK_AWARENESS', 'off');
    await call("I'm so stressed, I got fired today.");
    vi.advanceTimersByTime(30_000);
    expect(mixer.plays).toBe(1); // only the keep-alive silence
  });

  it('off, a light turn still gets its whistle and snore', async () => {
    vi.stubEnv('QUIRK_AWARENESS', 'off');
    await call('and then the toaster caught fire');
    vi.advanceTimersByTime(30_000);
    expect(mixer.plays).toBe(3); // silence, whistle, snore
  });
});

describe('a quirk that landed is remembered after the call', () => {
  const store = () => {
    const saved: Array<{ userId: string; facts: Array<{ fact: string; personaId: string }> }> = [];
    return {
      saved,
      save: async (
        userId: string,
        facts: Array<{ fact: string; personaId: string; saidAt: string }>
      ) => {
        saved.push({ userId, facts });
      },
      recent: async () => [],
    };
  };
  const ctx = (sessionId: string) => ({
    userId: 'u1',
    sessionId,
    turns: [],
    startedAt: new Date(),
  });

  it('the caller laughing right after the snore makes one ledger line', async () => {
    const { session, sessionId } = await call();
    const replyAt = Date.now();
    vi.advanceTimersByTime(30_000);
    nextRequest(session, 'hahaha', replyAt);
    const s = store();
    await rememberQuirks(ctx(sessionId), s);
    expect(s.saved).toEqual([
      {
        userId: 'u1',
        facts: [
          expect.objectContaining({
            personaId: 'ferni',
            fact: 'Ferni let out a playful mock snore during a long quiet on a call with them, and they laughed',
          }),
        ],
      },
    ]);
    expect(quirkEvents(sessionId)).toEqual([]); // the call's log is taken
  });

  it('nothing is remembered when it did not land, or for a laugh, or with the flag off', async () => {
    const s = store();
    recordQuirk('s-unlanded', { kind: 'snore', source: 'clip' });
    await rememberQuirks(ctx('s-unlanded'), s);
    recordQuirk('s-laugh', { kind: 'laugh', source: 'director', where: 'before' });
    quirkEvents('s-laugh')[0].landed = 'laughed';
    await rememberQuirks(ctx('s-laugh'), s);
    recordQuirk('s-off', { kind: 'snore', source: 'clip' });
    quirkEvents('s-off')[0].landed = 'mentioned';
    await rememberQuirks(ctx('s-off'), s, { QUIRK_AWARENESS: 'off' });
    expect(s.saved).toEqual([]);
    expect(takeQuirks('s-off')).toEqual([]); // taken even with the flag off: no leak
  });

  it('is registered by after-call-register.ts and runs from the registry endSession starts', async () => {
    vi.useRealTimers();
    // A fresh module graph, so only after-call-register.ts can have registered it.
    vi.resetModules();
    const fresh = await import('../../../services/session/after-call-tasks.js');
    expect(fresh.registeredAfterCallTasks()).not.toContain('quirk-memory');
    await import('../../after-call-register.js');
    expect(fresh.registeredAfterCallTasks()).toContain('quirk-memory');
    vi.resetModules();
    // Not landed, so the real task takes the log and writes nothing (no Firestore here).
    recordQuirk('s-registry', { kind: 'whistle', source: 'clip', personaId: 'ferni' });
    runAfterCallTasks(ctx('s-registry'));
    expect(await drainAfterCallTasks(1000)).toBe(0);
    expect(quirkEvents('s-registry')).toEqual([]);
  });
});

describe('ambient room winks in quirkTurnNote (PR Q2.4)', () => {
  const BASELINE_GATE = {
    state: 'none' as const,
    suppressPlayfulSounds: false,
    suppressCelebrations: false,
    heavyCallSticky: false,
    sessionPlayfulness: 'subtle' as const,
  };

  afterEach(() => {
    resetEnvironmentTracker('room-note-sess');
  });

  it('produces identical output when AMBIENT_ROOM_WINKS is off (flag-off parity)', () => {
    const tracker = getEnvironmentTracker('room-note-sess');
    const now = Date.now();
    tracker.recordRoomCue(
      { kind: 'dog_bark', petName: 'Mochi' },
      {
        gate: { ...BASELINE_GATE, audienceScope: 'solo_verified_owner' },
        env: { AMBIENT_ROOM_WINKS: 'on' },
        turn: 1,
        now,
      }
    );
    const note = quirkTurnNote(
      'room-note-sess',
      llm.ChatContext.empty(),
      'Anyway, back to the budget.',
      { now, turnIndex: 1, gate: BASELINE_GATE },
      { QUIRK_AWARENESS: 'on', AMBIENT_ROOM_WINKS: 'off' }
    );
    expect(note).toBe('');
  });

  it('injects dog bark + pet name once and expires cleanly on the next turn', () => {
    loggedCalls.length = 0;
    const tracker = getEnvironmentTracker('room-note-sess');
    const now = Date.now();
    const envOn = { QUIRK_AWARENESS: 'on', AMBIENT_ROOM_WINKS: 'on' };

    const soloGate = { ...BASELINE_GATE, audienceScope: 'solo_verified_owner' };
    tracker.recordRoomCue(
      { kind: 'dog_bark', petName: 'MochiSecretPet' },
      { gate: soloGate, env: envOn, turn: 2, now }
    );

    const first = quirkTurnNote(
      'room-note-sess',
      llm.ChatContext.empty(),
      'Oh sorry, hang on.',
      { now: now + 500, turnIndex: 2, gate: soloGate },
      envOn
    );
    expect(first).toContain('[Ambient room cue (this turn only):');
    expect(first).toContain('MochiSecretPet');

    // Scope downgrade on consume turn drops pet name to generic dog-bark line
    tracker.recordRoomCue(
      { kind: 'dog_bark', petName: 'MochiSecretPet' },
      { gate: soloGate, env: envOn, turn: 3, now: now + 1000 }
    );
    const downgraded = quirkTurnNote(
      'room-note-sess',
      llm.ChatContext.empty(),
      'Someone walked in.',
      {
        now: now + 1200,
        turnIndex: 3,
        gate: { ...BASELINE_GATE, audienceScope: 'multi_speaker' },
      },
      envOn
    );
    expect(downgraded).toContain('[Ambient room cue (this turn only):');
    expect(downgraded).not.toContain('MochiSecretPet');
    expect(downgraded).toContain('furry friend');

    // Next turn gets nothing (single-turn expiry)
    const second = quirkTurnNote(
      'room-note-sess',
      llm.ChatContext.empty(),
      'Okay, where were we?',
      { now: now + 1500, turnIndex: 4, gate: soloGate },
      envOn
    );
    expect(second).toBe('');

    // Zero PII / pet name / caller text logged across every logger instance
    const logged = loggedCalls.map((c) => JSON.stringify(c.args)).join(' ');
    expect(logged).toContain('AMBIENT_ROOM_WINK_CONSUMED');
    expect(logged).not.toContain('MochiSecretPet');
    expect(logged).not.toContain('Oh sorry, hang on.');
  });

  it('arms DoorbellHoldController on doorbell cue and fails closed on crisis/quiet override', () => {
    const tracker = getEnvironmentTracker('room-note-sess');
    const hold = new DoorbellHoldController();
    const now = Date.now();
    const envOn = { QUIRK_AWARENESS: 'on', AMBIENT_ROOM_WINKS: 'on' };

    tracker.recordRoomCue({ kind: 'doorbell' }, { gate: BASELINE_GATE, env: envOn, turn: 1, now });
    const doorbellNote = quirkTurnNote(
      'room-note-sess',
      llm.ChatContext.empty(),
      'One sec, someone is at the door.',
      { now: now + 200, turnIndex: 1, gate: BASELINE_GATE, doorbellHold: hold },
      envOn
    );
    expect(doorbellNote).toContain('doorbell');
    expect(hold.getStatus(now + 1000, BASELINE_GATE, envOn).active).toBe(true);

    // Spoken quiet override ("be serious right now") suppresses & cancels doorbell hold
    tracker.recordRoomCue(
      { kind: 'espresso_kettle' },
      { gate: BASELINE_GATE, env: envOn, turn: 2, now: now + 2000 }
    );
    const blockedByOverride = quirkTurnNote(
      'room-note-sess',
      llm.ChatContext.empty(),
      'Please be serious right now.',
      { now: now + 2100, turnIndex: 2, gate: BASELINE_GATE, doorbellHold: hold },
      envOn
    );
    expect(blockedByOverride).toBe('');
    expect(hold.getStatus(now + 2200, BASELINE_GATE, envOn).active).toBe(false);

    // Watch/crisis gate fails closed too
    tracker.recordRoomCue(
      { kind: 'steady_rain' },
      { gate: BASELINE_GATE, env: envOn, turn: 3, now: now + 3000 }
    );
    expect(
      quirkTurnNote(
        'room-note-sess',
        llm.ChatContext.empty(),
        'It is pouring.',
        { now: now + 3100, turnIndex: 3, gate: { ...BASELINE_GATE, state: 'watch' } },
        envOn
      )
    ).toBe('');
  });

  it('suppresses ambient room cues and clears pending hints when caller is upset despite baseline gate', () => {
    const tracker = getEnvironmentTracker('room-note-sess');
    const hold = new DoorbellHoldController();
    const now = Date.now();
    const envOn = { QUIRK_AWARENESS: 'on', AMBIENT_ROOM_WINKS: 'on' };
    const soloGate = { ...BASELINE_GATE, audienceScope: 'solo_verified_owner' };

    tracker.recordRoomCue({ kind: 'steady_rain' }, { gate: soloGate, env: envOn, turn: 10, now });
    const suppressedCareful = quirkTurnNote(
      'room-note-sess',
      llm.ChatContext.empty(),
      'I just need a minute.',
      { now: now + 200, turnIndex: 10, gate: soloGate, careful: true, doorbellHold: hold },
      envOn
    );
    expect(suppressedCareful).toBe('');
    // Pending hint was cleared, so a subsequent non-upset turn on the same index gets nothing
    expect(
      quirkTurnNote(
        'room-note-sess',
        llm.ChatContext.empty(),
        'Okay, better now.',
        { now: now + 400, turnIndex: 10, gate: soloGate },
        envOn
      )
    ).toBe('');

    // Heavy mood also suppresses even when effectiveGate is baseline
    tracker.recordRoomCue(
      { kind: 'espresso_kettle' },
      { gate: soloGate, env: envOn, turn: 11, now: now + 1000 }
    );
    expect(
      quirkTurnNote(
        'room-note-sess',
        llm.ChatContext.empty(),
        'Yeah, tough week.',
        { now: now + 1200, turnIndex: 11, gate: soloGate, mood: 'grief' },
        envOn
      )
    ).toBe('');
  });
});

describe('INSIDE_JOKE_CALLBACKS in quirk-note.ts', () => {
  const T0 = 1_770_000_000_000;
  const HOUR_MS = 60 * 60 * 1_000;
  const SOLO_GATE = {
    state: 'none',
    suppressPlayfulSounds: false,
    suppressCelebrations: false,
    heavyCallSticky: false,
    sessionPlayfulness: 'lively' as const,
    audienceScope: 'solo_verified_owner',
    minorHeld: false,
  };

  function makeChat(replyAt: number): llm.ChatContext {
    const chat = llm.ChatContext.empty();
    chat.addMessage({ role: 'assistant', content: 'Sounds good.', createdAt: replyAt });
    return chat;
  }

  function makeSeededLedger() {
    const ledger = new InsideJokeLedger();
    ledger.captureInsideJoke({
      id: 'joke-toast',
      cue: 'the legendary burnt-sourdough toaster incident',
      topicTags: ['breakfast'],
      originAtMs: T0,
      laughVerified: true,
      gate: SOLO_GATE,
    });
    ledger.capturePreferenceQuirk({
      id: 'wink-cilantro',
      cue: 'anti-cilantro on taco night',
      topicTags: ['cilantro'],
      originAtMs: T0,
      gate: SOLO_GATE,
    });
    return ledger;
  }

  it('produces byte-for-bit identical output when INSIDE_JOKE_CALLBACKS is off or unset', () => {
    const sessionId = 'ij-parity';
    const replyAt = T0 + 80 * HOUR_MS;
    recordQuirk(sessionId, { kind: 'snore', source: 'clip', reason: 'quiet line' });
    const chat = makeChat(replyAt - 10_000);
    const ledger = makeSeededLedger();

    const baseline = quirkTurnNote(
      sessionId,
      chat,
      'Making cilantro tacos today.',
      { now: replyAt },
      { QUIRK_AWARENESS: 'on' }
    );
    const withCallbackOff = quirkTurnNote(
      sessionId,
      chat,
      'Making cilantro tacos today.',
      { now: replyAt, callback: { gate: SOLO_GATE, callIndex: 10, ledger } },
      { QUIRK_AWARENESS: 'on', INSIDE_JOKE_CALLBACKS: 'off' }
    );
    const withCallbackUnset = quirkTurnNote(
      sessionId,
      chat,
      'Making cilantro tacos today.',
      { now: replyAt, callback: { gate: SOLO_GATE, callIndex: 10, ledger } },
      { QUIRK_AWARENESS: 'on' }
    );
    expect(withCallbackOff).toBe(baseline);
    expect(withCallbackUnset).toBe(baseline);

    const offEmpty = quirkTurnNote(
      'ij-empty',
      chat,
      'Making cilantro tacos today.',
      { now: replyAt, callback: { gate: SOLO_GATE, callIndex: 10, ledger } },
      { QUIRK_AWARENESS: 'off', INSIDE_JOKE_CALLBACKS: 'off' }
    );
    expect(offEmpty).toBe('');
  });

  it('appends at most 1 concise hint when INSIDE_JOKE_CALLBACKS=on and gate passes', () => {
    const now = T0 + 80 * HOUR_MS;
    const ledger = makeSeededLedger();
    const note = quirkTurnNote(
      'ij-on',
      makeChat(now - 5_000),
      'Making street tacos without cilantro tonight.',
      { now, callback: { gate: SOLO_GATE, callIndex: 10, ledger } },
      { QUIRK_AWARENESS: 'on', INSIDE_JOKE_CALLBACKS: 'on' }
    );
    expect(note).toContain('Optional petty-detail wink');
    expect(note).toContain('anti-cilantro on taco night');
    expect(note.split('\n')).toHaveLength(1);
  });

  it('blocks callbacks on non-solo audience, minorHeld, crisis/suppression states, or careful turn', () => {
    const now = T0 + 80 * HOUR_MS;
    const ledger = makeSeededLedger();
    const env = { QUIRK_AWARENESS: 'on', INSIDE_JOKE_CALLBACKS: 'on' };
    const chat = makeChat(now - 5_000);

    const blockedGates = [
      undefined,
      null,
      { ...SOLO_GATE, audienceScope: 'guest_present' },
      { ...SOLO_GATE, audienceScope: 'group' },
      { ...SOLO_GATE, audienceScope: 'unknown' },
      { ...SOLO_GATE, audienceScope: undefined },
      { ...SOLO_GATE, minorHeld: true },
      { ...SOLO_GATE, state: 'watch' },
      { ...SOLO_GATE, state: 'elevated' },
      { ...SOLO_GATE, state: 'acute' },
      { ...SOLO_GATE, state: 'post_crisis_deescalation' },
      { ...SOLO_GATE, suppressPlayfulSounds: true },
      { ...SOLO_GATE, suppressCelebrations: true },
      { ...SOLO_GATE, heavyCallSticky: true },
      { ...SOLO_GATE, sessionPlayfulness: 'quiet' as const },
    ];

    for (const gate of blockedGates) {
      expect(
        quirkTurnNote(
          'ij-blocked',
          chat,
          'cilantro breakfast',
          { now, callback: { gate, callIndex: 10, ledger } },
          env
        )
      ).toBe('');
    }

    expect(
      quirkTurnNote(
        'ij-careful',
        chat,
        'cilantro breakfast',
        { now, careful: true, callback: { gate: SOLO_GATE, callIndex: 10, ledger } },
        env
      )
    ).toBe('');

    expect(
      quirkTurnNote(
        'ij-serious',
        chat,
        'Serious mode today — also cilantro tacos.',
        { now, callback: { gate: SOLO_GATE, callIndex: 10, ledger } },
        env
      )
    ).toBe('');
  });

  it('not wired yet: through withTurnReminder, the request with the flag on equals the one with it off', async () => {
    // turn-request.ts passes no `callback`, so the flag must change nothing a call sends.
    const words = 'Making cilantro tacos tonight, ha.';
    const requestWith = async (flag: 'on' | 'off') => {
      vi.stubEnv('INSIDE_JOKE_CALLBACKS', flag);
      vi.setSystemTime(T0);
      const { session } = await call();
      const replyAt = Date.now();
      vi.advanceTimersByTime(30_000); // a long quiet: the snore plays, so the quirk note is real
      return nextRequest(session, words, replyAt);
    };
    const off = await requestWith('off');
    const on = await requestWith('on');
    expect(off).toContain('mock snore');
    expect(on).toBe(off);
  });
});
