/**
 * CALL_VOICEMAIL_V2: a voicemail greeting that starts late is still treated as
 * a voicemail. Prod 2026-10-24: the greeting began ~4.5 s after pickup, the
 * detector's no-speech window was 2.5 s, so the pickup counted as silent and
 * the opener played over the greeting.
 *
 * The fake detector follows the real one's rule (no speech inside
 * idleTimeout settles "uncertain") on one clock that runs from pickup,
 * so each test only says when the greeting starts.
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stubs = vi.hoisted(() => ({
  room: undefined as unknown,
  /** When the voicemail greeting starts, in ms after pickup. */
  greetingAtMs: Infinity,
  /** What the detector makes of the words that start then. */
  greeting: { category: 'machine-vm', transcript: 'Leave a message after the tone' },
  /** The voicemail message was cut off before it finished. */
  messageCutOff: false,
  /** Ms after pickup that the current detector run starts listening. */
  clockMs: 0,
  amdOptions: [] as Array<{ idleTimeout?: number; gateReplies?: boolean }>,
  hangUpCall: vi.fn(async (_sessionId: string, _disposition?: string) => true),
}));

vi.mock('@livekit/agents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@livekit/agents')>();
  class FakeAMD {
    private readonly windowMs: number;
    constructor(_session: unknown, options: { idleTimeout?: number }) {
      stubs.amdOptions.push(options);
      this.windowMs = options.idleTimeout ?? 0;
    }
    async start() {
      return this;
    }
    async execute() {
      const end = stubs.clockMs + this.windowMs;
      if (stubs.greetingAtMs <= end) {
        stubs.clockMs = stubs.greetingAtMs;
        const { category, transcript } = stubs.greeting;
        return { category, reason: 'finished', lastPrediction: { transcript, delay: 0 } };
      }
      stubs.clockMs = end;
      return { category: 'uncertain', reason: 'idle_timeout', lastPrediction: null };
    }
    async aclose() {}
  }
  return {
    ...actual,
    getJobContext: () => ({ room: stubs.room }),
    voice: { ...actual.voice, AMD: FakeAMD },
  };
});

vi.mock('../call-control.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../call-control.js')>();
  return { ...actual, hangUpCall: stubs.hangUpCall };
});

const { openIfOnBehalfCall, FIRST_SPEECH_TIMEOUT_MS, AFTER_OPENER_LISTEN_MS } =
  await import('../livekit-call-opening.js');
const { registerOnBehalfCallRoom, forgetOnBehalfCallRoom } = await import('../call-control.js');
const { takeVoicemailSpoken } = await import('../../../services/outreach/voicemail-outcome.js');
const { setOutboundCallContext, getOutboundCallContext } =
  await import('../../../intelligence/context-builders/external/outbound-call-context.js');
const { voicemailInstructions } = await import('../call-opening.js');
const { outboundPartiesFor } = await import('../../shared/outbound-opener.js');

const SESSION = 'ob-vm2';

/** A multi-agent persona: say() only queues, and the session reports when Ferni starts speaking. */
function callingAgent() {
  const playout = { waitForPlayout: vi.fn(async () => undefined) };
  const reply = () => ({
    waitForPlayout: vi.fn(async () => undefined),
    interrupted: stubs.messageCutOff,
    chatItems: [{ type: 'message', role: 'assistant' }],
  });
  const session = Object.assign(new EventEmitter(), {
    agentState: 'listening',
    interrupt: vi.fn(() => ({ await: Promise.resolve() })),
    say: vi.fn(() => playout),
    generateReply: vi.fn((_options?: { instructions: string }) => reply()),
  });
  const say = vi.fn(() => {
    // Detection must not start before this: it would hold the queued opener.
    expect(stubs.amdOptions).toHaveLength(1);
    setTimeout(() => {
      session.agentState = 'speaking';
      session.emit('agent_state_changed', { newState: 'speaking' });
    }, 5);
  });
  return { session, say, userData: {}, wireHandlers: vi.fn(async () => undefined) };
}

const saved = {
  amd: process.env.CALL_OPENING_AMD,
  v2: process.env.CALL_VOICEMAIL_V2,
  theirWords: process.env.CALL_VOICEMAIL_THEIR_WORDS,
};
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

beforeEach(() => {
  stubs.clockMs = 0;
  stubs.amdOptions = [];
  stubs.greeting = { category: 'machine-vm', transcript: 'Leave a message after the tone' };
  stubs.messageCutOff = false;
  stubs.hangUpCall.mockClear();
  stubs.room = Object.assign(new EventEmitter(), {
    remoteParticipants: new Map([
      ['phone_c1', { identity: 'phone_c1', attributes: { 'sip.callStatus': 'active' } }],
    ]),
  });
  process.env.CALL_OPENING_AMD = 'on';
  registerOnBehalfCallRoom(SESSION, 'c1', 'room-c1');
  setOutboundCallContext(SESSION, {
    callId: 'c1',
    recipientName: 'Doug',
    recipientPhone: '+15555550100',
    purpose: 'check in on Doug',
    callType: 'personal',
    objective: 'general',
    script: '',
    complianceScript: '',
    mustConfirm: [],
    mustNotDo: [],
    informationToGather: [],
    userName: 'Sam',
    originalSessionId: '',
  });
});

afterEach(() => {
  forgetOnBehalfCallRoom(SESSION);
  restore('CALL_OPENING_AMD', saved.amd);
  restore('CALL_VOICEMAIL_V2', saved.v2);
  restore('CALL_VOICEMAIL_THEIR_WORDS', saved.theirWords);
});

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 30);
  });

describe('a voicemail greeting that starts 4.5 s after pickup', () => {
  beforeEach(() => {
    stubs.greetingAtMs = 4_500;
  });

  it('with CALL_VOICEMAIL_V2 off (prod 10-24): counts as a silent pickup and gets the opener', async () => {
    delete process.env.CALL_VOICEMAIL_V2;
    const agent = callingAgent();
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(true);
    await vi.waitFor(() => expect(agent.wireHandlers).toHaveBeenCalled());
    expect(agent.say).toHaveBeenCalledTimes(1); // the opener, over the greeting
    expect(agent.session.generateReply).not.toHaveBeenCalled();
    expect(stubs.hangUpCall).not.toHaveBeenCalled();
  });

  it('with CALL_VOICEMAIL_V2 on: is a voicemail, waited out, one message, then a hang-up', async () => {
    process.env.CALL_VOICEMAIL_V2 = 'on';
    const agent = callingAgent();
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(true);
    await vi.waitFor(() =>
      expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'voicemail_left')
    );
    expect(stubs.amdOptions[0]).toMatchObject({ idleTimeout: FIRST_SPEECH_TIMEOUT_MS });
    expect(FIRST_SPEECH_TIMEOUT_MS).toBeGreaterThan(4_500);
    expect(agent.say).not.toHaveBeenCalled(); // no opener over the greeting
    expect(agent.session.generateReply).toHaveBeenCalledTimes(1);
    const [{ instructions }] = agent.session.generateReply.mock.calls[0] as unknown as [
      { instructions: string },
    ];
    expect(instructions).toContain(`"Hi Doug, it's Ferni, Sam's AI friend."`);
    expect(instructions).toContain('check in on Doug');
    expect(agent.wireHandlers).not.toHaveBeenCalled();
    expect(takeVoicemailSpoken(SESSION)).toBe(true); // the report's only evidence of a message
  });
});

it('a voicemail message that is cut off is not recorded as spoken', async () => {
  process.env.CALL_VOICEMAIL_V2 = 'on';
  stubs.greetingAtMs = 4_500;
  stubs.messageCutOff = true;
  const agent = callingAgent();
  openIfOnBehalfCall(SESSION, agent);
  await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'voicemail_left'));
  expect(takeVoicemailSpoken(SESSION)).toBe(false);
});

describe('a voicemail greeting that starts after the opener (9 s after pickup)', () => {
  beforeEach(() => {
    stubs.greetingAtMs = 9_000;
  });

  it('with CALL_VOICEMAIL_V2 off: nothing listens after the opener', async () => {
    delete process.env.CALL_VOICEMAIL_V2;
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(agent.wireHandlers).toHaveBeenCalled());
    expect(stubs.amdOptions).toHaveLength(1);
    expect(stubs.hangUpCall).not.toHaveBeenCalled();
  });

  it('with CALL_VOICEMAIL_V2 on: stops Ferni, leaves one message, then hangs up', async () => {
    process.env.CALL_VOICEMAIL_V2 = 'on';
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() =>
      expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'voicemail_left')
    );
    expect(agent.say).toHaveBeenCalledTimes(1); // the opener to the silent pickup
    expect(stubs.amdOptions).toMatchObject([
      { idleTimeout: FIRST_SPEECH_TIMEOUT_MS, gateReplies: false },
      { idleTimeout: AFTER_OPENER_LISTEN_MS, gateReplies: false },
    ]);
    // the machine verdict is what stops the opener when the greeting is recognised
    expect(agent.session.interrupt).toHaveBeenCalledWith({ force: true });
    expect(agent.session.generateReply).toHaveBeenCalledTimes(1);
    expect(stubs.hangUpCall).toHaveBeenCalledTimes(1);
    expect(agent.wireHandlers).not.toHaveBeenCalled();
    expect(takeVoicemailSpoken(SESSION)).toBe(true);
  });

  it('with CALL_VOICEMAIL_V2 on: a person answering late gets the conversation, no hang-up', async () => {
    process.env.CALL_VOICEMAIL_V2 = 'on';
    stubs.greeting = { category: 'human', transcript: "Hello? Who's this?" };
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(agent.wireHandlers).toHaveBeenCalledTimes(1));
    await settle();
    expect(stubs.amdOptions).toHaveLength(2);
    expect(stubs.hangUpCall).not.toHaveBeenCalled();
    expect(agent.session.generateReply).not.toHaveBeenCalled(); // the normal reply answers them
    expect(takeVoicemailSpoken(SESSION)).toBe(false);
  });

  it('with CALL_VOICEMAIL_V2 on: a person who sounds like a machine is answered, not voicemailed', async () => {
    process.env.CALL_VOICEMAIL_V2 = 'on';
    // AMD can call this machine-vm; without a recorded-greeting phrase it is not definitive.
    stubs.greeting = {
      category: 'machine-vm',
      transcript: "Hi, you've reached Sam... oh hey, it's me",
    };
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(agent.wireHandlers).toHaveBeenCalledTimes(1));
    await settle();
    expect(stubs.hangUpCall).not.toHaveBeenCalled();
    expect(agent.session.generateReply).toHaveBeenCalledTimes(1);
    expect(agent.session.generateReply.mock.calls[0]).toEqual([]); // carry on, no voicemail script
    expect(takeVoicemailSpoken(SESSION)).toBe(false);
  });
});

describe('CALL_VOICEMAIL_THEIR_WORDS: what the voicemail is told to say', () => {
  const FLIGHT = 'tell her the flight lands at 5';

  /** Leave a voicemail for Linda with Sam's time-sensitive message; returns its instructions. */
  async function voicemailFor(theirWords: string | undefined): Promise<string> {
    process.env.CALL_VOICEMAIL_V2 = 'on';
    if (theirWords === undefined) delete process.env.CALL_VOICEMAIL_THEIR_WORDS;
    else process.env.CALL_VOICEMAIL_THEIR_WORDS = theirWords;
    stubs.greetingAtMs = 4_500;
    setOutboundCallContext(SESSION, {
      ...getOutboundCallContext(SESSION)!,
      recipientName: 'Linda',
      purpose: FLIGHT,
      objective: 'deliver_message',
    });
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() =>
      expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'voicemail_left')
    );
    const [{ instructions }] = agent.session.generateReply.mock.calls[0] as unknown as [
      { instructions: string },
    ];
    return instructions;
  }

  it("unset or 'off': main's voicemail, byte for byte, nothing urgent and all", async () => {
    for (const value of [undefined, 'off']) {
      stubs.hangUpCall.mockClear();
      stubs.clockMs = 0;
      stubs.amdOptions = [];
      const instructions = await voicemailFor(value);
      expect(instructions).toBe(voicemailInstructions(outboundPartiesFor(SESSION)!, FLIGHT));
      expect(instructions).toContain("- That it's nothing urgent.");
      expect(instructions).toContain(
        'why Sam wanted to reach them: tell her the flight lands at 5.'
      );
    }
  });

  it('on: passes Sam\'s words to Linda; the flight is never "nothing urgent"', async () => {
    const instructions = await voicemailFor('on');
    expect(instructions).toContain(`"Hi Linda, it's Ferni, Sam's AI friend."`);
    expect(instructions).toContain(`Sam's own words: "tell her the flight lands at 5"`);
    expect(instructions).toContain('What Sam wants Linda to hear');
    expect(instructions).not.toContain('nothing urgent');
    expect(instructions).not.toContain('wanted to reach them');
  });
});

it('with CALL_VOICEMAIL_V2 on, a pickup that stays silent keeps the conversation going', async () => {
  process.env.CALL_VOICEMAIL_V2 = 'on';
  stubs.greetingAtMs = Infinity;
  const agent = callingAgent();
  openIfOnBehalfCall(SESSION, agent);
  await vi.waitFor(() => expect(agent.wireHandlers).toHaveBeenCalledTimes(1));
  await settle();
  expect(agent.say).toHaveBeenCalledTimes(1);
  expect(stubs.amdOptions).toHaveLength(2);
  expect(agent.session.generateReply).not.toHaveBeenCalled();
  expect(stubs.hangUpCall).not.toHaveBeenCalled();
});
