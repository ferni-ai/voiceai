import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it } from 'vitest';
import { flushBqEvents, setBqTransportForTests } from '../../../services/analytics/bq-events.js';
import { emitLiveTurnEval } from '../live-turn-eval-flywheel.js';
import type { TurnReceipt } from '../turn-receipt.js';
import { withTurnMetricsBq } from '../turn-receipt-bq.js';
import { attachTurnReceipts } from '../turn-receipt-session.js';

function makeReceipt(overrides: Partial<TurnReceipt> = {}): TurnReceipt {
  return {
    event: 'TURN_RECEIPT',
    v: 1,
    sessionId: 'sess-flywheel-42',
    turn: 3,
    personaId: 'ferni',
    userKind: 'owner',
    endedBy: 'listening',
    timing: {
      eouDelayMs: 180,
      transcriptionDelayMs: 95,
      llmTtftMs: 310,
      ttsTtfbMs: 140,
      firstAudioMs: 680,
      commitToAudioMs: 520,
    },
    tokens: {
      prompt: 1000,
      promptCached: 880,
      completion: 64,
      model: 'gemini-2.5-flash',
    },
    explicitCache: null,
    prompt: {
      requests: 1,
      estimate: 'chars/4',
      totalTokensEst: 980,
      sections: [],
      lane: { lane: 'fast', reason: 'short' },
      laneShadow: null,
    },
    director: { offered: 0, kept: 0, droppedIdx: [] },
    tools: {
      offered: 4,
      schemaChars: null,
      retrieval: 'static',
      called: [],
      errors: 0,
      handoff: { attempted: false, tool: null, result: null },
    },
    reply: {
      messages: 1,
      chars: 140,
      sentences: 2,
      interrupted: false,
      repeatsPrevious: false,
      heardMs: 2100,
      ttsCancelled: false,
      unrecorded: false,
    },
    preemptive: 'none',
    preemptiveCause: null,
    latencyArm: 'treatment',
    pauseHoldMs: 0,
    callerPath: 'web',
    turnDetection: 'multilingual',
    interruptionMode: 'vad',
    bargeInSource: null,
    audio: { firstAnyAudioMs: 680, holds: {} },
    commit: 'ae2ffd8',
    flags: { LIVE_TURN_EVAL_FLYWHEEL: 'on' },
    ...overrides,
  } as unknown as TurnReceipt;
}

describe('live-turn-eval-flywheel', () => {
  afterEach(async () => {
    await flushBqEvents();
    setBqTransportForTests(null);
  });

  it('stays completely off by default (0 rows emitted when LIVE_TURN_EVAL_FLYWHEEL is off)', async () => {
    const sent: Array<{ table: string; rows: Array<Record<string, unknown>> }> = [];
    setBqTransportForTests(async (table, rows) => {
      sent.push({ table, rows });
    });

    const queued = emitLiveTurnEval(makeReceipt(), {
      BQ_EVENTS: 'on',
      DEPLOY_ENV: 'prod',
      LIVE_TURN_EVAL_SAMPLE_RATE: '1',
    });
    await flushBqEvents();
    expect(queued).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('emits allowlisted zero-PII eval_results rows for clean fast turns', async () => {
    const sent: Array<{ table: string; rows: Array<Record<string, unknown>> }> = [];
    setBqTransportForTests(async (table, rows) => {
      sent.push({ table, rows });
    });
    const fixedNow = new Date('2026-12-21T18:00:00Z');
    const queued = emitLiveTurnEval(
      makeReceipt(),
      {
        BQ_EVENTS: 'on',
        DEPLOY_ENV: 'prod',
        LIVE_TURN_EVAL_FLYWHEEL: 'on',
        LIVE_TURN_EVAL_SAMPLE_RATE: '1',
      },
      fixedNow
    );
    await flushBqEvents();

    expect(queued).toBe(4);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.table).toBe('eval_results');
    const byMetric = Object.fromEntries(
      (sent[0]?.rows ?? []).map((r) => [String(r.metric), Number(r.value)])
    );
    expect(byMetric).toEqual({
      live_g2g_slo_pass: 1,
      live_ttft_slo_pass: 1,
      live_kv_cache_hit_rate: 0.88,
      live_turn_quality_score: 1,
    });
    for (const row of sent[0]?.rows ?? []) {
      expect(row.run_id).toBe('live-20261221-ae2ffd');
      expect(row.scenario).toBe('ferni');
      expect(row.arm).toBe('treatment');
      expect(row.agent_version).toBe('ae2ffd8');
      expect(row.metric).not.toBe('other');
    }
  });

  it('keys run_id on the day and build only, so two calls that day share one run', async () => {
    const sent: Array<{ table: string; rows: Array<Record<string, unknown>> }> = [];
    setBqTransportForTests(async (table, rows) => {
      sent.push({ table, rows });
    });
    const env = {
      BQ_EVENTS: 'on',
      DEPLOY_ENV: 'prod',
      LIVE_TURN_EVAL_FLYWHEEL: 'on',
      LIVE_TURN_EVAL_SAMPLE_RATE: '1',
    };
    emitLiveTurnEval(
      makeReceipt({ sessionId: 'sess-a', turn: 1 }),
      env,
      new Date('2026-12-21T01:00:00Z')
    );
    emitLiveTurnEval(
      makeReceipt({ sessionId: 'sess-b', turn: 7 }),
      env,
      new Date('2026-12-21T23:00:00Z')
    );
    emitLiveTurnEval(
      makeReceipt({ sessionId: 'sess-c', commit: null } as unknown as Partial<TurnReceipt>),
      env,
      new Date('2026-12-22T09:00:00Z')
    );
    await flushBqEvents();

    const runIds = sent.flatMap((b) => b.rows.map((r) => r.run_id));
    expect(runIds).toHaveLength(12);
    expect(new Set(runIds.slice(0, 8))).toEqual(new Set(['live-20261221-ae2ffd']));
    expect(new Set(runIds.slice(8))).toEqual(new Set(['live-20261222-000000']));
  });

  it('scores degraded turns low and skips absent optional metrics without NaN', async () => {
    const sent: Array<{ table: string; rows: Array<Record<string, unknown>> }> = [];
    setBqTransportForTests(async (table, rows) => {
      sent.push({ table, rows });
    });
    emitLiveTurnEval(
      makeReceipt({
        personaId: null,
        timing: {
          eouDelayMs: 400,
          transcriptionDelayMs: 250,
          llmTtftMs: 1400,
          ttsTtfbMs: 500,
          firstAudioMs: 2500,
          commitToAudioMs: 2000,
        },
        audio: { firstAnyAudioMs: 2500, holds: {} },
        tokens: { prompt: 1000, promptCached: 0, completion: 10, model: 'gemini-2.5-flash' },
        tools: {
          offered: 2,
          schemaChars: null,
          retrieval: 'static',
          called: [],
          errors: 1,
          handoff: { attempted: false, tool: null, result: null },
        },
        reply: {
          messages: 0,
          chars: 0,
          sentences: 0,
          interrupted: true,
          repeatsPrevious: false,
          heardMs: 0,
          ttsCancelled: true,
          unrecorded: true,
        },
      } as unknown as Partial<TurnReceipt>),
      {
        BQ_EVENTS: 'on',
        DEPLOY_ENV: 'prod',
        LIVE_TURN_EVAL_FLYWHEEL: 'on',
        LIVE_TURN_EVAL_SAMPLE_RATE: '1',
      }
    );
    await flushBqEvents();

    const rows = sent[0]?.rows ?? [];
    expect(rows.every((r) => r.scenario === 'live_voice_turn')).toBe(true);
    const byMetric = Object.fromEntries(rows.map((r) => [String(r.metric), Number(r.value)]));
    expect(byMetric).toEqual({
      live_g2g_slo_pass: 0,
      live_ttft_slo_pass: 0,
      live_kv_cache_hit_rate: 0,
      live_turn_quality_score: 0,
    });
  });

  it('honors sample rate bounds (0 skips all) and wires through withTurnMetricsBq', async () => {
    const sent: Array<{ table: string; rows: Array<Record<string, unknown>> }> = [];
    setBqTransportForTests(async (table, rows) => {
      sent.push({ table, rows });
    });

    expect(
      emitLiveTurnEval(makeReceipt(), {
        BQ_EVENTS: 'on',
        DEPLOY_ENV: 'prod',
        LIVE_TURN_EVAL_FLYWHEEL: 'on',
        LIVE_TURN_EVAL_SAMPLE_RATE: '0',
      })
    ).toBe(0);

    const seenReceipts: TurnReceipt[] = [];
    const wrapped = withTurnMetricsBq((r) => seenReceipts.push(r), 'uid-1', {
      BQ_EVENTS: 'on',
      DEPLOY_ENV: 'prod',
      TURN_METRICS_BQ: 'off',
      LIVE_TURN_EVAL_FLYWHEEL: 'on',
      LIVE_TURN_EVAL_SAMPLE_RATE: '1',
    });
    wrapped(makeReceipt());
    await flushBqEvents();

    expect(seenReceipts).toHaveLength(1);
    expect(sent.filter((b) => b.table === 'eval_results')).toHaveLength(1);
  });

  // Dev 2026-12-25: a story told again after the caller's "yeah" scored as a clean reply.
  it('scores a reply that retells the last one as not delivered cleanly', async () => {
    const story = 'My grandpa once drove his tractor all the way to town just to buy one lemon.';
    const session = Object.assign(new EventEmitter(), { _activity: {} });
    const receipts: TurnReceipt[] = [];
    attachTurnReceipts(session as never, {
      sessionId: 'RM_retold',
      userId: 'u1',
      persona: () => 'ferni',
      emit: (r) => receipts.push(r),
      env: {},
    });
    const add = (role: 'user' | 'assistant', content: string) =>
      session.emit('conversation_item_added', { item: llm.ChatMessage.create({ role, content }) });
    for (const caller of ['tell me a story', 'yeah']) {
      add('user', caller);
      session.emit('agent_state_changed', { oldState: 'thinking', newState: 'speaking' });
      add('assistant', story);
      session.emit('agent_state_changed', { oldState: 'speaking', newState: 'listening' });
    }
    const retold = receipts[1] as TurnReceipt;
    const rows: Array<Record<string, unknown>> = [];
    setBqTransportForTests(async (_table, sent) => {
      rows.push(...sent);
    });
    const quality = async (receipt: TurnReceipt) => {
      rows.length = 0;
      emitLiveTurnEval(receipt, {
        BQ_EVENTS: 'on',
        DEPLOY_ENV: 'prod',
        LIVE_TURN_EVAL_FLYWHEEL: 'on',
        LIVE_TURN_EVAL_SAMPLE_RATE: '1',
      });
      await flushBqEvents();
      return Number(rows.find((r) => r.metric === 'live_turn_quality_score')?.value);
    };

    const scored = await quality(retold);
    const asIfFresh = await quality({
      ...retold,
      reply: { ...retold.reply, repeatsPrevious: false },
    });
    expect(asIfFresh - scored).toBeCloseTo(0.35, 4);
  });
});
