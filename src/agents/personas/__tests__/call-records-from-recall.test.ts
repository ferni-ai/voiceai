/**
 * CALL_ASK_READS_RECORDS (#5573): recallFromMemory answering "did you call my mom?"
 * from the call records (tools/domains/memory/recall-call-records.ts) is a call
 * result to the narration guard, as callStatus's own answer is: a real call is
 * never denied. Only that header counts; a memory summary never backs a story.
 */
import { initializeLogger, llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CALL_RECORDS_HEADER } from '../../../tools/domains/telephony/index.js';
import { withActionClaimCheck } from '../action-claim-guard.js';

initializeLogger({ pretty: false, level: 'warn' });

const user = (content: string) => llm.ChatMessage.create({ role: 'user', content });
const recalled = (output: string) =>
  llm.FunctionCallOutput.create({ callId: 'r1', name: 'recallFromMemory', output, isError: false });
const streamOf = (...parts: string[]) =>
  new ReadableStream<llm.ChatChunk>({
    start(c) {
      for (const p of parts) c.enqueue({ id: 'r', delta: { role: 'assistant', content: p } });
      c.close();
    },
  });
async function reply(items: unknown[], words: string): Promise<string> {
  const tools = { functionTools: { recallFromMemory: {} } };
  const out = await withActionClaimCheck(streamOf(words), { items }, tools, undefined, {});
  let text = '';
  for await (const c of out as unknown as AsyncIterable<llm.ChatChunk>)
    text += c.delta?.content ?? '';
  return text;
}

const ANSWERED =
  "Ferni called Marisol yesterday in the afternoon, and they answered. Answer from this; don't offer a new call unless the caller asks for one.";
const WORDS = 'I did, yeah. She told me the lake trip is still on.';

afterEach(() => vi.unstubAllEnvs());

describe('a call-records answer from recallFromMemory', () => {
  it('on: backs the story of the call it reports', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'on');
    const items = [user('Did you call my mom?'), recalled(`${CALL_RECORDS_HEADER} ${ANSWERED}`)];
    expect(await reply(items, WORDS)).toBe(WORDS);
  });

  it('off: recallFromMemory output is never a call result, as before', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'off');
    const items = [user('Did you call my mom?'), recalled(`${CALL_RECORDS_HEADER} ${ANSWERED}`)];
    expect(await reply(items, WORDS)).not.toContain('lake trip');
  });

  it('on: a memory summary without the header never backs a story', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'on');
    const summary = `From our last conversation, I remember: they wanted a call to mom. ${ANSWERED}`;
    const items = [user('Did you call my mom?'), recalled(summary)];
    expect(await reply(items, WORDS)).not.toContain('lake trip');
  });
});
