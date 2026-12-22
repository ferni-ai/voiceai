/**
 * TOOLS_CALLED_STAY: a topic tool offered for one turn and called stays on the agent, so its
 * call and output stay in the chat history.
 *
 * Dev nightly recall 2026-12-15 (PERSONA_TOOLSETS on): callStatus, offered for one turn, read
 * the caller's calls, reminder and email; from the next turn the prompt held none of it, since
 * LiveKit's Agent.updateChatCtx drops the history of tools the agent lacks, and Ferni then
 * denied the email and the reminder. The call is built as in production (first-agent-call.ts).
 */
import { llm, voice } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { calledToolsListener, rememberOfferedTools } from '../called-tools-stay.js';
import { startCall, turn } from './first-agent-call.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

const tool = (name: string) =>
  llm.tool({ description: name, parameters: z.object({}), execute: async () => name });

/** A turn where the model called callStatus, then the caller's next words. */
function historyWithCallStatus(): llm.ChatContext {
  const chat = llm.ChatContext.empty();
  chat.addMessage({ role: 'user', content: 'Did you get hold of my brother?' });
  chat.insert([
    llm.FunctionCall.create({ callId: 'c1', name: 'callStatus', args: '{}' }),
    llm.FunctionCallOutput.create({
      callId: 'c1',
      name: 'callStatus',
      output: 'Calls: brother, 2 days ago, reached. Emails: a summary, yesterday.',
      isError: false,
    }),
  ]);
  chat.addMessage({ role: 'assistant', content: 'Yes, I reached him two days ago.' });
  chat.addMessage({ role: 'user', content: 'And the email you sent me yesterday?' });
  return chat;
}

/** The function_tools_executed listener, fired for these tool names on this agent's call. */
async function executed(agent: voice.Agent, names: string[]): Promise<void> {
  calledToolsListener({ currentAgent: agent })({ functionCalls: names.map((name) => ({ name })) });
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

const toolHistory = (agent: voice.Agent) =>
  agent.chatCtx.items.filter(
    (i) => i.type === 'function_call' || i.type === 'function_call_output'
  );

describe('TOOLS_CALLED_STAY', () => {
  it('the SDK drops a called tool from the history once the agent lacks it', async () => {
    const agent = new voice.Agent({
      instructions: 'test',
      tools: { searchWeb: tool('searchWeb') },
    });
    await agent.updateChatCtx(historyWithCallStatus());
    expect(toolHistory(agent)).toEqual([]);
  });

  it('on: the agent keeps the offered tool it called, and its history survives', async () => {
    vi.stubEnv('TOOLS_CALLED_STAY', 'on');
    const agent = new voice.Agent({
      instructions: 'test',
      tools: { searchWeb: tool('searchWeb') },
    });
    rememberOfferedTools(agent, [
      ['callStatus', tool('callStatus')],
      ['callOnBehalf', tool('callOnBehalf')],
    ]);

    await executed(agent, ['callStatus']);
    await agent.updateChatCtx(historyWithCallStatus());

    expect(Object.keys(agent.toolCtx.functionTools).sort()).toEqual(['callStatus', 'searchWeb']);
    expect(toolHistory(agent).map((i) => i.type)).toEqual([
      'function_call',
      'function_call_output',
    ]);
  });

  it('off: nothing is kept, as before', async () => {
    const agent = new voice.Agent({
      instructions: 'test',
      tools: { searchWeb: tool('searchWeb') },
    });
    rememberOfferedTools(agent, [['callStatus', tool('callStatus')]]);
    await executed(agent, ['callStatus']);
    expect(Object.keys(agent.toolCtx.functionTools)).toEqual(['searchWeb']);
  });

  it('on: a same-turn tool the model called joins the agent through the call wiring', async () => {
    vi.stubEnv('TOOLS_SAME_TURN', 'on');
    vi.stubEnv('TOOLS_CALLED_STAY', 'on');
    const call = await startCall('called-tools-stay');
    const t = await turn(call, 'Find me a coffee shop nearby.');
    expect(t.reply).toContain('searchLocalBusinesses');
    expect(t.agent).not.toContain('searchLocalBusinesses');

    const onExecuted = call.session.on.mock.calls.find(
      ([event]) => event === 'function_tools_executed'
    )?.[1] as ((ev: unknown) => void) | undefined;
    expect(onExecuted).toBeTypeOf('function');
    Object.assign(call.session, { currentAgent: call.agent });
    onExecuted?.({ functionCalls: [{ name: 'searchLocalBusinesses' }] });
    await vi.waitFor(() =>
      expect(Object.keys(call.agent.toolCtx.functionTools)).toContain('searchLocalBusinesses')
    );
    // Offered and not called: left to the turn that asks for it.
    expect(Object.keys(call.agent.toolCtx.functionTools)).not.toContain('findRestaurants');
  }, 120_000);
});
