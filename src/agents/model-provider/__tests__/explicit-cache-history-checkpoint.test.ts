/**
 * LLM_HISTORY_CHECKPOINT through the live cache wrapper (explicit-cache-llm.ts): on a long call
 * a hit attaches the history checkpoint instead of the prefix cache, and the request carries the
 * session context note then only the turns after the checkpoint. Off, the prefix cache and the
 * whole history are sent as before. Vertex is faked; the persona text is invented.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachExplicitContextCache } from '../explicit-cache-llm.js';
import { resetExplicitCacheRegistryForTests } from '../explicit-cache-registry.js';
import { dropHistoryCheckpoints, historyCheckpoints } from '../history-checkpoint.js';

interface Sent {
  chatCtx: llm.ChatContext;
  extraKwargs?: Record<string, unknown>;
}

class FakeLlm extends EventEmitter {
  readonly calls: Sent[] = [];
  chat(opts: Sent): { readonly id: number } {
    this.calls.push(opts);
    return { id: this.calls.length };
  }
}

const PROMPT = `${'You are a warm, grounded fixture companion. '.repeat(20)}

## Current Time
Today is 2026-12-12 10:00 AM.
Caller name: Sam Rivera.`;
const LONG = 'We talked through the allotment plan and every bed in it. '.repeat(140);

function longCall(exchanges: number): llm.ChatContext {
  const ctx = new llm.ChatContext();
  ctx.addMessage({ role: 'system', content: PROMPT });
  for (let i = 0; i < exchanges; i += 1) {
    ctx.addMessage({ role: 'user', content: `Turn ${i}. ${LONG}` });
    ctx.addMessage({ role: 'assistant', content: `Reply ${i}.` });
  }
  ctx.addMessage({ role: 'user', content: `Turn ${exchanges}, the newest.` });
  return ctx;
}

/** Lets the background checkpoint work (microtasks only) finish. */
const settle = async (ticks = 40): Promise<void> => {
  if (ticks <= 0) return;
  await Promise.resolve();
  await settle(ticks - 1);
};

const texts = (ctx: llm.ChatContext): string[] =>
  ctx.items.map((i) => (i.type === 'message' ? (i.textContent ?? '') : i.type));

async function runThreeTurns(
  env: Record<string, string>
): Promise<{ fake: FakeLlm; created: number }> {
  let created = 0;
  historyCheckpoints({
    create: async () => ({ name: `caches/history-${++created}` }),
    update: async () => ({}),
    remove: async () => ({}),
  });
  const fake = new FakeLlm();
  attachExplicitContextCache(fake, {
    model: 'gemini-fixture',
    location: 'global',
    env: { LLM_CONTEXT_CACHE: 'on', ...env },
    minStaticChars: 100,
    now: () => 1_000_000,
    createCache: async () => ({ name: 'caches/prefix', expireTimeMs: 10_000_000 }),
  });
  fake.chat({ chatCtx: longCall(3) }); // prefix cache made
  await settle();
  fake.chat({ chatCtx: longCall(4) }); // prefix hit; a checkpoint is made from it
  await settle();
  fake.chat({ chatCtx: longCall(5) });
  return { fake, created };
}

beforeEach(() => resetExplicitCacheRegistryForTests());
afterEach(async () => {
  resetExplicitCacheRegistryForTests();
  await dropHistoryCheckpoints();
});

describe('explicit cache with LLM_HISTORY_CHECKPOINT', () => {
  it('on: sends the checkpoint, the context note, then only the turns after it', async () => {
    const { fake, created } = await runThreeTurns({ LLM_HISTORY_CHECKPOINT: 'on' });
    expect(created).toBe(1);
    const third = fake.calls[2];
    expect(third?.extraKwargs?.cachedContent).toBe('caches/history-1');
    const sent = texts(third?.chatCtx ?? new llm.ChatContext());
    expect(sent[0]).toContain('[Current session context]');
    expect(sent[1]).toMatch(/^Turn 4\./); // the caller turn the checkpoint stops at
    expect(sent.some((t) => t.startsWith('Turn 3.'))).toBe(false);
    expect(sent.at(-1)).toBe('Turn 5, the newest.');
  });

  it('off: the prefix cache and the whole history, as before', async () => {
    const { fake, created } = await runThreeTurns({});
    expect(created).toBe(0);
    const third = fake.calls[2];
    expect(third?.extraKwargs?.cachedContent).toBe('caches/prefix');
    expect(
      texts(third?.chatCtx ?? new llm.ChatContext()).some((t) => t.startsWith('Turn 0.'))
    ).toBe(true);
  });
});
