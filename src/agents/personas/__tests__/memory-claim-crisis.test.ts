/**
 * The memory claim guard as every reply meets it: through withActionClaimCheck
 * (action-claim-guard.ts), last, after the caller voice guard. Verifier review of
 * #6400 (Dec 28): a cut ended the reply, so on a crisis-guided turn the 988 line
 * after an invented memory was lost. On a call with crisis risk the reply now goes
 * on. Fictional caller and facts only.
 */
import { initializeLogger, llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it } from 'vitest';

import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { withActionClaimCheck } from '../action-claim-guard.js';

initializeLogger({ pretty: false, level: 'warn' });

const ON = { MEMORY_SPEECH_GROUNDED: 'on' };
const SESSION = 's-fictional-crisis-1';
const CALLER = { personaId: 'ferni', userId: 'u-fictional-1', services: { sessionId: SESSION } };

const user = (content: string) => llm.ChatMessage.create({ role: 'user', content });
const system = (content: string) => llm.ChatMessage.create({ role: 'system', content });
// The record names Marcus; the model's reply says Markus, a memory nobody gave it.
const CTX = {
  items: [
    system('You are Ferni.\nRecalled: brother Marcus, lives nearby.'),
    user("I can't do this anymore. My brother has been worried about me."),
  ],
};
const INVENTED = 'You told me Markus has the pills.';
const HELP = 'Please call or text 988 right now, they are there all night.';

const streamOf = (...parts: string[]) =>
  new ReadableStream<llm.ChatChunk>({
    start(c) {
      for (const p of parts) c.enqueue({ id: 'r', delta: { role: 'assistant', content: p } });
      c.close();
    },
  });

async function said(env: Record<string, string>, ...parts: string[]): Promise<string> {
  const out = await withActionClaimCheck(streamOf(...parts), CTX, {}, CALLER, env);
  let text = '';
  for await (const c of out as unknown as AsyncIterable<llm.ChatChunk>) {
    text += c.delta?.content ?? '';
  }
  return text;
}

afterEach(() => {
  resetCrisisCallRisk();
});

describe('withActionClaimCheck runs the memory claim guard', () => {
  it('cuts an invented memory with the flag on, and leaves it with the flag off', async () => {
    const on = await said(ON, `${INVENTED} `, 'How are you holding up?');
    expect(on).not.toContain('You told me Markus');
    expect(on).toMatch(/I might be mixing that up/);
    expect(await said({}, `${INVENTED} `, 'How are you holding up?')).toContain(INVENTED);
  });
});

describe('on a call with crisis risk, a cut never ends the reply', () => {
  it('keeps the 988 line after the invented memory', async () => {
    noteCrisisRisk(SESSION);
    const text = await said(ON, `${INVENTED} `, HELP);
    expect(text).not.toContain('You told me Markus');
    expect(text).toMatch(/I might be mixing that up\. Please call or text 988/);
  });

  it('still drops a later sentence built on the cut memory', async () => {
    noteCrisisRisk(SESSION);
    const text = await said(ON, `${INVENTED} `, 'Markus sounds scared too. ', HELP);
    expect(text).not.toMatch(/Markus sounds scared/);
    expect(text).toContain('988');
  });

  it('keeps a crisis line that names the cut person, or the cut number', async () => {
    noteCrisisRisk(SESSION);
    const help = 'Please call 988, or ask Markus to stay with you until they answer.';
    const named = await said(ON, `${INVENTED} `, help);
    expect(named).not.toContain('You told me Markus has');
    expect(named).toContain(help);
    const pills = await said(
      ON,
      'You told me you took 30 pills. ',
      '30 pills is an emergency, call 911 now.'
    );
    expect(pills).not.toContain('You told me you took');
    expect(pills).toContain('30 pills is an emergency, call 911 now.');
  });

  it('keeps a crisis line that is itself an ungrounded memory claim', async () => {
    noteCrisisRisk(SESSION);
    const line = 'You told me Markus has the pills, so please call 988 right now.';
    expect(await said(ON, line)).toBe(line);
  });

  it('ends the reply at the cut on a call with no crisis risk, as before', async () => {
    const text = await said(ON, `${INVENTED} `, 'Markus sounds scared too.');
    expect(text).toMatch(/I might be mixing that up/);
    expect(text).not.toContain('scared');
  });
});
