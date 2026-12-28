/**
 * A clear set-timer ask forces the request's tool choice to quickTimer (timer-ask-tool.ts),
 * TIMER_ASK_FORCES_TOOL on. Dev nightly: on a timer ask the model sometimes called findTools and
 * stopped, or called no tool, so no timer was set.
 *
 * T rows read forcedToolFor directly. W rows run the real PersonaVoiceAgent.llmNode and the
 * SDK's own llmNode, which hands modelSettings.toolChoice to activity.llm.chat: here a stub model
 * that keeps what it was asked. The crisis gate is stubbed to hand the request straight to the
 * model with a chosen lane. C rows run the explicit context cache wrapper: a forced choice
 * never goes out beside cachedContent.
 */
import { EventEmitter } from 'node:events';
import { DEFAULT_API_CONNECT_OPTIONS, llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const stub = vi.hoisted(() => ({
  lane: { mainLane: false },
  log: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
// Only this module's logger is watched; every other module logs as usual.
vi.mock('../../../utils/safe-logger.js', async (load) => {
  const real = await load<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...real,
    createLogger: (bindings: Record<string, unknown>) =>
      bindings.module === 'TimerAskTool'
        ? { ...stub.log, child: () => stub.log }
        : real.createLogger(bindings),
  };
});
// The gate hands the request to the model on the row's lane (crisis-turn-main-lane.test.ts runs
// the real gate's lane choice).
vi.mock('../crisis-gate.js', async (load) => {
  const real = await load<typeof import('../crisis-gate.js')>();
  return {
    ...real,
    gatedReply: (
      ...[request, , model]: Parameters<typeof real.gatedReply>
    ): ReturnType<typeof real.gatedReply> => model(request, stub.lane) as never,
  };
});

import { attachExplicitContextCache } from '../../model-provider/explicit-cache-llm.js';
import { resetExplicitCacheRegistryForTests } from '../../model-provider/explicit-cache-registry.js';
import { PersonaVoiceAgent } from '../ferni-agent.js';
import { OpenerGate } from '../opener-gate.js';
import { forcedToolFor, timerAskTool } from '../timer-ask-tool.js';
import { setUnifiedTurnUnderstanding, type Understanding } from '../turn-understanding.js';

const ON = { TIMER_ASK_FORCES_TOOL: 'on' };
const TIMER = 'can you set a timer for ten minutes';
const ALARM = 'set an alarm for seven tomorrow';
const forced = (name: string) => ({ type: 'function', function: { name } });

const toolsOf = (...names: string[]): llm.ToolContext =>
  new llm.ToolContext(
    Object.fromEntries(
      names.map((name) => [
        name,
        llm.tool({ description: name, parameters: z.object({}), execute: async () => name }),
      ])
    ) as never
  );

function request(said: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'assistant', content: 'hey, how is your day going' });
  ctx.addMessage({ role: 'user', content: said });
  return ctx;
}

let n = 0;
const session = (): object => ({ userData: { services: { sessionId: `timer-ask-${++n}` } } });

beforeEach(() => {
  stub.lane = { mainLane: false };
  for (const fn of Object.values(stub.log)) fn.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('forcedToolFor', () => {
  it('T1 a clear timer ask, quickTimer offered: forced to quickTimer', () => {
    const choice = forcedToolFor(request(TIMER), toolsOf('quickTimer'), stub.lane, session(), ON);
    expect(choice).toEqual(forced('quickTimer'));
  });

  it('T2 findTools and setTimer offered too: still quickTimer, by exact name', () => {
    const tools = toolsOf('findTools', 'setTimer', 'quickTimer', 'quickAlarm');
    expect(forcedToolFor(request(TIMER), tools, stub.lane, session(), ON)).toEqual(
      forced('quickTimer')
    );
  });

  it('T3 an alarm ask, quickAlarm offered: forced to quickAlarm, by exact name', () => {
    const tools = toolsOf('findTools', 'quickTimer', 'quickAlarm', 'setAlarm');
    expect(forcedToolFor(request(ALARM), tools, stub.lane, session(), ON)).toEqual(
      forced('quickAlarm')
    );
  });

  it('T4 an alarm ask, quickAlarm not offered: no force, a count with the tool name only', () => {
    const tools = toolsOf('findTools', 'quickTimer');
    expect(forcedToolFor(request(ALARM), tools, stub.lane, session(), ON)).toBeUndefined();
    expect(stub.log.info).toHaveBeenCalledTimes(1);
    expect(stub.log.info).toHaveBeenCalledWith({ tool: 'quickAlarm' }, expect.any(String));
    expect(JSON.stringify(stub.log.info.mock.calls)).not.toContain('seven');
  });

  it('T4b a timer ask, quickTimer not offered: no force', () => {
    expect(
      forcedToolFor(request(TIMER), toolsOf('findTools'), stub.lane, session(), ON)
    ).toBeUndefined();
    expect(stub.log.info).toHaveBeenCalledWith({ tool: 'quickTimer' }, expect.any(String));
  });

  it.each([
    'what time is it',
    'ten minutes is plenty',
    'cancel my timer',
    'stop the timer please',
    'how long is left on the timer',
    'check my alarm',
    'i set a goal to run every morning',
    'i want to cancel the timer',
    'how much time is left on the ten minute timer',
    'i need to snooze my alarm',
  ])('T5 not a set ask, no force: %s', (said) => {
    const tools = toolsOf('quickTimer', 'quickAlarm');
    expect(forcedToolFor(request(said), tools, stub.lane, session(), ON)).toBeUndefined();
  });

  // Each class must stay unforced with the flag on. Unforced, the model asks for the value or
  // answers the talk; forced, it has to make up a duration or a time.
  const unforced = (said: string) =>
    expect(
      forcedToolFor(request(said), toolsOf('quickTimer', 'quickAlarm'), stub.lane, session(), ON)
    ).toBeUndefined();

  it.each([
    'set a timer',
    'can you start a timer for me',
    'i need a timer for the pasta',
    'can you set an alarm',
    'wake me up tomorrow',
  ])('T10 no duration or clock time in the ask, no force: %s', unforced);

  it.each([
    "don't set a timer",
    "don't set a timer for ten minutes",
    'no timer for five minutes, i will watch it',
    'i do not need an alarm at seven',
    "we won't need a timer for ten minutes",
    "i can't use a timer for ten minutes at work",
    'i cannot set a timer for 5 minutes right now',
    "she doesn't want a timer for 20 minutes",
    "i wouldn't set a timer for an hour",
    "i won't need an alarm for 7",
    "i can't set an alarm at 6:30, my phone's dead",
  ])('T11 a negated ask, no force: %s', unforced);

  // The softener has the ask's shape; only the negation scan before the verb keeps these unforced.
  it.each([
    "i don't want you to set a timer for ten minutes",
    "we really don't need you to set an alarm for 7",
    "i wouldn't want you to set an alarm at 6:30",
    'could you not set a timer for 20 minutes',
    "can't you set a timer for five minutes",
    "won't you start a timer for ten minutes",
  ])('T11n a negated softener, no force: %s', (said) => {
    unforced(said);
    expect(timerAskTool(said)).toBeUndefined();
  });

  it.each([
    'i set a timer for ten minutes earlier',
    'the ten minute timer went off',
    'i already set an alarm for seven',
    "i've set a five minute timer",
  ])('T12 past tense, no force: %s', unforced);

  it.each([
    "my alarm at seven didn't go off",
    'my alarm never goes off at 6am',
    'i want an alarm clock that wakes me at six',
    "my alarm didn't go off",
    'i hate alarms',
  ])('T13 talk about alarms, no force: %s', unforced);

  it.each([
    'set a timer',
    'can you set a timer for me',
    'timer for the pasta',
    "i don't want a timer",
    'i set a timer yesterday and burned the eggs',
    'my kids want a timer for their game but i said no',
    'i need a timer but not yet',
    'set an alarm',
    'i need my alarm to be quieter',
    'i want to talk about my alarm clock anxiety',
    'never set an alarm for me',
    // The value sits in another clause than the timer or the alarm.
    'i need a minute, also is a timer bad for kids',
    'i want to know how a timer works, it takes a minute',
    'my son wants a timer app, he plays for an hour',
    'i need an alarm because i sleep through things, i go to bed at 11',
    'set an alarm, i go to bed at 11',
    'set a timer, the pasta takes ten minutes',
    'is an alarm at 7 too early, i get up at 6 anyway',
    'set the table while the 10 minute timer runs',
  ])('T14 reviewed asks that must not force: %s', unforced);

  it.each([
    ['set a timer for 10 minutes', 'quickTimer'],
    ['can you set a timer for 10 minutes', 'quickTimer'],
    ['set an alarm for 7:30 please', 'quickAlarm'],
    ['set an alarm for 7:30', 'quickAlarm'],
    ['hey ferni, set an alarm for 7:30 please', 'quickAlarm'],
    ['ok can you set a timer for ten minutes', 'quickTimer'],
    ['i hate to ask but can you set a timer for ten minutes', 'quickTimer'],
    ['no, set a timer for ten minutes', 'quickTimer'],
    ['please set a timer for five minutes', 'quickTimer'],
    ['could you start a timer for twenty minutes', 'quickTimer'],
    ["let's set a timer for 15 minutes", 'quickTimer'],
    ['i want you to set an alarm at 6am', 'quickAlarm'],
    ['put on a timer for 3 minutes', 'quickTimer'],
    ['set me an alarm for six thirty', 'quickAlarm'],
  ])('T15 a plain imperative with its value forces: %s -> %s', (said, tool) => {
    const tools = toolsOf('quickTimer', 'quickAlarm');
    expect(forcedToolFor(request(said), tools, stub.lane, session(), ON)).toEqual(forced(tool));
  });

  it.each([
    'set a timer for ten minutes and then set an alarm for 7',
    "i don't want you to set an alarm for 7, set a timer for ten minutes",
  ])('T16 two asks in one turn, or one negated, no force: %s', unforced);

  it('T6 a main-lane request is never forced', () => {
    const tools = toolsOf('quickTimer');
    expect(forcedToolFor(request(TIMER), tools, { mainLane: true }, session(), ON)).toBeUndefined();
  });

  it('T7 the request after the tool call is never forced (the model speaks the result)', () => {
    const ctx = request(TIMER);
    ctx.insert(
      llm.FunctionCall.create({ callId: 'c1', name: 'quickTimer', args: '{"minutes":10}' })
    );
    ctx.insert(
      llm.FunctionCallOutput.create({
        callId: 'c1',
        name: 'quickTimer',
        output: 'timer set',
        isError: false,
      })
    );
    expect(forcedToolFor(ctx, toolsOf('quickTimer'), stub.lane, session(), ON)).toBeUndefined();
  });

  it('T8 flag off (the default): no force', () => {
    expect(forcedToolFor(request(TIMER), toolsOf('quickTimer'), stub.lane, session(), {})).toBe(
      undefined
    );
    expect(
      forcedToolFor(request(TIMER), toolsOf('quickTimer'), stub.lane, session(), {
        TIMER_ASK_FORCES_TOOL: 'off',
      })
    ).toBeUndefined();
  });

  it('T9 the understanding says no tool is needed: no force; says one is: forced', () => {
    const env = { ...ON, UNIFIED_TURN_UNDERSTANDING: 'on' };
    const reading = (needsTool: boolean): Understanding => ({
      move: 'request',
      needsTool,
      mood: 'neutral',
      laughed: false,
      laughFits: false,
      adviceFits: false,
      wantsToEnd: false,
      reaction: null,
    });
    const tools = toolsOf('quickTimer');
    const vetoed = session();
    setUnifiedTurnUnderstanding(vetoed, TIMER, reading(false));
    expect(forcedToolFor(request(TIMER), tools, stub.lane, vetoed, env)).toBeUndefined();
    const needed = session();
    setUnifiedTurnUnderstanding(needed, TIMER, reading(true));
    expect(forcedToolFor(request(TIMER), tools, stub.lane, needed, env)).toEqual(
      forced('quickTimer')
    );
  });
});

describe('timerAskTool', () => {
  it.each([
    ['set a timer for five minutes', 'quickTimer'],
    ['start a 10 minute timer', 'quickTimer'],
    ['set a timer for half an hour', 'quickTimer'],
    ['can you set an alarm for 7am', 'quickAlarm'],
    ['set an alarm for 7:30', 'quickAlarm'],
    ['will you set an alarm for noon', 'quickAlarm'],
    // A duration is not a clock time.
    ['set an alarm for 8 hours from now', undefined],
    ['set an alarm for twenty five hours', undefined],
    ['set a timer for 7:30', undefined],
    // Outside the imperative grammar: left to the model, as before the flag.
    ['timer for twenty minutes please', undefined],
    ['i need a timer for twenty five minutes for the pasta', undefined],
    ['can i set a timer for 90 seconds', undefined],
    ['wake me up at six thirty', undefined],
    ['i need an alarm at noon', undefined],
    ['i always set a timer for ten minutes', undefined],
  ])('%s -> %s', (said, tool) => {
    expect(timerAskTool(said)).toBe(tool);
  });
});

const CONN = { ...DEFAULT_API_CONNECT_OPTIONS, maxRetry: 0 };

/** A model that answers "ok" and keeps each chat() call's options. */
class StubLLM extends llm.LLM {
  readonly calls: Array<Parameters<llm.LLM['chat']>[0]> = [];
  label(): string {
    return 'stub';
  }
  chat(opts: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
    this.calls.push(opts);
    return new StubStream(this, opts);
  }
}
class StubStream extends llm.LLMStream {
  constructor(model: StubLLM, opts: Parameters<llm.LLM['chat']>[0]) {
    super(model, { chatCtx: opts.chatCtx, toolCtx: opts.toolCtx, connOptions: CONN });
  }
  protected async run(): Promise<void> {
    this.queue.put({ id: 'ok', delta: { role: 'assistant', content: 'ok' } });
  }
}

/** One caller turn through the real llmNode; the options the model's chat() got. */
async function turn(said: string, tools: llm.ToolContext) {
  const model = new StubLLM();
  const callSession = Object.assign(new EventEmitter(), {
    userData: { personaId: 'ferni', services: { sessionId: `timer-ask-w-${++n}` } },
  });
  const agent: Record<string, unknown> = {
    session: callSession,
    toolCtx: tools,
    getActivityOrThrow: () => ({
      llm: model,
      agentSession: { connOptions: { llmConnOptions: CONN } },
    }),
  };
  agent.turnTools = { loggedLockedHandoffs: false, agent };
  agent.openerGate = new OpenerGate().forSession(() => callSession as never);
  const reply = await PersonaVoiceAgent.prototype.llmNode.call(
    agent as never,
    request(said),
    tools,
    {} as never
  );
  if (reply) for await (const _chunk of reply as unknown as AsyncIterable<unknown>);
  expect(model.calls).toHaveLength(1);
  return model.calls[0];
}

describe('llmNode hands the forced choice to the model', () => {
  it('W1 flag on, timer ask, findTools offered: chat() gets toolChoice quickTimer', async () => {
    vi.stubEnv('TIMER_ASK_FORCES_TOOL', 'on');
    const sent = await turn(TIMER, toolsOf('findTools', 'quickTimer'));
    expect(sent.toolChoice).toEqual(forced('quickTimer'));
    const offered = sent.toolCtx;
    if (!(offered instanceof llm.ToolContext)) throw new Error('chat() got no ToolContext');
    expect(Object.keys(offered.functionTools)).toContain('quickTimer');
  });

  it('W2 flag off: chat() gets no tool choice', async () => {
    vi.stubEnv('TIMER_ASK_FORCES_TOOL', 'off');
    const sent = await turn(TIMER, toolsOf('findTools', 'quickTimer'));
    expect(sent.toolChoice).toBeUndefined();
  });

  it('W3 flag on, main lane: chat() gets no tool choice', async () => {
    vi.stubEnv('TIMER_ASK_FORCES_TOOL', 'on');
    stub.lane = { mainLane: true };
    const sent = await turn(TIMER, toolsOf('findTools', 'quickTimer'));
    expect(sent.toolChoice).toBeUndefined();
  });
});

class FakeLlm extends EventEmitter {
  readonly calls: Array<Record<string, unknown>> = [];
  chat(opts: Record<string, unknown>): { readonly id: number } {
    this.calls.push(opts);
    return { id: this.calls.length };
  }
}

describe('explicit context cache', () => {
  beforeEach(() => resetExplicitCacheRegistryForTests());
  afterEach(() => resetExplicitCacheRegistryForTests());

  it('C1 a forced choice goes out with its tools and no cachedContent; the next turn hits the cache', async () => {
    const prompt = 'You are Ferni, a warm and grounded voice companion. '.repeat(20);
    const outcomes: string[] = [];
    const fake = attachExplicitContextCache(new FakeLlm(), {
      model: 'gemini-3.5-flash',
      location: 'global',
      env: { LLM_CONTEXT_CACHE: 'on' },
      minStaticChars: 100,
      now: () => 1_000_000,
      createCache: async () => ({ name: 'cachedContents/c1', expireTimeMs: 10_000_000 }),
      onOutcome: (r) => outcomes.push(r.outcome),
    });
    const tools = toolsOf('quickTimer');
    const ctx = (said: string) => {
      const c = llm.ChatContext.empty();
      c.addMessage({ role: 'system', content: prompt });
      c.addMessage({ role: 'user', content: said });
      return c;
    };
    fake.chat({ chatCtx: ctx('hi'), toolCtx: tools }); // miss: warms the cache
    await Promise.resolve();
    await Promise.resolve();

    fake.chat({ chatCtx: ctx(TIMER), toolCtx: tools, toolChoice: forced('quickTimer') });
    expect(fake.calls[1]?.toolCtx).toBe(tools);
    expect(fake.calls[1]?.toolChoice).toEqual(forced('quickTimer'));
    expect((fake.calls[1]?.extraKwargs as { cachedContent?: string })?.cachedContent).toBe(
      undefined
    );

    fake.chat({ chatCtx: ctx('thanks'), toolCtx: tools, toolChoice: 'auto' });
    expect((fake.calls[2]?.extraKwargs as { cachedContent?: string })?.cachedContent).toBe(
      'cachedContents/c1'
    );
    expect(outcomes).toEqual(['miss_creating', 'bypass', 'hit']);
  });
});
