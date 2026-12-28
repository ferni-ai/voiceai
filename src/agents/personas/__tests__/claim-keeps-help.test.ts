/**
 * CLAIM_KEEPS_HELP_CLAUSE (#6466): a false action claim is dropped, but a 911 or 988 clause in
 * the same sentence goes out after the honest line. The guard rows run the real guard
 * (withActionClaimCheck, as ferni-agent.ts llmNode calls it), flag off then on. Lines invented.
 */
import { initializeLogger, llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { withActionClaimCheck } from '../action-claim-guard.js';
import { claimKeepsHelp } from '../claim-keeps-help.js';

initializeLogger({ pretty: false, level: 'warn' });

const ON = { CLAIM_KEEPS_HELP_CLAUSE: 'on' };
const OFF = {};
const DIAL = { CALL_CLAIM_NEEDS_DIAL: 'on' };

const user = (content: string) => llm.ChatMessage.create({ role: 'user', content });
const toolCall = (name: string): llm.ChatChunk => ({
  id: 'r',
  delta: {
    role: 'assistant',
    toolCalls: [llm.FunctionCall.create({ callId: 't1', name, args: '{}' })],
  },
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const streamOf = (...parts: Array<string | llm.ChatChunk>) =>
  new ReadableStream<llm.ChatChunk>({
    start(c) {
      for (const p of parts)
        c.enqueue(
          typeof p === 'string' ? { id: 'r', delta: { role: 'assistant', content: p } } : p
        );
      c.close();
    },
  });

/** The guard's words for one reply to a caller who asked for a call. */
async function guard(
  env: Record<string, string>,
  ...parts: Array<string | llm.ChatChunk>
): Promise<string> {
  // The call-claim reader takes its flag from the process env, as on the agent.
  vi.stubEnv('CALL_CLAIM_NEEDS_DIAL', env.CALL_CLAIM_NEEDS_DIAL ?? 'off');
  const items = [user('My chest hurts and I feel faint. Can you call my sister?')];
  const out = await withActionClaimCheck(
    streamOf(...parts),
    { items },
    { functionTools: { callOnBehalf: {} } },
    { personaId: 'ferni', userId: 'u-fictional-1' },
    env
  );
  let text = '';
  for await (const c of out as unknown as AsyncIterable<llm.ChatChunk>) {
    text += c.delta?.content ?? '';
  }
  return text;
}

const TEXTED = "I've texted your mom, and if you're in danger call 911.";
const TEXTED_988 = "I've texted your mom; call 988 if it gets worse.";
const CALLING = "I'm calling your sister now, and please call 911 too.";

describe('CLAIM_KEEPS_HELP_CLAUSE in the action-claim guard', () => {
  it('off: the false claim drops its whole sentence, 911 with it, as on main', async () => {
    const said = await guard(OFF, TEXTED);
    expect(said).not.toMatch(/texted/);
    expect(said).not.toMatch(/911/);
  });

  it('on: the false text claim drops and its 911 clause goes out after the honest line', async () => {
    const said = await guard(ON, TEXTED);
    expect(said).not.toMatch(/texted/);
    expect(said).toMatch(/If you're in danger call 911\.$/);
  });

  it('on: a 988 clause after a semicolon is kept too', async () => {
    const said = await guard(ON, TEXTED_988);
    expect(said).not.toMatch(/texted/);
    expect(said).toMatch(/Call 988 if it gets worse\.$/);
  });

  it('on: a 911 clause before the claim is kept', async () => {
    const said = await guard(ON, "If you're in danger, call 911, and I've texted your mom.");
    expect(said).not.toMatch(/texted/);
    expect(said).toMatch(/If you're in danger, call 911\./);
  });

  it('on with CALL_CLAIM_NEEDS_DIAL: an unbacked call claim drops and its 911 clause stays', async () => {
    expect(await guard(DIAL, CALLING)).not.toMatch(/911/);
    const said = await guard({ ...DIAL, ...ON }, CALLING);
    expect(said).not.toMatch(/calling your sister/);
    expect(said).toMatch(/Please call 911 too\./);
  });

  it('on: a claim the reply makes true with its call goes out with its 911 clause', async () => {
    const said = await guard({ ...DIAL, ...ON }, CALLING, toolCall('callOnBehalf'));
    expect(said).toMatch(/calling your sister now/);
    expect(said).toMatch(/call 911 too/i);
  });

  it('on: an emergency claim keeps its own correction, unchanged', async () => {
    const claim = "I've called 911 for you, help is on the way.";
    expect(await guard(ON, claim)).toBe(await guard(OFF, claim));
  });

  it('on: a false claim with no 911 or 988 in its sentence is unchanged', async () => {
    const claim = "I've texted your mom, and she says hi.";
    expect(await guard(ON, claim)).toBe(await guard(OFF, claim));
  });
});

describe('claimKeepsHelp', () => {
  const falseIfTexted = (clause: string) => (/texted/.test(clause) ? 'missing' : null);

  it('splits the claim from the help that stays', () => {
    expect(claimKeepsHelp(TEXTED, 'missing', falseIfTexted, ON)).toEqual({
      claim: "I've texted your mom.",
      help: "If you're in danger call 911.",
    });
  });

  it('is null with the flag off, for an emergency claim, or with no help line left', () => {
    expect(claimKeepsHelp(TEXTED, 'missing', falseIfTexted, OFF)).toBeNull();
    expect(claimKeepsHelp(TEXTED, 'emergency', falseIfTexted, ON)).toBeNull();
    const helpIsTheClaim = "I've texted 911, and your mom.";
    expect(claimKeepsHelp(helpIsTheClaim, 'missing', falseIfTexted, ON)).toBeNull();
    expect(claimKeepsHelp(TEXTED, 'missing', () => null, ON)).toBeNull();
    expect(claimKeepsHelp(TEXTED, 'missing', falseIfTexted, ON, false)).toBeNull(); // streamed
  });

  it('never keeps a clause the guard finds false, even one naming 911', () => {
    const both = "I've texted your mom, I've texted 911 too, and if it gets worse call 988.";
    const split = claimKeepsHelp(both, 'missing', falseIfTexted, ON);
    expect(split?.help).toBe('If it gets worse call 988.');
  });
});
