/**
 * ASYNC_TOOLS (#4666): the port (async-write-port.ts) with the LiveKit adapter
 * (async-write-toolset.ts), through their public API only: run with the real
 * AgentSession, AsyncToolset, ToolExecutor and RunContext. The session's model, speech
 * and idle wait are stubbed; the toolset is attached the way the SDK attaches a session
 * toolset (agent_activity.js setupToolsets: no owning activity). All data is fictional.
 */

import { initializeLogger, llm, voice } from '@livekit/agents';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PersonaVoiceAgent } from '../../../agents/personas/ferni-agent.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { liveKitAsyncWrites } from '../../../agents/model-provider/async-write-toolset.js';
import { asyncSessionOptions, lateNoTools } from '../index.js';

const ON = { ASYNC_TOOLS: 'on' };
const OFF = { ASYNC_TOOLS: 'off' };
const SAVED =
  'Saved to the Ferni calendar only, not Google Calendar: "Dentist", Tue 3:00 PM, 60 minutes.';
const EVENT = { title: 'Dentist', date: '2031-04-08', startTime: '15:00' };
// What the caller and the model are told: the module's behaviour, asserted from outside.
const ACK = 'on it';
const STILL_WORKING =
  'Still working on that one. Tell the caller so in a few words; do not start it again.';
const FILLER = 'Still on it.';
const FILLER_DELAY_MS = 4000;
const NOT_DONE_DETAIL = 'It did not go through.';

beforeAll(() => {
  try {
    initializeLogger({ pretty: false, level: 'silent' });
  } catch {
    /* already initialised */
  }
});

afterEach(() => {
  resetCrisisCallRisk();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A write that settles only when the test says so. */
function slowWrite() {
  let settle!: (outcome: { value?: unknown; error?: Error }) => void;
  const execute = vi.fn(
    () =>
      new Promise<unknown>((resolve, reject) => {
        settle = ({ value, error }) => (error ? reject(error) : resolve(value));
      })
  );
  const tool = llm.tool({
    description: 'Create a calendar event (fictional)',
    parameters: z.object({ title: z.string(), date: z.string(), startTime: z.string() }),
    execute,
  });
  return { tool, execute, settle: (o: { value?: unknown; error?: Error }) => settle(o) };
}

const persona = (id: string) => {
  const p = {
    id,
    chatCtx: llm.ChatContext.empty(),
    updateChatCtx: vi.fn(async (ctx: llm.ChatContext) => {
      p.chatCtx = ctx;
    }),
  };
  return p;
};

/** What a persona was handed: the outputs of the tool results it received. */
const outputsOf = (p: ReturnType<typeof persona>): string =>
  p.chatCtx.items
    .filter((i): i is llm.FunctionCallOutput => i.type === 'function_call_output')
    .map((o) => o.output)
    .join('\n');

const speech = {
  numSteps: 1,
  allowInterruptions: true,
  waitIfNotInterrupted: async (ps: Array<Promise<unknown>>) => {
    await Promise.all(ps);
  },
};

/** A call with the given tools; `run` calls one tool the way the SDK's tool step does. */
function callWith(
  tools: Record<string, unknown>,
  env: Record<string, string> = ON,
  sessionId = 'fictional-call-1'
) {
  const session = new voice.AgentSession({
    userData: { services: { sessionId } },
    ...asyncSessionOptions(liveKitAsyncWrites, tools, env),
  });
  let current = persona('ferni');
  Object.defineProperty(session, 'currentAgent', { get: () => current });
  vi.spyOn(session, 'waitForIdle').mockResolvedValue(undefined as never);
  const say = vi.spyOn(session, 'say').mockReturnValue(undefined as never);
  const generateReply = vi.spyOn(session, 'generateReply').mockReturnValue(undefined as never);
  const toolset = session.toolCtx.toolsets.find((s) => s instanceof llm.AsyncToolset) as
    llm.AsyncToolset | undefined;
  toolset?._attachActivity({ activity: null, session: session as never });
  let n = 0;
  const run = (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const fc = llm.FunctionCall.create({ callId: `c${++n}`, name, args: JSON.stringify(args) });
    const runCtx = new voice.RunContext(session, speech as never, fc);
    const tool = session.toolCtx.functionTools[name];
    if (!toolset) throw new Error('no async toolset: is ASYNC_TOOLS on?');
    return toolset._executor.execute({ tool, runCtx, rawArguments: args });
  };
  return {
    session,
    toolset,
    say,
    generateReply,
    run,
    first: current,
    handoffTo: (id: string) => (current = persona(id)),
  };
}

describe('ASYNC_TOOLS: a slow calendar write', () => {
  it('answers with the ack in under 1 s while the write runs, and the result after', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool });
    const started = Date.now();
    const ack = await call.run('createCalendarEvent', EVENT);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(String(ack)).toContain(ACK);
    expect(write.execute).toHaveBeenCalledTimes(1);
    expect(call.generateReply).not.toHaveBeenCalled(); // the write has not settled
    write.settle({ value: SAVED });
    await vi.waitFor(() => expect(call.generateReply).toHaveBeenCalledTimes(1));
    expect(outputsOf(call.first)).toContain('"status":"done"');
  });

  it('a repeat while it runs (same args, other order and case) starts no second write', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool });
    await call.run('createCalendarEvent', EVENT);
    const again = await call.run('createCalendarEvent', {
      startTime: '15:00',
      date: '2031-04-08',
      title: '  dentist ',
    });
    expect(again).toBe(STILL_WORKING);
    expect(write.execute).toHaveBeenCalledTimes(1);
  });

  it('a result that lands after a handoff is given to the new persona', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool });
    await call.run('createCalendarEvent', EVENT);
    const maya = call.handoffTo('maya');
    write.settle({ value: SAVED });
    await vi.waitFor(() => expect(call.generateReply).toHaveBeenCalledTimes(1));
    expect(outputsOf(maya)).toContain('"status":"done"');
    expect(call.first.updateChatCtx).not.toHaveBeenCalled();
  });

  it('a write that throws is reported as not done, never done', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool });
    await call.run('createCalendarEvent', EVENT);
    write.settle({ error: new Error('provider down') });
    await vi.waitFor(() => expect(call.generateReply).toHaveBeenCalledTimes(1));
    const said = outputsOf(call.first);
    expect(said).toContain('"status":"not_done"');
    expect(said).toContain(NOT_DONE_DETAIL);
  });

  it('on a call with crisis risk the late result is not spoken', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool }, ON, 'fictional-call-crisis');
    await call.run('createCalendarEvent', EVENT);
    noteCrisisRisk('fictional-call-crisis');
    write.settle({ value: SAVED });
    await vi.waitFor(() => expect(write.execute).toHaveBeenCalledTimes(1));
    await new Promise((r) => {
      setTimeout(r, 50);
    });
    // The write itself still happened; only its spoken line is dropped. No generateReply means
    // no reply reaches llmNode, so no new crisis read and no second crisis script on that line.
    expect(call.generateReply).not.toHaveBeenCalled();
    expect(call.say).not.toHaveBeenCalled();
    expect(outputsOf(call.first)).toContain('"status":"done"'); // recorded, for later
  });
});

/** Every wait for the caller's quiet holds until `quiet()`; `held()`: a wait since `mark()`. */
function holdQuiet(call: ReturnType<typeof callWith>) {
  let quiet!: () => void;
  const quietNow = new Promise<void>((resolve) => {
    quiet = resolve;
  });
  const waits = vi.mocked(call.session.waitForIdle);
  waits.mockImplementation(async () => quietNow.then(() => undefined as never));
  // Waits made before the write settles (the filler's) don't count: only the result's own wait.
  let before = 0;
  const mark = () => {
    before = waits.mock.calls.length;
  };
  return { quiet, mark, held: () => waits.mock.calls.length > before };
}

/** The port's own late-result template up to its call ids (never a copied string). */
function lateOpening(): string {
  let template = '';
  asyncSessionOptions(
    {
      toolset: (spec) => {
        template = spec.replyTemplate;
        return null;
      },
    },
    {},
    ON
  );
  return template.slice(0, template.indexOf('{callIds}'));
}
const LATE_OPENING = lateOpening();

describe('lateNoTools: the late-result request reaches the model with no tools', () => {
  const late = { items: [{ role: 'system', content: [`${LATE_OPENING}c1_final).`] }] };
  const other = { items: [{ role: 'system', content: ['You are Ferni.'] }] };
  const settings = { toolChoice: 'auto' as const, extra: 1 };

  it('the late-result ask: tool choice none, the rest kept', () => {
    expect(LATE_OPENING.length).toBeGreaterThan(10);
    expect(lateNoTools(late, settings, ON)).toEqual({ toolChoice: 'none', extra: 1 });
    expect(
      lateNoTools({ items: [{ role: 'developer', content: [`${LATE_OPENING}c2)`] }] }, {}, ON)
    ).toEqual({ toolChoice: 'none' });
  });

  it('any other request, or ASYNC_TOOLS off: the settings as given', () => {
    expect(lateNoTools(other, settings, ON)).toBe(settings);
    expect(lateNoTools({ items: [{ role: 'user', content: [LATE_OPENING] }] }, settings, ON)).toBe(
      settings
    );
    expect(lateNoTools(late, settings, OFF)).toBe(settings);
  });
});

describe('ASYNC_TOOLS: crisis risk noted while a settled result waits for the quiet', () => {
  const SESSION = 'fictional-call-held';

  it('Q1: settled with success, risk noted while held, then quiet: no reply and no line', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool }, ON, SESSION);
    const quiet = holdQuiet(call);
    expect(String(await call.run('createCalendarEvent', EVENT))).toContain(ACK); // turn returned
    quiet.mark();
    write.settle({ value: SAVED });
    await vi.waitFor(() => expect(quiet.held()).toBe(true)); // the caller is not quiet yet
    await new Promise((r) => {
      setTimeout(r, 20); // the settle-time check has run (no risk then)
    });
    noteCrisisRisk(SESSION); // the call's crisis state, as the gate and turn processor note it
    quiet.quiet();
    await vi.waitFor(() => expect(outputsOf(call.first)).toContain('"status":"done"'));
    await new Promise((r) => {
      setTimeout(r, 50);
    });
    expect(call.generateReply).not.toHaveBeenCalled();
    expect(call.say).not.toHaveBeenCalled();
    const history = call.session.history.items;
    expect(
      history.some((i) => i.type === 'function_call_output' && i.output.includes('done'))
    ).toBe(true); // the outcome is recorded in the call's history, for later
    const lines = [...history, ...call.first.chatCtx.items].filter(
      (i) => i.type === 'message' && i.role === 'assistant'
    );
    expect(lines).toEqual([]); // no assistant line, not even an empty one
  });

  it('Q1c: the same with no risk: one reply after the quiet, none before', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool }, ON, SESSION);
    const quiet = holdQuiet(call);
    await call.run('createCalendarEvent', EVENT);
    quiet.mark();
    write.settle({ value: SAVED });
    await vi.waitFor(() => expect(quiet.held()).toBe(true));
    await new Promise((r) => {
      setTimeout(r, 50);
    });
    expect(call.generateReply).not.toHaveBeenCalled(); // held for the quiet
    quiet.quiet();
    await vi.waitFor(() => expect(call.generateReply).toHaveBeenCalledTimes(1));
    // The late-result ask. Its "no tools" is set in llmNode, at the model (lateNoTools, below).
    expect(String(call.generateReply.mock.calls[0]?.[0]?.instructions)).toContain(LATE_OPENING);
    expect(call.say).not.toHaveBeenCalled();
  });

  it('a held result frees its key: the same request again is a new write, here or on a new call', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool }, ON, SESSION);
    const quiet = holdQuiet(call);
    await call.run('createCalendarEvent', EVENT);
    quiet.mark();
    write.settle({ value: SAVED });
    await vi.waitFor(() => expect(quiet.held()).toBe(true));
    noteCrisisRisk(SESSION); // noted at release: the result is held
    quiet.quiet();
    await vi.waitFor(() => expect(outputsOf(call.first)).toContain('"status":"done"'));
    expect(String(await call.run('createCalendarEvent', EVENT))).toContain(ACK);
    expect(write.execute).toHaveBeenCalledTimes(2); // not "still working": a second write ran
    const later = callWith({ createCalendarEvent: write.tool }, ON, 'fictional-call-later');
    const again = String(await later.run('createCalendarEvent', EVENT));
    expect(again).toContain(ACK);
    expect(again).not.toContain(STILL_WORKING);
    expect(write.execute).toHaveBeenCalledTimes(3);
  });

  it('a settled write waiting for the quiet is over: the same request is a new write', async () => {
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool }, ON, SESSION);
    const quiet = holdQuiet(call);
    await call.run('createCalendarEvent', EVENT);
    quiet.mark();
    write.settle({ value: SAVED });
    await vi.waitFor(() => expect(quiet.held()).toBe(true)); // settled, not yet announced
    expect(String(await call.run('createCalendarEvent', EVENT))).not.toContain(STILL_WORKING);
    expect(write.execute).toHaveBeenCalledTimes(2);
    quiet.quiet();
  });
});

describe('ASYNC_TOOLS: success and failure are mapped explicitly', () => {
  /** The status the late result carries when the write returns `said`. */
  async function lateStatus(name: string, said: string | undefined): Promise<string> {
    const write = slowWrite();
    const call = callWith({ [name]: write.tool });
    await call.run(name, EVENT);
    write.settle({ value: said });
    await vi.waitFor(() => expect(call.generateReply).toHaveBeenCalledTimes(1));
    return /"status":"(\w+)"/.exec(outputsOf(call.first))?.[1] ?? 'none';
  }

  it.each([
    ['createCalendarEvent', SAVED, 'done'],
    ['createCalendarEvent', 'Added "Dentist", Tue 3:00 PM, to your Google Calendar.', 'done'],
    [
      'createCalendarEvent',
      "Couldn't create the event. There might be an issue with your calendar connection.",
      'not_done',
    ],
    [
      'createCalendarEvent',
      "I couldn't save that, and nothing was added to a calendar, since none is connected.",
      'not_done',
    ],
    ['playMusic', 'Now playing "Lantern Road" by The Fictional Band.', 'done'],
    ['playMusic', 'Playing a preview of "Lantern Road" by The Fictional Band right here!', 'done'],
    [
      'playMusic',
      "I'm having trouble with Spotify. Would you like me to play through iTunes instead?",
      'not_done',
    ],
    [
      'playMusic',
      'I found "Lantern Road" by The Fictional Band, but couldn\'t play it.',
      'not_done',
    ],
    ['playMusic', 'Something new the tool never said before.', 'not_done'],
  ])('%s: %s -> %s', async (name, said, status) => {
    expect(await lateStatus(name, said)).toBe(status);
  });

  it('a non-text result is not done', async () => {
    expect(await lateStatus('playMusic', undefined)).toBe('not_done');
  });
});

describe('ASYNC_TOOLS: the filler plays only while the write waits', () => {
  it('a write slower than the filler delay hears the filler once, and none after the result', async () => {
    vi.useFakeTimers();
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool });
    await call.run('createCalendarEvent', EVENT);
    await vi.advanceTimersByTimeAsync(FILLER_DELAY_MS + 500);
    expect(call.say).toHaveBeenCalledTimes(1);
    expect(call.say).toHaveBeenCalledWith(FILLER);
    write.settle({ value: SAVED });
    await vi.advanceTimersByTimeAsync(FILLER_DELAY_MS * 5);
    expect(call.say).toHaveBeenCalledTimes(1);
  });

  it('a call with crisis risk hears no filler while the write waits', async () => {
    vi.useFakeTimers();
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool }, ON, 'fictional-call-crisis');
    await call.run('createCalendarEvent', EVENT);
    noteCrisisRisk('fictional-call-crisis');
    await vi.advanceTimersByTimeAsync(FILLER_DELAY_MS * 3);
    expect(call.say).not.toHaveBeenCalled();
    write.settle({ value: SAVED });
    await vi.advanceTimersByTimeAsync(FILLER_DELAY_MS);
  });

  it('a write that settles before the delay never hears a filler, even long after', async () => {
    vi.useFakeTimers();
    const write = slowWrite();
    const call = callWith({ createCalendarEvent: write.tool });
    await call.run('createCalendarEvent', EVENT);
    await vi.advanceTimersByTimeAsync(1000);
    write.settle({ value: SAVED });
    await vi.advanceTimersByTimeAsync(FILLER_DELAY_MS * 5);
    expect(call.say).not.toHaveBeenCalled();
  });
});

describe('ASYNC_TOOLS: each tool name reaches the model exactly once', () => {
  const personaToolCtxDesc = Object.getOwnPropertyDescriptor(
    PersonaVoiceAgent.prototype,
    'toolCtx'
  );
  if (!personaToolCtxDesc?.get) throw new Error('PersonaVoiceAgent has no toolCtx getter');
  const personaToolCtx = personaToolCtxDesc.get;

  /** A persona's tools merged with the session's, the way the SDK builds the request. */
  function seen(env: Record<string, string>) {
    const play = slowWrite().tool;
    const create = slowWrite().tool;
    const weather = llm.tool({ description: 'Weather (fictional)', execute: async () => 'sunny' });
    const tools = { playMusic: play, createCalendarEvent: create, getWeather: weather };
    const call = callWith(tools, env);
    const agent = Object.create(PersonaVoiceAgent.prototype) as object;
    Object.defineProperty(agent, '_toolCtx', { value: new llm.ToolContext(tools) });
    Object.defineProperty(agent, 'session', { get: () => call.session });
    const own = personaToolCtx.call(agent) as llm.ToolContext;
    const merged = new llm.ToolContext([...call.session.toolCtx.tools, ...own.tools]); // throws on a duplicate name
    return { merged, play, create };
  }

  it('flag on: the slow writes come from the session toolset, each once', () => {
    const { merged, play, create } = seen(ON);
    const names = merged
      .flatten()
      .filter(llm.isFunctionTool)
      .map((t) => t.id);
    for (const name of ['playMusic', 'createCalendarEvent', 'getWeather']) {
      expect(names.filter((n) => n === name)).toHaveLength(1);
    }
    expect(merged.functionTools.playMusic.execute).not.toBe(play.execute);
    expect(merged.functionTools.createCalendarEvent.execute).not.toBe(create.execute);
  });

  it('flag off: no session toolset, and the persona keeps its own tools unchanged', () => {
    expect(asyncSessionOptions(liveKitAsyncWrites, { playMusic: slowWrite().tool }, OFF)).toEqual(
      {}
    );
    const { merged, play } = seen(OFF);
    expect(merged.toolsets).toHaveLength(0);
    expect(merged.functionTools.playMusic.execute).toBe(play.execute);
  });
});
