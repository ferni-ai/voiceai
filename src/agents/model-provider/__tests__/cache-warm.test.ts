import { describe, expect, it } from 'vitest';
import { llm } from '@livekit/agents';
import { modelsToWarm, warmPromptCache, withPairedToolCalls } from '../cache-warm.js';
import { FastLaneLLM } from '../fast-lane.js';
import { HedgedLLM } from '../hedged-llm.js';

class FakeStream extends llm.LLMStream {
  constructor(
    private readonly fake: FakeLLM,
    opts: Parameters<llm.LLM['chat']>[0]
  ) {
    super(fake, { chatCtx: opts.chatCtx, toolCtx: opts.toolCtx, connOptions: opts.connOptions! });
  }
  close(): void {
    this.fake.closed++;
    super.close();
  }
  protected async run(): Promise<void> {
    // Like the Google plugin: a failed request reports on the model's 'error'
    // event and then just ends (hedged-llm.ts).
    if (this.fake.fail) {
      this.fake.emit('error', { error: new Error('quota') } as never);
      return;
    }
    // A cold primary: its first chunk comes after the hedge delay (the stream is closed first).
    if (this.fake.delayMs > 0) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, this.fake.delayMs);
      });
      if (this.abortController.signal.aborted) return;
    }
    for (const content of ['Hey', ' there', '.']) {
      this.queue.put({ id: this.fake.name, delta: { role: 'assistant', content } });
    }
  }
}

class FakeLLM extends llm.LLM {
  requests: Array<{ said: string[]; tools: string[] }> = [];
  closed = 0;
  constructor(
    readonly name: string,
    readonly fail = false,
    readonly delayMs = 0
  ) {
    super();
    this.on('error', () => undefined);
  }
  label(): string {
    return this.name;
  }
  chat(opts: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
    this.requests.push({
      said: opts.chatCtx.items.map((i) => ('textContent' in i ? (i.textContent ?? '') : '')),
      tools: Object.keys(llm.toToolContext(opts.toolCtx)?.functionTools ?? {}),
    });
    return new FakeStream(this, opts);
  }
}

function sessionWith(model: unknown) {
  const chatCtx = new llm.ChatContext();
  chatCtx.addMessage({ role: 'system', content: 'You are Ferni.' });
  const toolCtx = new llm.ToolContext({
    quickTimer: llm.tool({ description: 'Set a timer', execute: async () => 'ok' }),
  });
  return { llm: model, currentAgent: { chatCtx, toolCtx } };
}

describe('cache warm', () => {
  it('does nothing unless CASCADE_CACHE_WARM=on', async () => {
    const model = new FakeLLM('main');
    await warmPromptCache(sessionWith(model), {});
    expect(model.requests).toHaveLength(0);
  });

  it('also warms under FIRST_TURN_FAST=on', async () => {
    const model = new FakeLLM('main');
    await warmPromptCache(sessionWith(model), { FIRST_TURN_FAST: 'on' });
    expect(model.requests).toHaveLength(1);
  });

  it("warms both fast-lane models with the agent's own instructions and tools", async () => {
    const fast = new FakeLLM('fast');
    const main = new FakeLLM('main');
    expect(modelsToWarm(new FastLaneLLM(fast, main))).toEqual([fast, main]);
    await warmPromptCache(sessionWith(new FastLaneLLM(fast, main)), { CASCADE_CACHE_WARM: 'on' });
    for (const model of [fast, main]) {
      expect(model.requests).toEqual([{ said: ['You are Ferni.', 'Hey.'], tools: ['quickTimer'] }]);
      expect(model.closed).toBeGreaterThan(0);
    }
  });

  it('CASUAL_DEPTH=on: also warms the main model without tools, as casual turns ask it', async () => {
    const env = { CASCADE_CACHE_WARM: 'on', FAST_LANE_ZERO_TOOLS: 'on' };
    const warmed = async (extra: Record<string, string>): Promise<string[][]> => {
      const main = new FakeLLM('main');
      const lane = new FastLaneLLM(new FakeLLM('fast'), main);
      await warmPromptCache(sessionWith(lane), { ...env, ...extra });
      return main.requests.map((r) => r.tools);
    };
    expect(await warmed({})).toEqual([['quickTimer']]);
    expect(await warmed({ CASUAL_DEPTH: 'on' })).toEqual([['quickTimer'], []]);
  });

  it('never throws when the model fails or there is no agent yet', async () => {
    await expect(
      warmPromptCache(sessionWith(new FakeLLM('main', true)), { CASCADE_CACHE_WARM: 'on' }, 1000)
    ).resolves.toBeTypeOf('string');
    await expect(warmPromptCache({}, { CASCADE_CACHE_WARM: 'on' })).resolves.toBeNull();
    await expect(warmPromptCache(undefined, { CASCADE_CACHE_WARM: 'on' })).resolves.toBeNull();
  });
});

describe('a warm during a tool call (prod call 2026-10-17)', () => {
  const call = (callId: string) =>
    llm.FunctionCall.create({ callId, name: 'handoffToMaya', args: '{}' });
  const output = (callId: string) =>
    llm.FunctionCallOutput.create({ callId, name: 'handoffToMaya', output: '', isError: false });

  it('leaves out a tool call still waiting for its output, and keeps a finished one', async () => {
    const model = new FakeLLM('main');
    const sent: llm.ChatContext[] = [];
    const chat = model.chat.bind(model);
    model.chat = (opts) => {
      sent.push(opts.chatCtx);
      return chat(opts);
    };
    const session = sessionWith(model);
    session.currentAgent.chatCtx.insert([call('done'), output('done'), call('running')]);
    await warmPromptCache(session, { CASCADE_CACHE_WARM: 'on' });
    const kinds = (sent[0]?.items ?? []).map((i) => `${i.type}:${'callId' in i ? i.callId : ''}`);
    expect(kinds).toContain('function_call:done');
    expect(kinds).toContain('function_call_output:done');
    expect(kinds).not.toContain('function_call:running');
    // The call's own chat keeps the running call: its output comes when the tool returns.
    expect(
      session.currentAgent.chatCtx.items.some((i) => 'callId' in i && i.callId === 'running')
    ).toBe(true);
  });

  it('drops an output whose call is gone', () => {
    const chat = llm.ChatContext.empty();
    chat.insert(output('orphan'));
    expect(withPairedToolCalls(chat).items).toHaveLength(0);
  });
});

describe('CACHE_WARM_PRIMARY: the warm goes to the primary, not the hedge', () => {
  const on = { CASCADE_CACHE_WARM: 'on', CACHE_WARM_PRIMARY: 'on' };

  it("off: a slow primary's warm is raced by the backup, which wins and closes it", async () => {
    const primary = new FakeLLM('primary', false, 200);
    const backup = new FakeLLM('backup');
    const hedged = new HedgedLLM(primary, backup, 20);
    expect(modelsToWarm(hedged, { CASCADE_CACHE_WARM: 'on' })).toEqual([hedged]);
    await warmPromptCache(sessionWith(hedged), { CASCADE_CACHE_WARM: 'on' });
    expect(backup.requests).toHaveLength(1); // the backup answered the warm
    expect(primary.closed).toBeGreaterThan(0);
  });

  it('on: warms the primary directly, never the backup, even when slow', async () => {
    const primary = new FakeLLM('primary', false, 200);
    const backup = new FakeLLM('backup');
    const hedged = new HedgedLLM(primary, backup, 20);
    expect(modelsToWarm(hedged, on)).toEqual([primary]);
    await warmPromptCache(sessionWith(hedged), on);
    expect(primary.requests).toEqual([{ said: ['You are Ferni.', 'Hey.'], tools: ['quickTimer'] }]);
    expect(backup.requests).toHaveLength(0);
  });

  it("on: unwraps the fast lane's hedges to each one's primary", () => {
    const fast = new FakeLLM('fast');
    const primary = new FakeLLM('primary');
    const main = new HedgedLLM(primary, new FakeLLM('backup'), 1300);
    const lane = new FastLaneLLM(new HedgedLLM(fast, main, 400), main);
    expect(modelsToWarm(lane, on)).toEqual([fast, primary]);
    expect(modelsToWarm(lane, { CASCADE_CACHE_WARM: 'on' })).toEqual([lane.fast, main]);
  });
});
