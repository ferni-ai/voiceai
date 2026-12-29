/**
 * LLM_HISTORY_CHECKPOINT: a long call's history is cached once it is big enough, used on later
 * turns from the caller turn it stops at, renewed at most every 3 caller turns, dropped when the
 * covered history changes, and deleted at call end. Vertex is faked; texts are invented.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dropHistoryCheckpoints,
  historyCheckpointOn,
  historyCheckpoints,
  type CheckpointBase,
  type CheckpointVertex,
} from '../history-checkpoint.js';

const BASE: CheckpointBase = {
  model: 'gemini-fixture',
  location: 'us-fixture',
  staticPrefix: 'You are a fixture persona.',
  canonicalTools: [],
  prefixKey: 'prefix-a',
};
const LONG = 'The garden plan has tomatoes, beans and a lot of careful notes. '.repeat(120);

function fakeVertex() {
  const created: Array<{
    contents: Array<{ role: string; parts: unknown }>;
    systemInstruction: string;
  }> = [];
  const removed: string[] = [];
  const vertex: CheckpointVertex = {
    create: vi.fn(async (input) => {
      created.push(input);
      return { name: `caches/fixture-${created.length}` };
    }),
    update: vi.fn(async () => ({})),
    remove: vi.fn(async ({ name }) => {
      removed.push(name);
      return {};
    }),
  };
  return { vertex, created, removed };
}

/** A call: the system prompt, then `turns` exchanges, ending on a new caller turn. */
function call(turns: number, text = LONG): llm.ChatContext {
  const ctx = new llm.ChatContext();
  ctx.addMessage({ role: 'system', content: 'You are a fixture persona.' });
  for (let i = 0; i < turns; i += 1) {
    ctx.addMessage({ role: 'user', content: `Turn ${i}. ${text}` });
    ctx.addMessage({ role: 'assistant', content: `Reply ${i}.` });
  }
  ctx.addMessage({ role: 'user', content: 'And what about the beans?' });
  return ctx;
}

/** Lets the background checkpoint work (microtasks only) finish. */
const settle = async (ticks = 40): Promise<void> => {
  if (ticks <= 0) return;
  await Promise.resolve();
  await settle(ticks - 1);
};

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await dropHistoryCheckpoints();
});

describe('history checkpoint', () => {
  it('is off by default and off with more than one call per worker', () => {
    expect(historyCheckpointOn({})).toBe(false);
    expect(historyCheckpointOn({ LLM_HISTORY_CHECKPOINT: 'on' })).toBe(true);
    expect(
      historyCheckpointOn({ LLM_HISTORY_CHECKPOINT: 'on', AGENT_MAX_JOBS_PER_WORKER: '2' })
    ).toBe(false);
  });

  it('caches nothing while the history is short', async () => {
    const { vertex, created } = fakeVertex();
    const cps = historyCheckpoints(vertex);
    expect(cps.pick(call(2, 'Short.'), 1, BASE)).toBeNull();
    await settle();
    expect(created).toHaveLength(0);
  });

  it('caches the history up to the latest caller turn, then uses it from there', async () => {
    const { vertex, created } = fakeVertex();
    const cps = historyCheckpoints(vertex);
    const first = call(3);
    expect(cps.pick(first, 1, BASE)).toBeNull(); // made in the background, used next turn
    await settle();
    expect(created).toHaveLength(1);
    expect(created[0]?.systemInstruction).toBe(BASE.staticPrefix);
    const cachedText = JSON.stringify(created[0]?.contents);
    expect(cachedText).toContain('Turn 2.');
    expect(cachedText).not.toContain('what about the beans');

    const next = call(3);
    next.addMessage({ role: 'assistant', content: 'The beans are fine.' });
    next.addMessage({ role: 'user', content: 'Good, and the tomatoes?' });
    expect(cps.pick(next, 1, BASE)).toEqual({ name: 'caches/fixture-1', tailFrom: 7 });
  });

  it('is not used once a covered turn changes, or with another prefix', async () => {
    const { vertex } = fakeVertex();
    const cps = historyCheckpoints(vertex);
    cps.pick(call(3), 1, BASE);
    await settle();
    expect(cps.pick(call(3), 1, { ...BASE, prefixKey: 'prefix-b' })).toBeNull();
    expect(cps.pick(call(3, `${LONG} edited`), 1, BASE)).toBeNull();
  });

  it('renews at most every 3 caller turns, and deletes the one it replaces', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { vertex, created, removed } = fakeVertex();
    const cps = historyCheckpoints(vertex);
    cps.pick(call(3), 1, BASE);
    await settle();
    cps.pick(call(5), 1, BASE); // two caller turns since: keep the first
    await settle();
    expect(created).toHaveLength(1);
    cps.pick(call(6), 1, BASE); // three: renew
    await settle();
    expect(created).toHaveLength(2);
    expect(removed).toEqual([]);
    vi.advanceTimersByTime(61_000);
    await settle();
    expect(removed).toEqual(['caches/fixture-1']);
  });

  it('deletes every checkpoint at call end', async () => {
    const { vertex, removed } = fakeVertex();
    historyCheckpoints(vertex).pick(call(3), 1, BASE);
    await settle();
    expect(await dropHistoryCheckpoints()).toBe(1);
    expect(removed).toEqual(['caches/fixture-1']);
    expect(await dropHistoryCheckpoints()).toBe(0);
  });
});
