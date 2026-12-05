/**
 * TOOL_STATUS_CONTRACT (#4661): a write tool's empty, partial or timed-out result is never said as
 * done. Each row runs a made-up tool through the real ToolRegistry.register() on a real SDK
 * AgentSession, takes the result the model was sent, and checks a reply against it with the real
 * claim gate (action-claim-guard.ts, which ferni-agent.ts llmNode runs on every reply). Every
 * name and line here is made up.
 */
import { initializeLogger, llm, voice } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ToolContext, ToolDefinition, ToolDomain } from '../../../tools/registry/types.js';

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

const { ToolRegistry } = await import('../../../tools/registry/index.js');
const { setToolErrorPort } = await import('../../../tools/registry/result-errors.js');
const { installToolErrorPort } = await import('../../multi-agent/tool-error-adapter.js');
const { withActionClaimCheck } = await import('../action-claim-guard.js');

initializeLogger({ pretty: false, level: 'warn' });

const saved = { ...process.env };
beforeEach(() => installToolErrorPort()); // as every live call does (live-call-behaviors.ts)
afterEach(() => {
  process.env = { ...saved };
  setToolErrorPort(undefined);
});

const ON = { TOOL_STATUS_CONTRACT: 'on' };
const ctx: ToolContext = { userId: 'riley-test', agentId: 'ferni', agentDisplayName: 'Ferni' };
const ASK_TEXT = 'Can you put the pottery class on Friday for me';

/** FakeLLM keyed on a fragment of the request's last item; '' answers anything else. */
class ScriptLLM extends voice.testing.FakeLLM {
  constructor(private readonly script: voice.testing.FakeLLMResponse[]) {
    super(script);
  }
  lookup(input: string) {
    const hit = this.script.find((r) => input.includes(r.input));
    return hit ? super.lookup(hit.input) : undefined;
  }
}

/** A made-up tool that returns `result`. */
function defWith(id: string, result: unknown, domain: ToolDomain): ToolDefinition {
  const tool = llm.tool({
    description: 'A made-up tool.',
    parameters: z.object({ day: z.string() }),
    execute: async () => result,
  });
  return { id, name: id, description: 'A made-up tool.', domain, create: (_c) => tool };
}

/** What the model was sent for one run of the tool: a real register(), on a real AgentSession. */
async function modelRead(env: Record<string, string>, def: ToolDefinition) {
  Object.assign(process.env, env);
  const registry = new ToolRegistry();
  registry.register(def);
  const tool: unknown = registry.get(def.id)?.create(ctx);
  const model = new ScriptLLM([
    { input: ASK_TEXT, toolCalls: [{ name: def.id, args: { day: 'friday' } }] },
    { input: '', content: 'Okay.' },
  ]);
  const agent = new voice.Agent({
    instructions: 'You are Ferni.',
    tools: { [def.id]: tool } as unknown as llm.ToolContext,
  });
  const session = new voice.AgentSession({ llm: model });
  await session.start({ agent });
  const result = session.run({ userInput: `${ASK_TEXT}?` });
  await result.wait();
  await session.close();
  const out = result.events.find((e) => e.type === 'function_call_output') as
    { item: llm.FunctionCallOutput } | undefined;
  if (!out) throw new Error(`${def.id} never ran`);
  return out.item;
}

const ASK = llm.ChatMessage.create({ role: 'user', content: `${ASK_TEXT}?` });
const chunk = (content: string): llm.ChatChunk => ({
  id: 'r',
  delta: { role: 'assistant', content },
});
function streamOf(...parts: string[]): ReadableStream<llm.ChatChunk> {
  return new ReadableStream({
    start(c) {
      for (const p of parts) c.enqueue(chunk(p));
      c.close();
    },
  });
}

/** The reply as spoken after the claim gate, with these tool results on the call. */
async function spoken(
  env: Record<string, string>,
  outputs: llm.FunctionCallOutput[],
  ...parts: string[]
): Promise<string> {
  const tools = { functionTools: Object.fromEntries(outputs.map((o) => [o.name, {}])) };
  const items = [ASK, ...outputs];
  const env2 = { ...env, ACTION_CLAIM_STREAM: 'on' };
  const checked = await withActionClaimCheck(
    Promise.resolve(streamOf(...parts)),
    { items },
    tools,
    undefined,
    env2
  );
  const out: llm.ChatChunk[] = [];
  for await (const c of checked as unknown as AsyncIterable<llm.ChatChunk>) out.push(c);
  return out.map((c) => c.delta?.content ?? '').join('');
}

const calendar = (result: unknown) => defWith('createCalendarEvent', result, 'calendar');
const BOOKED = ["I've put it in your calendar for Friday. ", 'Anything else?'];

describe('a write that returns ok with nothing in it is not said as done (TOOL_STATUS_CONTRACT on)', () => {
  it('calendar write returns ok_empty, so the done claim is blocked', async () => {
    const out = await modelRead(ON, calendar({ success: true, eventId: '' }));
    expect(out.isError).toBe(false);
    expect(JSON.parse(out.output)).toEqual({ success: true, eventId: '', toolStatus: 'ok_empty' });
    const text = await spoken(ON, [out], ...BOOKED);
    expect(text).not.toMatch(/in your calendar/);
    expect(text).toMatch(/That didn't go through, so it isn't booked\./);
  });

  it('a message send times out, so the reply says it did not go through', async () => {
    const def = defWith('sendFriendUpdate', { timedOut: true, messageId: null }, 'communication');
    const out = await modelRead(ON, def);
    expect(JSON.parse(out.output)).toMatchObject({ toolStatus: 'timeout' });
    const text = await spoken(ON, [out], 'Done! Message sent. ', 'Anything else?');
    expect(text).not.toMatch(/Message sent/);
    expect(text).toMatch(/That didn't go through, so nothing's been sent\./);
  });

  it('a genuine ok lets the claim pass unchanged', async () => {
    const out = await modelRead(ON, calendar({ success: true, eventId: 'evt-2041' }));
    expect(JSON.parse(out.output)).toMatchObject({ toolStatus: 'ok' });
    expect(await spoken(ON, [out], ...BOOKED)).toBe(BOOKED.join(''));
  });

  it('a read-only tool (weather) never triggers the gate, even timed out after a real save', async () => {
    const save = await modelRead(
      ON,
      defWith('saveNote', { success: true, noteId: 'n-7' }, 'memory')
    );
    const weather = await modelRead(
      ON,
      defWith('getWeatherNow', { timedOut: true }, 'information')
    );
    expect(JSON.parse(weather.output)).toMatchObject({ toolStatus: 'timeout' });
    const parts = ['Saved. ', "And it's meant to be sunny on Friday."];
    expect(await spoken(ON, [save, weather], ...parts)).toBe(parts.join(''));
  });

  it('a write result that carries no status is judged by its shape, never waved through', async () => {
    const bare = llm.FunctionCallOutput.create({
      callId: 'c9',
      name: 'createCalendarEvent',
      output: JSON.stringify({ success: true, eventId: '' }),
      isError: false,
    });
    expect(await spoken(ON, [bare], ...BOOKED)).toMatch(
      /That didn't go through, so it isn't booked\./
    );
  });
});

describe('TOOL_STATUS_CONTRACT off: as on main', () => {
  it('the model reads the bare result and the claim passes unchanged', async () => {
    const out = await modelRead({}, calendar({ success: true, eventId: '' }));
    expect(out.output).toBe(JSON.stringify({ success: true, eventId: '' }));
    expect(await spoken({}, [out], ...BOOKED)).toBe(BOOKED.join(''));
  });
});
