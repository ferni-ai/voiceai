/**
 * Recall notes through the real gate: a real ChatContext the recall hook's notes go into (as
 * agent-setup's listener sends them), and the real gatedReply asked over it, with a model stub
 * that records every request. Shared by the crisis recall rows.
 */
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import type { MemoryRecall } from '../../multi-agent/memory-recall-hook.js';
import { RECALL_NOTE_ID_PREFIX } from '../../multi-agent/turn-context-header.js';
import { sendRecall } from '../context-packet/turn-packet.js';
import { gatedReply } from '../crisis-gate.js';

/** The agent's chat and the recall notes in it. */
export interface RecallChat {
  agent: { chatCtx: llm.ChatContext; updateChatCtx: (ctx: unknown) => Promise<void> };
  recallItems: () => llm.ChatMessage[];
}

/** The agent's chat: a real ChatContext, replaced by updateChatCtx as LiveKit does. */
export function chat(): RecallChat {
  const agent = {
    chatCtx: llm.ChatContext.empty(),
    updateChatCtx: (ctx: unknown): Promise<void> => {
      agent.chatCtx = ctx as llm.ChatContext;
      return Promise.resolve();
    },
  };
  const recallItems = (): llm.ChatMessage[] =>
    agent.chatCtx.items.filter((i) => i.id.startsWith(RECALL_NOTE_ID_PREFIX)) as llm.ChatMessage[];
  return { agent, recallItems };
}

/** A final transcript as agent-setup's listener handles it. Returns what the hook offered. */
export function hear(recall: MemoryRecall, c: RecallChat, said: string): string | null {
  const note = recall.noteFor(said, { final: true });
  sendRecall(c.agent as never, {}, recall, note, said);
  recall.newTurn();
  return note;
}

/** Ask the real gate about `said` over the chat as it stands; the text of every request it sent. */
export async function ask(
  c: { agent: { chatCtx: llm.ChatContext } },
  sessionId: string,
  said: string,
  env: object
): Promise<string[]> {
  const request = c.agent.chatCtx.copy();
  request.addMessage({ role: 'user', content: said });
  const sent: string[] = [];
  const model = (ctx: llm.ChatContext): Promise<ReadableStream<unknown>> => {
    sent.push(ctx.items.map((i) => (i as llm.ChatMessage).textContent ?? '').join('\n'));
    const stream = new ReadableStream<unknown>({
      start(controller) {
        controller.enqueue('Sounds good.');
        controller.close();
      },
    });
    return Promise.resolve(stream);
  };
  const session = { userData: { services: { sessionId } } };
  const opener = { wrap: (s: unknown): unknown => s };
  const reply = await gatedReply(request, session, model as never, opener as never, {
    env: env as never,
  });
  if (reply) for await (const chunk of reply as unknown as AsyncIterable<unknown>) void chunk;
  return sent;
}
