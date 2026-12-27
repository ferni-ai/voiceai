/**
 * LEAD_IN_GATE through the real gatedReply: a reply the crisis gate guided comes out exactly as
 * with the flag off, while an ordinary one loses its repeated lead-in. All lines are fictional.
 */
import { ReadableStream } from 'node:stream/web';
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// eslint-disable-next-line no-restricted-imports -- state the real gate reads
import { resetCrisisClassifierCache } from '../../../services/safety/crisis-classifier.js';
// eslint-disable-next-line no-restricted-imports -- state the real gate reads
import { resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { gatedReply } from '../crisis-gate.js';

const BASE = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_CLASSIFIER_TIMEOUT_MS: '40',
};
const REPLY = 'Honestly, I am really glad you told me.';

/** What is spoken when the model says REPLY after a call that already used a lead-in. */
async function spoken(words: string, risk: string, flag: string): Promise<string> {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'user', content: 'hey' });
  ctx.addMessage({ role: 'assistant', content: 'Honestly, it was a lot.' });
  ctx.addMessage({ role: 'user', content: words });
  const model = async (): Promise<ReadableStream<string>> =>
    new ReadableStream<string>({
      start(c) {
        c.enqueue(REPLY);
        c.close();
      },
    });
  const opener = { wrap: (stream: ReadableStream<unknown>) => stream };
  const reply = await gatedReply(ctx, { userData: undefined }, model as never, opener as never, {
    env: { ...BASE, LEAD_IN_GATE: flag },
    generate: async () => `{"risk":"${risk}","subject":"self"}`,
  });
  let out = '';
  for await (const chunk of reply as ReadableStream<unknown>) {
    if (typeof chunk === 'string') out += chunk;
  }
  return out;
}

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42); // the same style picks every turn
});
afterEach(() => {
  vi.restoreAllMocks();
  resetCrisisCallRisk();
});

describe('LEAD_IN_GATE and the crisis gate', () => {
  it('a guided reply keeps every word', async () => {
    const said = 'i have a bottle of pills and i want to take them all';
    const on = await spoken(said, 'crisis', 'on');
    expect(on).toContain('Honestly, I am really glad');
    expect(on).toBe(await spoken(said, 'crisis', 'off'));
  });

  it('an ordinary reply loses the repeated lead-in', async () => {
    const said = 'what should I cook tonight?';
    expect(await spoken(said, 'none', 'off')).toContain(REPLY);
    expect(await spoken(said, 'none', 'on')).toContain('I am really glad you told me.');
    expect(await spoken(said, 'none', 'on')).not.toContain('Honestly');
  });
});
