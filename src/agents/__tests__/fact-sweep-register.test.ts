import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';

const logRecords = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../utils/safe-logger.js', () => {
  const rec =
    (level: string) =>
    (...args: unknown[]) => {
      logRecords.push({ level, args });
    };
  const logger = {
    debug: rec('debug'),
    info: rec('info'),
    warn: rec('warn'),
    error: rec('error'),
    child: () => logger,
  };
  return { createLogger: () => logger, getLogger: () => logger };
});

import { FACT_SWEEP_TASK, sweepAfterCall } from '../fact-sweep-register.js';
import { registeredAfterCallTasks } from '../../services/session/after-call-tasks.js';
import type { SweepStore } from '../../memory/dynamic/fact-sweep.js';
import { isForgotten } from '../../memory/domain/forgotten.js';
import { warmTemporalParser } from '../../understanding/temporal/resolve-time.js';
import { forgetCallerTimeZone } from '../../utils/caller-time-zone.js';

const ctx = {
  userId: 'u1',
  sessionId: 's1',
  startedAt: new Date('2026-01-05T18:00:00Z'),
  turns: [
    { role: 'user', content: 'Hey, could you call my brother?' },
    { role: 'assistant', content: 'Sure, what is his name?' },
    { role: 'user', content: 'His name is Pete.' },
  ],
};

function deps(env: Record<string, string>) {
  const prompts: string[] = [];
  const added: string[] = [];
  const store: SweepStore = {
    facts: async () => [],
    add: async (_u, docs) => (
      added.push(...docs.map((d) => String(d.data.entityName))),
      docs.length
    ),
  };
  const llm = async (p: string) => (
    prompts.push(p),
    '[{"entityName":"Pete","factType":"relationship","key":"relation to user","value":"brother","confidence":0.9}]'
  );
  return { prompts, added, run: { env, store, llm } };
}

describe('fact sweep after a call', () => {
  it('is registered as an after-call task (the agents import after-call-register)', async () => {
    await import('../after-call-register.js');
    expect(registeredAfterCallTasks()).toContain(FACT_SWEEP_TASK);
  });

  it("reads only the caller's lines and stores what it finds", async () => {
    const d = deps({ FACT_SWEEP: 'on' });
    expect(await sweepAfterCall(ctx, d.run)).toBe(1);
    expect(d.added).toEqual(['Pete']);
    expect(d.prompts[0]).toContain('- His name is Pete.');
    expect(d.prompts[0]).not.toContain('what is his name');
  });

  // FACT_SUBJECT_GUARD, through the real after-call entry point: the persona named its own
  // friends and the caller echoed the names. With the flag on the model sees who said what.
  const echoed = {
    ...ctx,
    turns: [
      { role: 'user', content: 'Who do you hang out with these days?' },
      { role: 'assistant', content: 'My buddies Theo and Max, we go way back.' },
      { role: 'system', content: 'Persona instructions never reach the sweep.' },
      { role: 'user', content: 'Theo and Max.' },
      { role: 'user', content: 'My brother Pete is visiting next week.' },
    ],
  };
  const found = JSON.stringify([
    {
      entityName: 'User',
      factType: 'relationship',
      key: 'friends',
      value: 'Theo and Max',
      confidence: 0.9,
    },
    {
      entityName: 'Theo',
      factType: 'relationship',
      key: 'friend of',
      value: 'User',
      confidence: 0.9,
    },
    {
      entityName: 'Pete',
      factType: 'event',
      key: 'visit',
      value: 'visiting next week',
      confidence: 0.9,
    },
  ]);

  it('with FACT_SUBJECT_GUARD on, the model reads both sides, tagged; nothing is dropped after it', async () => {
    const d = deps({ FACT_SWEEP: 'on', FACT_SUBJECT_GUARD: 'on' });
    d.run.llm = async (p: string) => (d.prompts.push(p), found);
    expect(await sweepAfterCall(echoed, d.run)).toBe(3);
    expect(d.added).toEqual(['User', 'Theo', 'Pete']);
    expect(d.prompts[0]).toContain('are about the AI friend, never the caller');
    expect(d.prompts[0]).toContain(
      'The call:\nCaller: Who do you hang out with these days?\nAI friend: My buddies Theo and Max, we go way back.\nCaller: Theo and Max.'
    );
    expect(d.prompts[0]).not.toContain('Persona instructions'); // only the two speakers
  });

  it('with FACT_SUBJECT_GUARD off, stores what the model found as on main', async () => {
    const d = deps({ FACT_SWEEP: 'on' });
    d.run.llm = async (p: string) => (d.prompts.push(p), found);
    expect(await sweepAfterCall(echoed, d.run)).toBe(3);
    expect(d.added).toEqual(['User', 'Theo', 'Pete']);
    expect(d.prompts[0]).not.toContain('about the AI friend, never the caller');
  });

  it('does nothing, with no model call, when the flag is off', async () => {
    const d = deps({});
    expect(await sweepAfterCall(ctx, d.run)).toBe(0);
    expect(d.prompts).toEqual([]);
  });
});

describe('fact sweep privacy, validity, and dual-write parity (IM-02)', () => {
  afterEach(() => {
    logRecords.length = 0;
    vi.unstubAllEnvs();
    forgetCallerTimeZone('s-validity', 'u-validity');
  });

  it('drops swept facts matching forgottenTopics before store.add and dualWrite, and logs zero PII', async () => {
    const storedDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
    const dualWritten: unknown[] = [];
    const store: SweepStore = {
      facts: async () => [
        { entityName: 'ExSpouse', key: 'lawyer', value: 'divorce mediation', forgotten: true },
      ],
      add: async (_u, docs) => {
        storedDocs.push(...docs);
        return docs.length;
      },
    };
    const prompts: string[] = [];
    const llm = async (p: string) => {
      prompts.push(p);
      return JSON.stringify([
        {
          entityName: 'User',
          factType: 'event',
          key: 'divorce_filing',
          value: 'Finalizing divorce paperwork next week',
          confidence: 0.9,
        },
        {
          entityName: 'Pete',
          factType: 'relationship',
          key: 'relation to user',
          value: 'brother',
          confidence: 0.9,
        },
      ]);
    };

    const added = await sweepAfterCall(ctx, {
      env: { FACT_SWEEP: 'on', FACTS_DUAL_WRITE: 'on', MEMORY_FACTS: 'on' },
      store,
      llm,
      forgotten: async () => (text) => isForgotten(text, ['divorce']),
      getDb: () => ({}) as unknown as Firestore,
      propose: async (_db, _u, proposal) => {
        dualWritten.push(proposal);
        return { ok: true, op: 'add', id: 'f_1' } as never;
      },
    });

    expect(added).toBe(1);
    expect(storedDocs.map((d) => d.data.entityName)).toEqual(['Pete']);
    expect(prompts[0]).not.toContain('divorce mediation'); // forgotten stored facts stay out of prompts
    expect(dualWritten).toHaveLength(1);
    expect(JSON.stringify(dualWritten)).toContain('brother');
    expect(JSON.stringify(dualWritten)).not.toContain('divorce');

    const serializedLogs = JSON.stringify(logRecords);
    expect(serializedLogs).not.toContain('divorce');
    expect(serializedLogs).not.toContain('ExSpouse');
    expect(serializedLogs).not.toContain('brother');
  });

  it('fails closed (0 LLM calls, 0 writes) when forgottenFilter returns null', async () => {
    const d = deps({ FACT_SWEEP: 'on' });
    const count = await sweepAfterCall(ctx, {
      ...d.run,
      forgotten: async () => null,
    });
    expect(count).toBe(0);
    expect(d.prompts).toEqual([]);
    expect(d.added).toEqual([]);
  });

  it('fails closed (0 LLM calls, 0 writes) when forgottenFilter throws, logging zero raw error PII', async () => {
    const d = deps({ FACT_SWEEP: 'on' });
    const count = await sweepAfterCall(ctx, {
      ...d.run,
      forgotten: async () => {
        throw new Error('SENSITIVE_FORGOTTEN_STORE_ERROR_PII');
      },
    });
    expect(count).toBe(0);
    expect(d.prompts).toEqual([]);
    expect(d.added).toEqual([]);
    expect(JSON.stringify(logRecords)).not.toContain('SENSITIVE_FORGOTTEN_STORE_ERROR_PII');
  });

  it('fails closed (0 writes) when the forgotten predicate throws during fact evaluation', async () => {
    const d = deps({ FACT_SWEEP: 'on' });
    const count = await sweepAfterCall(ctx, {
      ...d.run,
      forgotten: async () => () => {
        throw new Error('SENSITIVE_PREDICATE_THROW_PII');
      },
    });
    expect(count).toBe(0);
    expect(d.added).toEqual([]);
    expect(JSON.stringify(logRecords)).not.toContain('SENSITIVE_PREDICATE_THROW_PII');
  });

  it('attaches MEMORY_VALIDITY validAt/invalidAt fields when enabled', async () => {
    await warmTemporalParser();
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const written: Array<{ id: string; data: Record<string, unknown> }> = [];
    const store: SweepStore = {
      facts: async () => [],
      add: async (_u, docs) => {
        written.push(...docs);
        return docs.length;
      },
    };
    const llm = async () =>
      JSON.stringify([
        {
          entityName: 'User',
          factType: 'event',
          key: 'job_interview',
          value: 'Job interview at Larkspur Labs',
          confidence: 0.9,
          temporalContext: 'Thursday',
        },
      ]);

    const added = await sweepAfterCall(
      {
        userId: 'u-validity',
        sessionId: 's-validity',
        startedAt: new Date('2026-12-07T01:00:00Z'), // Monday in Asia/Tokyo
        timezone: 'Asia/Tokyo',
        turns: [{ role: 'user', content: 'I have a job interview at Larkspur Labs Thursday.' }],
      },
      {
        env: { FACT_SWEEP: 'on' },
        store,
        llm,
        forgotten: async () => () => false,
      }
    );

    expect(added).toBe(1);
    expect(written[0]?.data).toMatchObject({
      validAt: '2026-12-09T15:00:00.000Z',
      invalidAt: '2026-12-10T15:00:00.000Z',
    });
  });

  it('dual-writes only actually-created docs when store.addCreated skips existing ids', async () => {
    const proposedKeys: string[] = [];
    const store: SweepStore = {
      facts: async () => [],
      add: async () => 0,
      addCreated: async (_u, docs) => [docs[1]!.id], // simulate docs[0] already existing
    };
    const llm = async () =>
      JSON.stringify([
        {
          entityName: 'User',
          factType: 'attribute',
          key: 'city',
          value: 'Denver',
          confidence: 0.9,
        },
        {
          entityName: 'User',
          factType: 'attribute',
          key: 'employer',
          value: 'Larkspur Labs',
          confidence: 0.9,
        },
      ]);

    const added = await sweepAfterCall(ctx, {
      env: { FACT_SWEEP: 'on', FACTS_DUAL_WRITE: 'on', MEMORY_FACTS: 'on' },
      store,
      llm,
      forgotten: async () => () => false,
      getDb: () => ({}) as unknown as Firestore,
      propose: async (_db, _u, proposal) => {
        proposedKeys.push(`${proposal.attribute}:${proposal.value}`);
        return { ok: true, op: 'update', id: 'f_2' } as never;
      },
    });

    expect(added).toBe(1);
    expect(proposedKeys).toEqual(['employer:Larkspur Labs']);
  });
});
