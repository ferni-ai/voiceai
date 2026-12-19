import { EventEmitter } from 'node:events';

import type { Firestore } from '@google-cloud/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
  getLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { attachMicroCheckinHook } from '../../../agents/multi-agent/micro-checkin-hook.js';
import type { RecallAgent } from '../../../agents/multi-agent/recall-note.js';
import { noteCallerWords, resetMinorCare } from '../../../utils/minor-care.js';
import { flushBqEvents, setBqTransportForTests, type BqTable } from '../../analytics/bq-events.js';
import { recordLifeOutcomeAfterCall } from '../after-call-outcome.js';
import {
  markCheckinPrompted,
  takeCheckinSessionState,
  type CheckinState,
} from '../checkin-state-store.js';

function fakeFirestore() {
  const writes: Array<{ path: string; data: Record<string, unknown>; opts?: unknown }> = [];
  const docRef = (path: string) => ({
    path,
    set: vi.fn(async (data: Record<string, unknown>, opts?: unknown) => {
      writes.push({ path, data, opts });
    }),
    get: vi.fn(async () => ({ exists: false, data: () => undefined })),
    collection: (sub: string) => ({
      doc: (subId: string) => docRef(`${path}/${sub}/${subId}`),
    }),
  });
  const db = {
    collection: (col: string) => ({
      doc: (id: string) => docRef(`${col}/${id}`),
    }),
  } as unknown as Firestore;
  return { db, writes };
}

function fakeAgent(): { agent: RecallAgent; added: Array<{ content: string; id?: string }> } {
  const added: Array<{ content: string; id?: string }> = [];
  const agent: RecallAgent = {
    chatCtx: {
      copy: () => ({
        addMessage: (msg) => {
          added.push({ content: msg.content, id: msg.id });
        },
        items: [],
      }),
    },
    updateChatCtx: vi.fn(async () => undefined),
  };
  return { agent, added };
}

const ON_ENV = {
  LIFE_OUTCOME_LEDGER: 'on',
  BQ_EVENTS: 'on',
  LOG_HASH_SECRET: 'test-outcome-secret',
  DEPLOY_ENV: 'dev',
};

describe('recordLifeOutcomeAfterCall', () => {
  const bqRows: Array<{ table: BqTable; rows: Array<Record<string, unknown>> }> = [];

  beforeEach(() => {
    bqRows.length = 0;
    setBqTransportForTests(async (table, rows) => {
      bqRows.push({ table, rows });
    });
  });

  afterEach(async () => {
    await flushBqEvents();
    setBqTransportForTests(null);
    resetMinorCare();
    vi.unstubAllEnvs();
  });

  it('extracts two spoken 1-5 ratings (digits and words) after the assistant prompt', async () => {
    const { db, writes } = fakeFirestore();
    const now = new Date('2026-12-12T18:00:00.000Z');
    markCheckinPrompted('sess-parse', 3.0, now.getTime() - 60_000);

    await recordLifeOutcomeAfterCall(
      {
        userId: 'member_123',
        sessionId: 'sess-parse',
        startedAt: new Date(now.getTime() - 120_000),
        turns: [
          { role: 'user', content: 'I have 3 meetings today and 2 errands.' },
          {
            role: 'assistant',
            content:
              "Quick check-in if you're up for it: on a one-to-five scale, how steady and grounded has your week felt overall?",
          },
          { role: 'user', content: 'Probably a 4 out of 5.' },
          {
            role: 'assistant',
            content:
              'And one-to-five, how connected have you felt to the people in your real life lately?',
          },
          { role: 'user', content: 'I would say three.' },
        ],
      },
      {
        db,
        env: ON_ENV,
        crisisRisk: () => false,
        readState: async () => ({
          consented: true,
          lastCheckinAtMs: null,
          lastCallHadCheckin: false,
          priorCompositeBaseline: 3.0,
        }),
        persistState: async () => true,
        now: () => now,
      }
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]?.data).toMatchObject({ wellbeingScore: 4, socialVitalityScore: 3 });
  });

  it('records nothing when the caller declines or does not provide two 1-5 ratings', async () => {
    const { db, writes } = fakeFirestore();
    const persisted: Array<Record<string, unknown>> = [];
    markCheckinPrompted('sess-decline', 3.0);

    await recordLifeOutcomeAfterCall(
      {
        userId: 'member_123',
        sessionId: 'sess-decline',
        startedAt: new Date(),
        turns: [
          {
            role: 'assistant',
            content: 'Quick check-in: on a one-to-five scale, how steady has your week felt?',
          },
          { role: 'user', content: 'Honestly I need to run, maybe another time.' },
        ],
      },
      {
        db,
        env: ON_ENV,
        crisisRisk: () => false,
        readState: async () => ({
          consented: true,
          lastCheckinAtMs: null,
          lastCallHadCheckin: false,
          priorCompositeBaseline: 3.0,
        }),
        persistState: async (_uid, update) => {
          persisted.push(update);
          return true;
        },
      }
    );
    expect(writes).toHaveLength(0);
    expect(persisted).toEqual([
      { lastCheckinAtMs: null, lastCallHadCheckin: true, priorCompositeBaseline: 3.0 },
    ]);
  });

  it('records ledger entry, emits followthrough_outcomes BigQuery row, and persists cooldown state', async () => {
    const { db, writes } = fakeFirestore();
    const persisted: Array<{ userId: string; update: Record<string, unknown> }> = [];
    const now = new Date('2026-12-12T18:00:00.000Z');
    markCheckinPrompted('sess-happy', 3.0, now.getTime() - 60_000);

    await recordLifeOutcomeAfterCall(
      {
        userId: 'member_123',
        sessionId: 'sess-happy',
        startedAt: new Date(now.getTime() - 120_000),
        turns: [
          {
            role: 'assistant',
            content:
              'Quick check-in if you are up for it: on a one-to-five scale, how steady and grounded has your week felt?',
          },
          { role: 'user', content: 'A solid 4 for steadiness and 5 for feeling connected.' },
        ],
      },
      {
        db,
        env: ON_ENV,
        crisisRisk: () => false,
        readState: async () => ({
          consented: true,
          lastCheckinAtMs: null,
          lastCallHadCheckin: false,
          priorCompositeBaseline: 3.0,
        }),
        persistState: async (userId, update) => {
          persisted.push({ userId, update });
          return true;
        },
        now: () => now,
      }
    );
    await flushBqEvents();

    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toBe('bogle_users/member_123/life_outcomes/mc_sess-happy');
    expect(writes[0]?.data).toMatchObject({
      domain: 'wellbeing_checkin',
      source: 'micro_checkin',
      wellbeingScore: 4,
      socialVitalityScore: 5,
      baselineValue: 3,
      currentValue: 4.5,
      delta: 1.5,
    });

    expect(bqRows).toHaveLength(1);
    expect(bqRows[0]?.table).toBe('followthrough_outcomes');
    expect(bqRows[0]?.rows[0]).toMatchObject({
      env: 'dev',
      item_kind: 'wellbeing_checkin',
      outcome: 'improved',
      delay_hours: 720,
      surfaced_via: 'voice_micro_checkin',
    });
    expect(bqRows[0]?.rows[0]?.user_hash).toMatch(/^[a-f0-9]{32}$/);
    expect(bqRows[0]?.rows[0]?.item_hash).toMatch(/^[a-f0-9]{32}$/);

    expect(persisted).toEqual([
      {
        userId: 'member_123',
        update: {
          lastCheckinAtMs: now.getTime(),
          lastCallHadCheckin: true,
          priorCompositeBaseline: 4.5,
        },
      },
    ]);
  });

  it('fails closed when flag is off, user is unconsented, minor-held, or crisis occurred', async () => {
    const { db, writes } = fakeFirestore();
    const turns = [
      { role: 'assistant', content: 'Quick check-in on a one-to-five scale?' },
      { role: 'user', content: '4 and 4.' },
    ];
    const baseCtx = { userId: 'member_123', sessionId: 'sess-block', startedAt: new Date(), turns };

    // 1. Flag off
    markCheckinPrompted('sess-block', 3);
    await recordLifeOutcomeAfterCall(baseCtx, {
      db,
      env: { LIFE_OUTCOME_LEDGER: 'off' },
      crisisRisk: () => false,
      readState: async () => ({
        consented: true,
        lastCheckinAtMs: null,
        lastCallHadCheckin: false,
      }),
    });
    expect(writes).toHaveLength(0);

    // 2. Unconsented
    markCheckinPrompted('sess-block', 3);
    await recordLifeOutcomeAfterCall(baseCtx, {
      db,
      env: ON_ENV,
      crisisRisk: () => false,
      readState: async () => ({
        consented: false,
        lastCheckinAtMs: null,
        lastCallHadCheckin: false,
      }),
    });
    expect(writes).toHaveLength(0);

    // 3. Crisis flagged
    markCheckinPrompted('sess-block', 3);
    await recordLifeOutcomeAfterCall(baseCtx, {
      db,
      env: ON_ENV,
      crisisRisk: () => true,
      readState: async () => ({
        consented: true,
        lastCheckinAtMs: null,
        lastCallHadCheckin: false,
      }),
    });
    expect(writes).toHaveLength(0);

    // 4. Minor-care hold
    vi.stubEnv('MINOR_CARE', 'on');
    noteCallerWords('sess-block', "I'm 15 years old.", { userId: 'member_123' });
    markCheckinPrompted('sess-block', 3);
    await recordLifeOutcomeAfterCall(baseCtx, {
      db,
      env: { ...ON_ENV, MINOR_CARE: 'on' },
      crisisRisk: () => false,
      readState: async () => ({
        consented: true,
        lastCheckinAtMs: null,
        lastCallHadCheckin: false,
      }),
    });
    expect(writes).toHaveLength(0);
  });

  it('clears lastCallHadCheckin on a subsequent non-prompted call', async () => {
    const { db } = fakeFirestore();
    const persisted: Array<Record<string, unknown>> = [];
    await recordLifeOutcomeAfterCall(
      {
        userId: 'member_123',
        sessionId: 'sess-normal',
        startedAt: new Date(),
        turns: [{ role: 'user', content: 'Just checking in about my calendar.' }],
      },
      {
        db,
        env: ON_ENV,
        crisisRisk: () => false,
        readState: async () => ({
          consented: true,
          lastCheckinAtMs: 1_700_000_000_000,
          lastCallHadCheckin: true,
          priorCompositeBaseline: 3.5,
        }),
        persistState: async (_uid, update) => {
          persisted.push(update);
          return true;
        },
      }
    );
    expect(persisted).toEqual([
      {
        lastCheckinAtMs: 1_700_000_000_000,
        lastCallHadCheckin: false,
        priorCompositeBaseline: 3.5,
      },
    ]);
  });
});

describe('attachMicroCheckinHook', () => {
  afterEach(() => {
    takeCheckinSessionState('sess-hook');
    takeCheckinSessionState('sess-crisis');
  });

  it('injects guidance once after 2 final caller turns and marks the session prompted', async () => {
    const session = new EventEmitter();
    const { agent, added } = fakeAgent();
    const state: CheckinState = {
      consented: true,
      lastCheckinAtMs: null,
      lastCallHadCheckin: false,
      priorCompositeBaseline: 3.2,
    };
    const hook = attachMicroCheckinHook(session, agent, {
      userId: 'member_123',
      sessionId: 'sess-hook',
      env: ON_ENV,
      readState: async () => state,
      crisisRisk: () => false,
      isMinorHeld: () => false,
      nowMs: () => 1_750_000_000_000,
    });
    await hook.ready;

    // Interims do not advance the turn count
    session.emit('user_input_transcribed', { transcript: 'hey', isFinal: false });
    session.emit('user_input_transcribed', { transcript: 'hey there', isFinal: false });
    expect(added).toHaveLength(0);

    // Final turn 1 -> still too early
    session.emit('user_input_transcribed', {
      transcript: 'Hey Ferni, good morning.',
      isFinal: true,
    });
    expect(added).toHaveLength(0);

    // Final turn 2 -> schedules check-in once
    session.emit('user_input_transcribed', {
      transcript: 'Work has been pretty smooth this week.',
      isFinal: true,
    });
    expect(added).toHaveLength(1);
    expect(added[0]?.content).toContain('one-to-five scale');
    expect(takeCheckinSessionState('sess-hook')).toEqual({
      promptedAtMs: 1_750_000_000_000,
      priorCompositeBaseline: 3.2,
    });

    // Final turn 3 -> never re-prompts in the same call
    session.emit('user_input_transcribed', { transcript: 'Thanks for asking.', isFinal: true });
    expect(added).toHaveLength(1);
    hook.detach();
  });

  it('suppresses prompt when crisis or back-to-back call is active', async () => {
    const session = new EventEmitter();
    const { agent, added } = fakeAgent();
    const hook = attachMicroCheckinHook(session, agent, {
      userId: 'member_123',
      sessionId: 'sess-crisis',
      env: ON_ENV,
      readState: async () => ({
        consented: true,
        lastCheckinAtMs: null,
        lastCallHadCheckin: false,
      }),
      crisisRisk: () => true,
      isMinorHeld: () => false,
      nowMs: () => 1_750_000_000_000,
    });
    await hook.ready;

    session.emit('user_input_transcribed', { transcript: 'Turn one', isFinal: true });
    session.emit('user_input_transcribed', { transcript: 'Turn two', isFinal: true });
    expect(added).toHaveLength(0);
    expect(takeCheckinSessionState('sess-crisis')).toBeNull();
    hook.detach();
  });

  it('does not double-prompt across persona handoff and fails closed with zero I/O when flag is off or sessionId is empty', async () => {
    const session = new EventEmitter();
    const { agent, added } = fakeAgent();
    const readState = vi.fn(async () => ({
      consented: true,
      lastCheckinAtMs: null,
      lastCallHadCheckin: false,
    }));

    // Flag off: zero reads, zero listeners
    const offHook = attachMicroCheckinHook(session, agent, {
      userId: 'member_123',
      sessionId: 'sess-off',
      env: { LIFE_OUTCOME_LEDGER: 'off' },
      readState,
    });
    await offHook.ready;
    expect(readState).not.toHaveBeenCalled();

    // Empty sessionId: zero reads
    const emptyHook = attachMicroCheckinHook(session, agent, {
      userId: 'member_123',
      sessionId: '',
      env: ON_ENV,
      readState,
    });
    await emptyHook.ready;
    expect(readState).not.toHaveBeenCalled();

    // Already prompted on persona 1 -> persona 2 handoff skips prefetch & prompting
    markCheckinPrompted('sess-handoff', 3.0);
    const handoffHook = attachMicroCheckinHook(session, agent, {
      userId: 'member_123',
      sessionId: 'sess-handoff',
      env: ON_ENV,
      readState,
      crisisRisk: () => false,
      isMinorHeld: () => false,
    });
    await handoffHook.ready;
    session.emit('user_input_transcribed', { transcript: 'Turn 1', isFinal: true });
    session.emit('user_input_transcribed', { transcript: 'Turn 2', isFinal: true });
    expect(readState).not.toHaveBeenCalled();
    expect(added).toHaveLength(0);
    takeCheckinSessionState('sess-handoff');
  });

  it('ignores non-asked calls, scale echoes, decimals, and unit phrases without fabricating ratings', async () => {
    const { db, writes } = fakeFirestore();
    const readState = vi.fn(async () => ({
      consented: true,
      lastCheckinAtMs: null,
      lastCallHadCheckin: false,
    }));
    const persisted: Array<Record<string, unknown>> = [];

    // 1. Flag off -> zero Firestore/readState I/O
    await recordLifeOutcomeAfterCall(
      { userId: 'member_123', sessionId: 'sess-flag-off', startedAt: new Date(), turns: [] },
      { db, env: { LIFE_OUTCOME_LEDGER: 'off' }, readState }
    );
    expect(readState).not.toHaveBeenCalled();

    // 2. Prompted in hook, but LLM obeyed "skip if busy" and never asked -> no write, no lastCallHadCheckin flip
    markCheckinPrompted('sess-not-asked', 3.0);
    await recordLifeOutcomeAfterCall(
      {
        userId: 'member_123',
        sessionId: 'sess-not-asked',
        startedAt: new Date(),
        turns: [{ role: 'user', content: 'Hold on one second, call me back in five minutes.' }],
      },
      {
        db,
        env: ON_ENV,
        crisisRisk: () => false,
        readState,
        persistState: async (_uid, u) => {
          persisted.push(u);
          return true;
        },
      }
    );
    expect(writes).toHaveLength(0);
    expect(persisted).toHaveLength(0);

    // 3. "one-to-five", "4 / 5", "four out of five", and decimal "3.5" must NOT fabricate Q2
    markCheckinPrompted('sess-scale-echo', 3.0);
    await recordLifeOutcomeAfterCall(
      {
        userId: 'member_123',
        sessionId: 'sess-scale-echo',
        startedAt: new Date(),
        turns: [
          {
            role: 'assistant',
            content: 'Quick check-in: on a one-to-five scale, how steady has your week felt?',
          },
          { role: 'user', content: 'On a one-to-five scale, 4 / 5, maybe 3.5.' },
          { role: 'user', content: 'Actually make that 3.' },
        ],
      },
      {
        db,
        env: ON_ENV,
        crisisRisk: () => false,
        readState,
        persistState: async () => true,
      }
    );
    expect(writes).toHaveLength(0);
  });
});
