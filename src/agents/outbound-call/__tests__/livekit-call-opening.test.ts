/**
 * The on-behalf call opening as the agent runs it, with LiveKit's room and
 * answering-machine detector stubbed: off by default (main's opener path),
 * and with CALL_OPENING_AMD on, person / silence / voicemail / unreachable /
 * unanswered each end the way call-opening.ts decides.
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Verdict = { category: string; transcript: string; delayMs: number };

const stubs = vi.hoisted(() => ({
  room: undefined as unknown,
  verdict: { category: 'human', transcript: 'Hello?', delayMs: 300 } as Verdict,
  /** Verdicts for successive detector runs, before falling back to `verdict`. */
  queue: [] as Verdict[],
  amdOptions: [] as unknown[],
  amdCreated: 0,
  amdStarted: 0,
  hangUpCall: vi.fn(async (_sessionId: string, _disposition?: string) => true),
  noteCallProgress: vi.fn(async (_sessionId: string, _kind: string) => undefined),
  /** Flags whose read throws (#4756); every other read is the real flagOn. */
  throwingFlags: new Set<string>(),
}));

vi.mock('../../../config/env-flag.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../config/env-flag.js')>();
  return {
    ...actual,
    flagOn: (...args: Parameters<typeof actual.flagOn>) => {
      if (stubs.throwingFlags.has(args[0])) throw new Error(`flag read failed: ${args[0]}`);
      return actual.flagOn(...args);
    },
  };
});

// CALL_LIVE_RELAY's writer (call-progress.ts has its own tests): which verdict notes what.
vi.mock('../../../services/outreach/call-progress.js', () => ({
  noteCallProgress: stubs.noteCallProgress,
}));

vi.mock('@livekit/agents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@livekit/agents')>();
  class FakeAMD {
    constructor(_session: unknown, options: unknown) {
      stubs.amdCreated += 1;
      stubs.amdOptions.push(options);
    }
    async start() {
      stubs.amdStarted += 1;
      return this;
    }
    async execute() {
      // 1.11's AMDCompletedEvent: the words are on the last prediction
      const { category, transcript, delayMs } = stubs.queue.shift() ?? stubs.verdict;
      const lastPrediction = { transcript, delay: delayMs };
      return { type: 'amd_completed', category, reason: 'finished', lastPrediction };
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

const { openIfOnBehalfCall } = await import('../livekit-call-opening.js');
const { registerOnBehalfCallRoom, forgetOnBehalfCallRoom } = await import('../call-control.js');
const { setOutboundCallContext } =
  await import('../../../intelligence/context-builders/external/outbound-call-context.js');

const SESSION = 'ob-amd';
const OPENER =
  "Hi Doug, it's Ferni, Seth's AI friend. Seth asked me to check in on you. Is now an okay time?";

function phoneRoom(callStatus: string) {
  const room = Object.assign(new EventEmitter(), {
    remoteParticipants: new Map([
      ['phone_c1', { identity: 'phone_c1', attributes: { 'sip.callStatus': callStatus } }],
    ]),
  });
  stubs.room = room;
  return room;
}

function callingAgent() {
  const playout = { waitForPlayout: vi.fn(async () => undefined) };
  const session = {
    say: vi.fn(() => playout),
    generateReply: vi.fn(() => playout),
    interrupt: vi.fn(() => ({ await: Promise.resolve() })),
  };
  return {
    session,
    say: vi.fn(),
    userData: {} as { greetingText?: string; greetingInjected?: boolean },
    wireHandlers: vi.fn(async () => undefined),
  };
}

const savedFlag = process.env.CALL_OPENING_AMD;

beforeEach(() => {
  stubs.amdCreated = 0;
  stubs.amdStarted = 0;
  stubs.queue = [];
  stubs.amdOptions = [];
  stubs.hangUpCall.mockClear();
  stubs.noteCallProgress.mockClear();
  phoneRoom('active');
  registerOnBehalfCallRoom(SESSION, 'c1', 'room-c1');
  setOutboundCallContext(SESSION, {
    callId: 'c1',
    recipientName: 'Doug',
    recipientPhone: '+18015550100',
    purpose: 'check in on Doug',
    callType: 'personal',
    objective: 'general',
    script: '',
    complianceScript: '',
    mustConfirm: [],
    mustNotDo: [],
    informationToGather: [],
    userName: 'Seth',
    originalSessionId: '',
  });
});

afterEach(() => {
  forgetOnBehalfCallRoom(SESSION);
  stubs.throwingFlags.clear();
  if (savedFlag === undefined) delete process.env.CALL_OPENING_AMD;
  else process.env.CALL_OPENING_AMD = savedFlag;
});

describe('with CALL_OPENING_AMD off (the default)', () => {
  it("leaves an on-behalf call to main's opener and never runs detection", async () => {
    delete process.env.CALL_OPENING_AMD;
    const agent = callingAgent();
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(false);
    process.env.CALL_OPENING_AMD = 'off';
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(false);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });
    expect(stubs.amdCreated).toBe(0);
    expect(agent.say).not.toHaveBeenCalled();
  });
});

describe('with CALL_OPENING_AMD on', () => {
  beforeEach(() => {
    process.env.CALL_OPENING_AMD = 'on';
  });

  it('leaves ordinary sessions to their normal greeting', () => {
    expect(openIfOnBehalfCall('s-ordinary', callingAgent())).toBe(false);
  });

  it('lets a person who said hello hear the reply, not a second opener', async () => {
    stubs.verdict = { category: 'human', transcript: 'Hello?', delayMs: 300 };
    const agent = callingAgent();
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(true);
    await vi.waitFor(() => expect(agent.wireHandlers).toHaveBeenCalledTimes(1));
    expect(stubs.amdCreated).toBe(1);
    expect(stubs.amdStarted).toBe(1);
    expect(agent.session.interrupt).not.toHaveBeenCalled(); // a person's reply is not cut
    expect(agent.say).not.toHaveBeenCalled();
    expect(stubs.hangUpCall).not.toHaveBeenCalled();
  });

  it("says main's opener to a silent pickup and remembers it as the greeting", async () => {
    stubs.verdict = { category: 'uncertain', transcript: '', delayMs: 2500 };
    const agent = callingAgent();
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(true);
    await vi.waitFor(() => expect(agent.say).toHaveBeenCalledTimes(1));
    expect(agent.say).toHaveBeenCalledWith(OPENER, { allowInterruptions: true });
    expect(agent.userData).toEqual({ greetingText: OPENER, greetingInjected: false });
  });

  it('leaves a voicemail in the same words, then hangs up as voicemail_left', async () => {
    stubs.verdict = { category: 'machine-vm', transcript: 'leave a message', delayMs: 900 };
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalled());
    const [{ instructions }] = agent.session.generateReply.mock.calls[0] as unknown as [
      { instructions: string },
    ];
    expect(instructions).toContain(`"Hi Doug, it's Ferni, Seth's AI friend."`);
    expect(instructions).toContain('check in on Doug');
    expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'voicemail_left');
    expect(agent.session.interrupt).toHaveBeenCalledWith({ force: true }); // before the message
    expect(agent.session.interrupt.mock.invocationCallOrder[0]).toBeLessThan(
      agent.session.generateReply.mock.invocationCallOrder[0] ?? 0
    );
    expect(agent.say).not.toHaveBeenCalled();
    expect(agent.wireHandlers).not.toHaveBeenCalled();
  });

  it('with OPENER_SAYS_THE_REASON on, the voicemail it asks for carries no purpose', async () => {
    vi.stubEnv('OPENER_SAYS_THE_REASON', 'on');
    try {
      stubs.verdict = { category: 'machine-vm', transcript: 'leave a message', delayMs: 900 };
      const agent = callingAgent();
      openIfOnBehalfCall(SESSION, agent);
      await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalled());
      const [{ instructions }] = agent.session.generateReply.mock.calls[0] as unknown as [
        { instructions: string },
      ];
      expect(instructions).toContain(`"Hi Doug, it's Ferni, Seth's AI friend."`);
      expect(instructions).not.toContain('check in on Doug');
      expect(instructions).toContain('call or text Seth back');
      expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'voicemail_left');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("with OPENER_SAYS_THE_REASON on, the voicemail carries nothing of the call's script", async () => {
    vi.stubEnv('OPENER_SAYS_THE_REASON', 'on');
    try {
      setOutboundCallContext(SESSION, {
        callId: 'c1',
        recipientName: 'Doug',
        recipientPhone: '+18015550100',
        purpose: 'tell Doug the lasagna recipe is in the blue folder',
        callType: 'personal',
        objective: 'deliver_message',
        script:
          '### Your Objective\nPass along a message: the lasagna recipe is in the blue folder.',
        complianceScript: '',
        mustConfirm: [],
        mustNotDo: [],
        informationToGather: [],
        userName: 'Seth',
        originalSessionId: '',
      });
      stubs.verdict = { category: 'machine-vm', transcript: 'leave a message', delayMs: 900 };
      const agent = callingAgent();
      openIfOnBehalfCall(SESSION, agent);
      await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalled());
      const [{ instructions }] = agent.session.generateReply.mock.calls[0] as unknown as [
        { instructions: string },
      ];
      expect(instructions).toContain('call or text Seth back');
      expect(instructions).not.toMatch(/lasagna|blue folder|pass along|objective/i);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('hangs up on a full mailbox as unreachable, saying nothing', async () => {
    stubs.verdict = { category: 'machine-unavailable', transcript: 'mailbox is full', delayMs: 0 };
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'unreachable'));
    expect(agent.session.generateReply).not.toHaveBeenCalled();
    expect(agent.say).not.toHaveBeenCalled();
  });

  it('hangs up on a machine-screening verdict without screener words, as 1.9 did for machine-ivr', async () => {
    stubs.verdict = {
      category: 'machine-screening',
      transcript: 'Thank you for calling. Please hold.',
      delayMs: 0,
    };
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'unreachable'));
    expect(agent.session.generateReply).not.toHaveBeenCalled();
    expect(agent.say).not.toHaveBeenCalled();
  });

  it('answers a call screener once, then leaves the hello of the person to the reply', async () => {
    stubs.queue = [
      {
        category: 'machine-screening', // 1.11's own screener stage; 1.9 said machine-ivr
        transcript:
          "The person you're calling is using a screening service. Say your name and why you're calling.",
        delayMs: 800,
      },
      { category: 'machine-ivr', transcript: 'Please stay on the line.', delayMs: 600 },
    ];
    stubs.verdict = { category: 'human', transcript: 'Hello?', delayMs: 300 };
    const agent = callingAgent();
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(true);
    await vi.waitFor(() => expect(agent.wireHandlers).toHaveBeenCalledTimes(1));
    expect(agent.session.say).toHaveBeenCalledTimes(1);
    expect(agent.session.say).toHaveBeenCalledWith(
      "Hi, it's Ferni, Seth's AI friend, calling to check in on Doug.",
      { allowInterruptions: false }
    );
    expect(stubs.amdCreated).toBe(3);
    expect(stubs.amdOptions).toEqual([
      { participantIdentity: 'phone_c1', gateReplies: false, idleTimeout: 2_500 },
      { participantIdentity: 'phone_c1', gateReplies: false, idleTimeout: 10_000 },
      { participantIdentity: 'phone_c1', gateReplies: false, idleTimeout: 10_000 },
    ]);
    expect(agent.say).not.toHaveBeenCalled(); // the reply to "Hello?" is the opener
    expect(agent.userData).toEqual({}); // the screener line is not the greeting
    expect(stubs.hangUpCall).not.toHaveBeenCalled();
  });

  it('hangs up without listening when the phone is never answered', async () => {
    const room = phoneRoom('dialing');
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    room.emit(
      'participantAttributesChanged',
      { 'sip.callStatus': 'hangup' },
      {
        identity: 'phone_c1',
        attributes: { 'sip.callStatus': 'hangup' },
      }
    );
    await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, undefined));
    expect(stubs.amdCreated).toBe(0);
    expect(agent.say).not.toHaveBeenCalled();
  });
});

describe('CALL_LIVE_RELAY: the verdict is noted for the owner call', () => {
  beforeEach(() => {
    process.env.CALL_OPENING_AMD = 'on';
  });

  it('a person who said hello: noted as answered, once', async () => {
    stubs.verdict = { category: 'human', transcript: 'Hello?', delayMs: 300 };
    const agent = callingAgent();
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(stubs.noteCallProgress).toHaveBeenCalledTimes(1));
    expect(stubs.noteCallProgress).toHaveBeenCalledWith(SESSION, 'answered');
  });

  it('a voicemail: noted as voicemail before the message is asked for', async () => {
    stubs.verdict = { category: 'machine-vm', transcript: 'leave a message', delayMs: 900 };
    const agent = callingAgent();
    const order: string[] = [];
    stubs.noteCallProgress.mockImplementationOnce(async (_s, kind) => void order.push(kind));
    agent.session.generateReply.mockImplementation(() => {
      order.push('message');
      return { waitForPlayout: vi.fn(async () => undefined) };
    });
    openIfOnBehalfCall(SESSION, agent);
    await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalled());
    expect(order).toEqual(['voicemail', 'message']);
    expect(stubs.noteCallProgress).toHaveBeenCalledTimes(1);
  });

  it('a silent pickup, a full mailbox or no answer: nothing noted', async () => {
    for (const category of ['uncertain', 'machine-unavailable']) {
      stubs.verdict = { category, transcript: '', delayMs: 0 };
      openIfOnBehalfCall(SESSION, callingAgent());
    }
    const room = phoneRoom('dialing');
    openIfOnBehalfCall(SESSION, callingAgent());
    room.emit('participantAttributesChanged', { 'sip.callStatus': 'hangup' }, phoneOf('hangup'));
    // each of the three ends the call
    await vi.waitFor(() => expect(stubs.hangUpCall).toHaveBeenCalledTimes(3));
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(stubs.noteCallProgress).not.toHaveBeenCalled();
  });
});

describe('a voicemail flag read that throws counts as off (#4756)', () => {
  const VOICEMAIL_FLAGS = ['CALL_VOICEMAIL_V2', 'CALL_VOICEMAIL_THEIR_WORDS'] as const;
  const saved = VOICEMAIL_FLAGS.map((name) => process.env[name]);

  beforeEach(() => {
    process.env.CALL_OPENING_AMD = 'on';
    stubs.verdict = { category: 'machine-vm', transcript: 'leave a message', delayMs: 900 };
  });

  afterEach(() => {
    VOICEMAIL_FLAGS.forEach((name, i) => {
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
    });
  });

  const turnOn = (name: (typeof VOICEMAIL_FLAGS)[number]) => {
    process.env[name] = 'on';
  };

  /** Opens the call, waits for it to hang up, and returns the voicemail asked for. */
  async function voicemailLeft(): Promise<string> {
    stubs.hangUpCall.mockClear();
    const agent = callingAgent();
    expect(openIfOnBehalfCall(SESSION, agent)).toBe(true);
    await vi.waitFor(() =>
      expect(stubs.hangUpCall).toHaveBeenCalledWith(SESSION, 'voicemail_left')
    );
    const [{ instructions }] = agent.session.generateReply.mock.calls[0] as unknown as [
      { instructions: string },
    ];
    return instructions;
  }

  it("CALL_VOICEMAIL_THEIR_WORDS: the call still opens and leaves main's voicemail", async () => {
    for (const name of VOICEMAIL_FLAGS) delete process.env[name];
    const main = await voicemailLeft();
    turnOn('CALL_VOICEMAIL_THEIR_WORDS');
    const theirWords = await voicemailLeft();
    expect(theirWords).not.toBe(main); // the flag shapes the message when it reads
    stubs.throwingFlags.add('CALL_VOICEMAIL_THEIR_WORDS');
    expect(await voicemailLeft()).toBe(main);
  });

  it('CALL_VOICEMAIL_V2: listens as with it off, and the other flag still reads', async () => {
    turnOn('CALL_VOICEMAIL_V2');
    turnOn('CALL_VOICEMAIL_THEIR_WORDS');
    await voicemailLeft();
    expect(stubs.amdOptions.at(-1)).toMatchObject({ idleTimeout: 6_000 }); // V2's wait
    stubs.throwingFlags.add('CALL_VOICEMAIL_V2');
    const instructions = await voicemailLeft();
    expect(stubs.amdOptions.at(-1)).toMatchObject({ idleTimeout: 2_500 }); // main's wait
    expect(instructions).toContain('passed on warmly');
  });

  it('both at once: the call still opens and leaves a voicemail', async () => {
    stubs.throwingFlags.add('CALL_VOICEMAIL_V2').add('CALL_VOICEMAIL_THEIR_WORDS');
    expect(await voicemailLeft()).toContain('This is a voicemail');
  });
});

function phoneOf(callStatus: string) {
  return { identity: 'phone_c1', attributes: { 'sip.callStatus': callStatus } };
}
