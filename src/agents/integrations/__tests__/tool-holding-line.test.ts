/**
 * TOOL_HOLDING_LINE: an asked-for tool that TOOL_ACK_CLIP's lists leave silent
 * gets a holding line as it starts, only once this worker has timed it running slow.
 */
import { EventEmitter } from 'node:events';
import { voice } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachToolAckClip, type ToolAckDeps } from '../tool-ack-clip.js';
import { attachToolAckClipToCall } from '../tool-ack-clip-wiring.js';
import {
  HOLDING,
  createToolRunLedger,
  holdingLineFor,
  watchToolRunTimes,
} from '../tool-holding-line.js';
import {
  ACK_CLIP_LINES,
  askedForTool,
  mayHold,
  toolAckClipTexts,
} from '../../personas/tool-ack-clip-lines.js';
import { SAFETY_TOOLS } from '../../personas/unverified-turn-tools.js';

// Every line is cached in the persona's voice, 100 ms of audio.
vi.mock('../../shared/conversational-audio-cache.js', () => ({
  getCachedAudioForPersona: () => new ArrayBuffer(4800),
}));

const ON = { TOOL_HOLDING_LINE: 'on' };
const ASKED = 'can you check my loyalty points balance';

/** A ledger that has timed `tool` at `ms` on each of `n` runs. */
function timed(tool: string, ms: number, n: number = HOLDING.minRuns) {
  const ledger = createToolRunLedger();
  for (let i = 0; i < n; i++) ledger.noteRun(tool, ms);
  return ledger;
}

function callerSays(session: EventEmitter, words: string): void {
  session.emit('user_state_changed', { newState: 'speaking' });
  session.emit('user_state_changed', { newState: 'listening' });
  session.emit('conversation_item_added', { item: { role: 'user', textContent: words } });
}

function clipDeps(holds?: ToolAckDeps['holds']) {
  let start: (name: string) => void = () => {};
  const played: string[] = [];
  const d: ToolAckDeps = {
    onToolStarted: (l) => ((start = l), () => {}),
    asked: (w) => askedForTool(w, {}),
    clipReady: () => true,
    playClip: (t) => (played.push(t), true),
    holdReply: () => {},
    replyStartedSince: () => false,
    silencedBy: () => null,
    crisisPending: () => null,
    stayQuiet: () => false,
    soundThisTurn: () => false,
    noteOpened: () => {},
    holds,
  };
  return { d, played, start: (name: string) => start(name) };
}

describe('tool run ledger', () => {
  it('a tool is slow only once its median over its last runs is at or over the bar', () => {
    expect(timed('loyaltyPoints', 900, HOLDING.minRuns - 1).runsSlow('loyaltyPoints')).toBe(false);
    expect(timed('loyaltyPoints', 900).runsSlow('loyaltyPoints')).toBe(true);
    expect(timed('loyaltyPoints', HOLDING.slowMs).runsSlow('loyaltyPoints')).toBe(true);
    expect(timed('loyaltyPoints', HOLDING.slowMs - 1).runsSlow('loyaltyPoints')).toBe(false);
    expect(timed('loyaltyPoints', 900).runsSlow('neverTimed')).toBe(false);
  });

  it('keeps only the last runs, so a tool that got fast stops being held', () => {
    const ledger = timed('loyaltyPoints', 1500, HOLDING.keepRuns);
    for (let i = 0; i < Math.ceil(HOLDING.keepRuns / 2); i++) ledger.noteRun('loyaltyPoints', 80);
    expect(ledger.runsSlow('loyaltyPoints')).toBe(false);
  });

  it('forgets the oldest tool past its cap instead of growing', () => {
    const ledger = timed('first', 900);
    for (let i = 0; i < HOLDING.maxTools; i++) ledger.noteRun(`tool${i}`, 900);
    expect(ledger.runsSlow('first')).toBe(false);
    expect(ledger.runsSlow(`tool${HOLDING.maxTools - 1}`)).toBe(false); // one run so far
  });
});

describe('holdingLineFor', () => {
  it('flag off: never, however slow the tool', () => {
    expect(holdingLineFor('loyaltyPoints', ASKED, timed('loyaltyPoints', 3000), {})).toBe(false);
  });

  it('flag on: a slow tool the caller asked for, and not a fast one or one they did not ask for', () => {
    expect(holdingLineFor('loyaltyPoints', ASKED, timed('loyaltyPoints', 1200), ON)).toBe(true);
    expect(holdingLineFor('loyaltyPoints', ASKED, timed('loyaltyPoints', 150), ON)).toBe(false);
    const slow = timed('loyaltyPoints', 1200);
    expect(holdingLineFor('loyaltyPoints', 'my day was long', slow, ON)).toBe(false);
    expect(holdingLineFor('loyaltyPoints', ASKED, slow, { ...ON, TOOL_ACK: 'off' })).toBe(false);
  });

  it('never on a handoff, hang-up, crisis, game or unasked memory tool', () => {
    for (const tool of [
      'handoffToMaya',
      'endCall',
      'provideCrisisResources',
      'connectToHumanExpert',
      'trackSobrietyMilestone',
      'gameState',
    ]) {
      expect(mayHold(tool), tool).toBe(false);
      expect(holdingLineFor(tool, ASKED, timed(tool, 2000), ON), tool).toBe(false);
    }
    expect(mayHold('rememberAboutUser')).toBe(false);
    expect(mayHold('loyaltyPoints')).toBe(true);
  });

  it('never on any crisis or human-transfer tool (the SAFETY_TOOLS owner list)', () => {
    expect(SAFETY_TOOLS.size).toBeGreaterThan(5);
    for (const tool of SAFETY_TOOLS) expect(mayHold(tool), tool).toBe(false);
  });
});

describe('holding lines', () => {
  it('speak by the voice text rules and never sound finished', () => {
    const lines = ACK_CLIP_LINES.hold;
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(line, line).not.toMatch(/[\u2014\u2013]|\.\.\.|\u2026|[*[\]()]/);
      expect(line, line).not.toMatch(/\b(done|got it|okay|ok|yep|all set|here you go)\b/i);
    }
  });

  it('are rendered only with both flags on', () => {
    const hold = ACK_CLIP_LINES.hold.filter((l) => !ACK_CLIP_LINES.outreach.includes(l));
    expect(toolAckClipTexts({ TOOL_ACK_CLIP: 'on' })).not.toEqual(expect.arrayContaining(hold));
    expect(toolAckClipTexts(ON)).toEqual([]);
    expect(toolAckClipTexts({ ...ON, TOOL_ACK_CLIP: 'on' })).toEqual(expect.arrayContaining(hold));
  });
});

describe('TOOL_ACK_CLIP with a holding line', () => {
  it('an uncovered tool gets nothing without one (flag off)', () => {
    const session = new EventEmitter();
    const f = clipDeps();
    attachToolAckClip(session, f.d);
    callerSays(session, ASKED);
    f.start('loyaltyPoints');
    expect(f.played).toEqual([]);
  });

  it('an uncovered slow tool gets a holding line, a different one next turn', () => {
    const session = new EventEmitter();
    const f = clipDeps((tool) => tool === 'loyaltyPoints');
    attachToolAckClip(session, f.d);
    callerSays(session, ASKED);
    f.start('loyaltyPoints');
    callerSays(session, 'and check the points on my other card too');
    f.start('loyaltyPoints');
    expect(f.played).toHaveLength(2);
    for (const line of f.played) expect(ACK_CLIP_LINES.hold).toContain(line);
    expect(f.played[0]).not.toBe(f.played[1]);
  });

  it('a covered tool keeps its own line, never the holding one', () => {
    const session = new EventEmitter();
    const f = clipDeps(() => true);
    attachToolAckClip(session, f.d);
    callerSays(session, 'what is the weather like tomorrow');
    f.start('getWeather');
    expect(ACK_CLIP_LINES.lookup).toContain(f.played[0]);
  });
});

describe('watchToolRunTimes', () => {
  afterEach(() => vi.useRealTimers());

  /** A speech handle the way the SDK reports a tool starting and returning. */
  function speech() {
    let onItem: (item: object) => void = () => {};
    return {
      handle: {
        _addItemAddedCallback: (cb: (item: object) => void) => (onItem = cb),
        _removeItemAddedCallback: () => {},
        addDoneCallback: () => {},
      },
      item: (item: object) => onItem(item),
    };
  }

  it('times each run from start to result into the ledger, and stops when detached', () => {
    vi.useFakeTimers();
    const session = new EventEmitter();
    const ledger = createToolRunLedger();
    const stop = watchToolRunTimes(session, ledger);
    for (let i = 0; i < HOLDING.minRuns; i++) {
      const s = speech();
      session.emit(voice.AgentSessionEventTypes.SpeechCreated, { speechHandle: s.handle });
      s.item({ type: 'function_call', callId: `c${i}`, name: 'loyaltyPoints' });
      vi.advanceTimersByTime(1100);
      s.item({ type: 'function_call_output', callId: `c${i}` });
    }
    expect(ledger.runsSlow('loyaltyPoints')).toBe(true);
    stop();
    expect(session.listenerCount(voice.AgentSessionEventTypes.SpeechCreated)).toBe(0);
  });
});

describe('TOOL_HOLDING_LINE on a live call (wiring)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  /** A call whose `runTool` is the SDK running a tool for `ms` on a new reply. */
  function call(id: string) {
    const session = Object.assign(new EventEmitter(), {
      userData: { services: { sessionId: id } },
      history: { items: [] as object[] },
    });
    const played: string[] = [];
    const detach = attachToolAckClipToCall(
      session as never,
      id,
      { playClip: (t) => (played.push(t), true) },
      () => 'ferni'
    );
    let calls = 0;
    const runTool = (name: string, ms: number) => {
      const callbacks: Array<(item: object) => void> = [];
      session.emit(voice.AgentSessionEventTypes.SpeechCreated, {
        speechHandle: {
          _addItemAddedCallback: (cb: (item: object) => void) => callbacks.push(cb),
          _removeItemAddedCallback: () => {},
          addDoneCallback: () => {},
        },
      });
      const callId = `${id}-${++calls}`;
      for (const cb of callbacks) cb({ type: 'function_call', name, callId });
      vi.advanceTimersByTime(ms);
      for (const cb of callbacks) cb({ type: 'function_call_output', callId });
    };
    return { session, played, runTool, detach };
  }

  /** Four asked-for turns of one uncovered tool, each run 1.4 s; what was played. */
  function fourSlowTurns(id: string, tool: string): string[] {
    vi.useFakeTimers();
    const c = call(id);
    for (let i = 0; i < 4; i++) {
      callerSays(c.session, `${ASKED} number ${i}`);
      c.runTool(tool, 1400);
    }
    c.detach();
    return c.played;
  }

  it('flag off: an uncovered tool stays silent however slow it runs', () => {
    vi.stubEnv('TOOL_ACK_CLIP', 'on');
    expect(fourSlowTurns('hold-off', 'pointsBalanceOff')).toEqual([]);
  });

  it('flag on: silent until the tool is timed slow, then a holding line', () => {
    vi.stubEnv('TOOL_ACK_CLIP', 'on');
    vi.stubEnv('TOOL_HOLDING_LINE', 'on');
    const played = fourSlowTurns('hold-on', 'pointsBalanceOn');
    expect(played).toHaveLength(4 - HOLDING.minRuns);
    expect(ACK_CLIP_LINES.hold).toContain(played[0]);
  });
});
