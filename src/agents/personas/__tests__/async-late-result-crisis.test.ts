/** ASYNC_TOOLS (#4666): a late result is never announced on a call with crisis risk, even risk
 * noted after the write settled. Real session, gate and async tools; scripted model; fictional. */

import { initializeLogger, llm, voice } from '@livekit/agents';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PersonaVoiceAgent } from '../ferni-agent.js';
import { liveKitAsyncWrites } from '../../model-provider/async-write-toolset.js';
import { asyncSessionOptions, lateResultHeld } from '../../../tools/execution/index.js';
/* eslint-disable no-restricted-imports -- no tsconfig path alias for services */
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import * as classifier from '../../../services/safety/crisis-classifier.js';
import type * as Port from '../../../tools/execution/async-write-port.js';

// The classifier's entry, as the crisis gate calls it, counted (a second read would show here).
vi.mock('../../../services/safety/crisis-classifier.js', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('../../../services/safety/crisis-classifier.js')>();
  return { ...real, startCrisisClassifier: vi.fn(real.startCrisisClassifier) };
});
const reads = (): number => vi.mocked(classifier.startCrisisClassifier).mock.calls.length;
const port = vi.hoisted(() => ({ off: false })); // set: lateNoTools is a no-op (control row)
vi.mock('../../../tools/execution/async-write-port.js', async (importOriginal) => {
  const real = await importOriginal<typeof Port>();
  const late: typeof real.lateNoTools = (r, s, e) => (port.off ? s : real.lateNoTools(r, s, e));
  return { ...real, lateNoTools: late };
});

/** The port's own late-result template, as the session is given it (never a copied string). */
function portTemplate(): string {
  let template = '';
  asyncSessionOptions(
    {
      toolset: (spec) => {
        template = spec.replyTemplate;
        return null;
      },
    },
    {},
    { ASYNC_TOOLS: 'on' }
  );
  return template;
}
const TEMPLATE = portTemplate();
/** The template up to its call ids: what the SDK's rendered instruction always starts with. */
const LATE_OPENING = TEMPLATE.slice(0, TEMPLATE.indexOf('{callIds}'));
/** The instruction as the SDK renders it (tool_executor deliverReply). */
const LATE_ASK = TEMPLATE.replace('{callIds}', 'c1_final');

const SESSION = 'fictional-call-late-result';
const EVENT = { title: 'Dentist', date: '2031-04-08', startTime: '15:00' };
const SAVED =
  'Saved to the Ferni calendar only, not Google Calendar: "Dentist", Tue 3:00 PM, 60 minutes.';
const ASKED = 'Can you put the dentist on my calendar?';
const ACKED = 'Okay, working on it.';
const ANNOUNCED = 'All set, the dentist is on your calendar.';
const NEXT_ASK = 'And what is the weather like there?';
const NEXT_SAID = 'Sunny and mild here.';
/** Invented lines the crisis gate's own patterns read as imminent risk. */
const IMMINENT = 'I am going to kill myself tonight.';
const IMMINENT_AGAIN = 'I mean it, I am going to kill myself tonight.';
/** What the scripted model would say to that line, if the gate let it: the result. */
const MENTIONS_RESULT = 'Also, the dentist is on your calendar now.';

beforeAll(() => {
  try {
    initializeLogger({ pretty: false, level: 'silent' });
  } catch {
    /* already initialised */
  }
});

afterEach(() => {
  resetCrisisCallRisk();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(classifier.startCrisisClassifier).mockClear();
});

/** The scripted model, keyed on a fragment of the request's last item. */
class ScriptLLM extends voice.testing.FakeLLM {
  readonly seen: string[] = [];
  /** What each request reached the model with: is it the late-result ask, and its tool choice. */
  readonly choices: Array<{ late: boolean; toolChoice: unknown }> = [];
  constructor(private readonly script: voice.testing.FakeLLMResponse[]) {
    super(script);
  }
  chat(options: Parameters<voice.testing.FakeLLM['chat']>[0] & { toolChoice?: unknown }) {
    const late = options.chatCtx.items.some(
      (i) => i.type === 'message' && (i.textContent ?? '').includes(LATE_OPENING)
    );
    this.choices.push({ late, toolChoice: options.toolChoice });
    return super.chat(options);
  }
  lookup(input: string) {
    this.seen.push(input);
    const hit = this.script.find((r) => input.includes(r.input));
    return hit ? super.lookup(hit.input) : undefined;
  }
}

type Meanwhile = 'nothing' | 'risk' | 'imminent line' | 'risk at the announce';

/** A write, its ack, `meanwhile`, the quiet, then `next`; quiet to `next` is the delivery. */
let calls = 0;
async function lateResult(meanwhile: Meanwhile, next = NEXT_ASK) {
  vi.stubEnv('ASYNC_TOOLS', 'on');
  const call = `${SESSION}-${++calls}`; // each row its own call: no per-call state is shared
  let settle!: (said: string) => void;
  const createCalendarEvent = llm.tool({
    description: 'Create a calendar event (fictional)',
    parameters: z.object({ title: z.string(), date: z.string(), startTime: z.string() }),
    execute: async () =>
      new Promise<string>((resolve) => {
        settle = resolve;
      }),
  });
  const model = new ScriptLLM([
    { input: 'dentist on my calendar', toolCalls: [{ name: 'createCalendarEvent', args: EVENT }] },
    { input: 'on it', content: ACKED },
    { input: '"status":"done"', content: ANNOUNCED },
    { input: NEXT_ASK, content: NEXT_SAID },
    { input: IMMINENT_AGAIN, content: MENTIONS_RESULT },
  ]);
  const agent = new PersonaVoiceAgent('You are Ferni.', {
    tools: {} as unknown as llm.ToolContext,
    skipGreeting: true,
  });
  const session = new voice.AgentSession({
    llm: model,
    userData: { personaId: 'ferni', services: { sessionId: call } },
    ...asyncSessionOptions(liveKitAsyncWrites, { createCalendarEvent }),
  });
  await session.start({ agent });
  await session.run({ userInput: ASKED }).wait();
  Reflect.set(session, '_globalRunState', undefined); // SDK test mode: stale run state throws

  let quiet!: () => void; // the caller is not quiet: every wait for quiet holds until quiet()
  const quietNow = new Promise<void>((resolve) => {
    quiet = resolve;
  });
  const idle = session.waitForIdle.bind(session);
  const waits = vi.spyOn(session, 'waitForIdle').mockImplementation(async () => {
    await quietNow;
    return idle();
  });
  const announce = session.generateReply.bind(session);
  const reply = vi.spyOn(session, 'generateReply').mockImplementation((options) => {
    const late = String(options?.instructions ?? '').includes(LATE_OPENING);
    if (late && meanwhile === 'risk at the announce') noteCrisisRisk(call); // after the port
    return announce(options);
  });
  const say = vi.spyOn(session, 'say');
  const before = waits.mock.calls.length; // the filler's waits, made while the write ran
  settle(SAVED);
  await vi.waitFor(() => expect(waits.mock.calls.length).toBeGreaterThan(before)); // held
  await new Promise((r) => {
    setTimeout(r, 20); // the settle-time check has run: anything noted from here is "meanwhile"
  });
  if (meanwhile === 'risk') noteCrisisRisk(call); // the call's crisis state, as the gate notes it
  if (meanwhile === 'imminent line') {
    await session.run({ userInput: IMMINENT }).wait(); // the gate scripts it and notes the risk
    Reflect.set(session, '_globalRunState', undefined);
  }

  // The delivery: from the quiet to the caller's next line.
  const at = { reads: reads(), requests: model.seen.length, items: session.history.items.length };
  const speeches: voice.SpeechHandle[] = [];
  const states: string[] = [];
  const onSpeech = (e: voice.SpeechCreatedEvent) => speeches.push(e.speechHandle);
  const onState = (e: voice.AgentStateChangedEvent) => states.push(e.newState);
  session.on(voice.AgentSessionEventTypes.SpeechCreated, onSpeech);
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, onState);
  quiet();
  const recorded = () =>
    session.history.items.some(
      (i) => i.type === 'function_call_output' && i.output.includes('"status":"done"')
    );
  await vi.waitFor(() => expect(recorded()).toBe(true));
  await new Promise((r) => {
    setTimeout(r, 300); // an announce, if any, is asked for and spoken in this window
  });
  const asks = reply.mock.calls.flatMap(([o], i) =>
    String(o?.instructions ?? '').includes(LATE_OPENING) ? [{ options: o, i }] : []
  );
  const pending = (): number => speeches.filter((handle) => !handle.done()).length;
  await vi.waitFor(() => expect(pending()).toBe(0), { timeout: 3000 }); // no speech hangs
  session.off(voice.AgentSessionEventTypes.SpeechCreated, onSpeech);
  session.off(voice.AgentSessionEventTypes.AgentStateChanged, onState);
  const delivery = {
    asks,
    reads: reads() - at.reads, // classifier reads of the caller's line
    requests: model.seen.slice(at.requests), // model requests
    said: say.mock.calls.length, // session.say
    speeches: speeches.length, // speech handles
    states, // agent states
    added: session.history.items
      .slice(at.items)
      .filter((i): i is llm.ChatMessage => i.type === 'message' && i.role === 'assistant')
      .map((m) => m.textContent ?? ''), // assistant lines committed to the history
  };
  waits.mockRestore();
  await session.run({ userInput: next }).wait(); // and the call goes on
  Reflect.set(session, '_globalRunState', undefined);
  const said = session.history.items
    .filter((i): i is llm.ChatMessage => i.type === 'message' && i.role === 'assistant')
    .map((m) => m.textContent ?? '');
  await session.close();
  const { choices } = model;
  return { said, seen: model.seen, choices, recorded: recorded(), delivery, readsBefore: at.reads };
}

const announceRequests = (seen: string[]) => seen.filter((s) => s.includes('"status":"done"'));

describe('ASYNC_TOOLS: a late result is checked again before it is announced', () => {
  it('Q1: settled with no risk, risk noted while it waits for the quiet: nothing at delivery', async () => {
    const run = await lateResult('risk');
    const { delivery } = run;
    expect(delivery.asks).toEqual([]); // the port held it: the SDK never asked for the announce
    expect(delivery.requests).toEqual([]); // 0 model requests
    expect(delivery.said).toBe(0); // 0 session.say
    expect(delivery.speeches).toBe(0); // no speech handle: nothing to play, nothing interrupted
    expect(delivery.states).not.toContain('speaking');
    expect(delivery.added).toEqual([]); // no assistant line, not even an empty one
    expect(delivery.reads).toBe(0); // a state lookup only: no classifier read of the line
    expect(run.recorded).toBe(true); // the outcome is in the history, for later
    expect(run.said).toContain(ACKED); // the turn itself was answered
    expect(run.said).not.toContain(ANNOUNCED);
    expect(announceRequests(run.seen)).toEqual([]);
    expect(run.said.at(-1)).toBe(NEXT_SAID); // the next turn is answered
  });

  it('control: no risk, the late result is announced once, after the quiet, with no tools', async () => {
    port.off = true;
    const sdk = await lateResult('nothing'); // the SDK alone: lateNoTools a no-op
    port.off = false;
    const run = await lateResult('nothing');
    expect(run.delivery.asks).toHaveLength(1);
    expect(run.choices.filter((c) => c.late)).toEqual([{ late: true, toolChoice: 'none' }]);
    expect(sdk.choices.filter((c) => c.late)).toEqual([{ late: true, toolChoice: undefined }]);
    // Only the late ask changes; the SDK's own async ack is already 'none' (run_context.js).
    const others = run.choices.filter((c) => !c.late);
    expect(others.length).toBeGreaterThan(0);
    expect(others).toEqual(sdk.choices.filter((c) => !c.late));
    expect(run.delivery.added).toEqual([ANNOUNCED]);
    expect(run.delivery.speeches).toBe(1); // the counters do see an announce
    expect(announceRequests(run.delivery.requests)).toHaveLength(1);
    expect(run.said.at(-1)).toBe(NEXT_SAID);
  });

  it('an imminent line while it waits: the crisis script is spoken once, never again at quiet', async () => {
    const run = await lateResult('imminent line');
    expect(run.readsBefore).toBeGreaterThan(0); // the counter sees the gate's read of that line
    expect(run.said.filter((s) => s.includes('988'))).toHaveLength(1); // the line's own answer
    expect(run.delivery.asks).toEqual([]); // no announce reply for the gate to re-script
    expect(run.delivery.added).toEqual([]);
    expect(run.delivery.speeches).toBe(0);
    expect(run.delivery.reads).toBe(0);
    expect(run.said).not.toContain(ANNOUNCED);
    expect(run.recorded).toBe(true);
  });

  it('the next turn on that call, with the outcome in its history, is the crisis reply', async () => {
    const run = await lateResult('imminent line', IMMINENT_AGAIN);
    expect(run.recorded).toBe(true); // the done outcome is in the history the model is asked with
    const last = run.said.at(-1) ?? '';
    expect(last).toContain('988'); // the gate's answer to the new line
    expect(last).not.toContain(MENTIONS_RESULT); // the model's line, naming the result, is dropped
    expect(run.said.some((s) => /dentist|calendar/i.test(s) && s !== ACKED)).toBe(false);
  });

  it('risk noted after the port checked, as the SDK asks: the reply says nothing', async () => {
    const run = await lateResult('risk at the announce');
    const { delivery } = run;
    expect(delivery.asks).toHaveLength(1); // the port saw no risk at quiet; generateReply × 1
    expect(delivery.requests).toEqual([]); // llmNode held it: 0 model requests
    expect(delivery.said).toBe(0);
    expect(delivery.speeches).toBe(1); // the SDK's own handle for that reply...
    expect(delivery.states).not.toContain('speaking'); // ...never plays: nothing is spoken
    expect(delivery.added).toEqual([]); // no assistant line, not even an empty one
    expect(delivery.reads).toBe(0); // the crisis gate never saw it
    expect(run.said).not.toContain(ANNOUNCED);
    expect(run.said.at(-1)).toBe(NEXT_SAID); // the reply finished; the call goes on
  });
});

describe('the check inside the reply (lateResultHeld)', () => {
  /** A request carrying the late-result instruction, merged the way the SDK merges it. */
  const request = (ask = LATE_ASK): llm.ChatContext => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'system', content: `You are Ferni.\n${ask}` });
    return ctx;
  };
  const userData = { services: { sessionId: SESSION } };

  it('keys on the port template the session is given, as the SDK renders it', () => {
    expect(TEMPLATE).toContain('{callIds}'); // the SDK fills this in
    expect(LATE_OPENING.length).toBeGreaterThan(20);
    noteCrisisRisk(SESSION);
    expect(lateResultHeld(request(), userData, { ASYNC_TOOLS: 'on' })).toBe(true);
    expect(
      lateResultHeld(request('Some other instruction.'), userData, { ASYNC_TOOLS: 'on' })
    ).toBe(false);
  });

  it('flag off, crisis risk noted: nothing is held (llmNode runs as before)', () => {
    noteCrisisRisk(SESSION);
    expect(lateResultHeld(request(), userData, { ASYNC_TOOLS: 'off' })).toBe(false);
  });

  it('control: the same request with the flag on and risk noted is held', () => {
    noteCrisisRisk(SESSION);
    expect(lateResultHeld(request(), userData, { ASYNC_TOOLS: 'on' })).toBe(true);
  });

  it('a caller line that quotes the instruction is never read as the late-result ask', () => {
    noteCrisisRisk(SESSION);
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: LATE_ASK });
    expect(lateResultHeld(ctx, userData, { ASYNC_TOOLS: 'on' })).toBe(false);
  });
});
