import { describe, expect, it, vi } from 'vitest';

import {
  createInMemoryCheckpointStore,
  durableWorkflowRunnerEnabled,
  runDurableWorkflow,
  type McpToolContract,
} from '../durable-step-runner.js';

describe('durable-step-runner', () => {
  const emailContract: McpToolContract = {
    toolName: 'send_email',
    required: ['to', 'subject'],
    properties: {
      to: { type: 'string' },
      subject: { type: 'string' },
      priority: { type: 'string', enum: ['normal', 'high'] },
    },
  };

  it('is off by default when DURABLE_WORKFLOW_RUNNER is unset', () => {
    expect(durableWorkflowRunnerEnabled({})).toBe(false);
    expect(durableWorkflowRunnerEnabled({ DURABLE_WORKFLOW_RUNNER: 'on' })).toBe(true);
  });

  it('validates typed MCP JSON-Schema tool contracts before step execution', async () => {
    const store = createInMemoryCheckpointStore();
    const ok = await runDurableWorkflow({
      executionKey: 'wf-contract-ok',
      checkpointStore: store,
      steps: [
        {
          id: 'send',
          contract: emailContract,
          params: { to: 'alex@example.com', subject: 'Check-in', priority: 'high' },
          run: async () => ({ delivered: true }),
        },
      ],
    });
    expect(ok.status).toBe('completed');

    const bad = await runDurableWorkflow({
      executionKey: 'wf-contract-bad',
      checkpointStore: store,
      steps: [
        {
          id: 'send',
          contract: emailContract,
          params: { to: 'alex@example.com', priority: 'urgent' },
          run: async () => ({ delivered: true }),
        },
      ],
    });
    expect(bad.status).toBe('failed');
    expect(bad.error).toContain('missing required field "subject"');
    expect(bad.error).toContain('allowed enum');
  });

  it('skips already-completed checkpointed steps on crash recovery replay', async () => {
    const store = createInMemoryCheckpointStore();
    const step1 = vi.fn(async () => ({ reservationId: 'res-1' }));
    let step2Calls = 0;
    const step2 = vi.fn(async () => {
      step2Calls += 1;
      if (step2Calls === 1) throw new Error('transient_network_error');
      return { sent: true };
    });

    const first = await runDurableWorkflow({
      executionKey: 'wf-1:run-1',
      checkpointStore: store,
      steps: [
        { id: 'reserve', maxAttempts: 1, run: step1 },
        { id: 'notify', maxAttempts: 1, run: step2 },
      ],
    });
    expect(first.status).toBe('failed');
    expect(step1).toHaveBeenCalledTimes(1);

    const resumed = await runDurableWorkflow({
      executionKey: 'wf-1:run-1',
      checkpointStore: store,
      steps: [
        { id: 'reserve', maxAttempts: 1, run: step1 },
        { id: 'notify', maxAttempts: 1, run: step2 },
      ],
    });
    expect(resumed.status).toBe('completed');
    expect(step1).toHaveBeenCalledTimes(1); // idempotent replay: never re-run
    expect(step2).toHaveBeenCalledTimes(2);
    expect(resumed.outputs.reserve).toEqual({ reservationId: 'res-1' });
  });

  it('runs reverse-order saga compensations when a downstream step fails terminally', async () => {
    const store = createInMemoryCheckpointStore();
    const order: string[] = [];

    const result = await runDurableWorkflow({
      executionKey: 'wf-saga:run-1',
      checkpointStore: store,
      steps: [
        {
          id: 'step-a',
          run: async () => 'a-out',
          compensate: async () => {
            order.push('undo-a');
          },
        },
        {
          id: 'step-b',
          run: async () => 'b-out',
          compensate: async () => {
            order.push('undo-b');
          },
        },
        {
          id: 'step-c',
          contract: emailContract,
          params: { to: 'alex@example.com' }, // missing required subject
          run: async () => 'c-out',
        },
      ],
    });

    expect(result.status).toBe('failed');
    expect(result.failedStepId).toBe('step-c');
    expect(order).toEqual(['undo-b', 'undo-a']);
    expect(result.compensatedSteps).toEqual(['step-b', 'step-a']);
  });

  it('bounds the in-memory checkpoint store and prunes completed runs via clear()', async () => {
    const store = createInMemoryCheckpointStore(2);

    await runDurableWorkflow({
      executionKey: 'run-1',
      checkpointStore: store,
      steps: [{ id: 's1', run: async () => 'one' }],
    });
    await runDurableWorkflow({
      executionKey: 'run-2',
      checkpointStore: store,
      steps: [{ id: 's1', run: async () => 'two' }],
    });
    await runDurableWorkflow({
      executionKey: 'run-3',
      checkpointStore: store,
      steps: [{ id: 's1', run: async () => 'three' }],
    });

    expect(store.size?.()).toBe(2);
    expect(await store.get('run-1', 's1')).toBeNull();
    expect(await store.get('run-2', 's1')).not.toBeNull();
    expect(await store.get('run-3', 's1')).not.toBeNull();

    await store.clear?.('run-2');
    expect(store.size?.()).toBe(1);
    expect(await store.get('run-2', 's1')).toBeNull();
  });
});
