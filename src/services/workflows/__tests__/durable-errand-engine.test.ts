import { describe, expect, it } from 'vitest';
import {
  advanceErrandWorkflow,
  createErrandWorkflow,
  markStepsCompensated,
} from '../durable-errand-engine.js';

describe('durable-errand-engine', () => {
  const specs = [
    {
      stepId: 'lookup',
      action: 'calendar.check',
      tier: 'T0_READ' as const,
      reversible: false,
      idempotencyKey: 'k-lookup-1',
    },
    {
      stepId: 'hold',
      action: 'calendar.holdSlot',
      tier: 'T1_REVERSIBLE' as const,
      reversible: true,
      idempotencyKey: 'k-hold-1',
      compensationAction: 'calendar.releaseSlot',
    },
    {
      stepId: 'notify',
      action: 'sms.sendInvite',
      tier: 'T2_EXTERNAL_COMM' as const,
      reversible: false,
      idempotencyKey: 'k-notify-1',
      maxRetries: 1,
    },
  ];

  it('pauses fail-closed on T2/T3 steps until approvalToken is supplied and completes idempotently', () => {
    const init = createErrandWorkflow('wf-1', specs);
    const s1 = advanceErrandWorkflow(init);
    expect(s1.nextExecutableStep?.stepId).toBe('lookup');

    const s2 = advanceErrandWorkflow(s1.checkpoint, {
      stepId: 'lookup',
      idempotencyKey: 'k-lookup-1',
      ok: true,
    });
    expect(s2.nextExecutableStep?.stepId).toBe('hold');

    const s3 = advanceErrandWorkflow(s2.checkpoint, {
      stepId: 'hold',
      idempotencyKey: 'k-hold-1',
      ok: true,
    });
    expect(s3.checkpoint.status).toBe('awaiting_approval');
    expect(s3.requiresApprovalForStep?.stepId).toBe('notify');

    // Attempting completion without approvalToken stays paused
    const blocked = advanceErrandWorkflow(s3.checkpoint, {
      stepId: 'notify',
      idempotencyKey: 'k-notify-1',
      ok: true,
    });
    expect(blocked.checkpoint.status).toBe('awaiting_approval');

    // Supplying approvalToken completes workflow
    const done = advanceErrandWorkflow(blocked.checkpoint, {
      stepId: 'notify',
      idempotencyKey: 'k-notify-1',
      ok: true,
      approvalToken: 'tok-verified-1',
    });
    expect(done.checkpoint.status).toBe('completed');
  });

  it('queues LIFO compensation for completed reversible steps when a downstream step fails', () => {
    const init = createErrandWorkflow('wf-2', specs);
    const afterLookup = advanceErrandWorkflow(init, {
      stepId: 'lookup',
      idempotencyKey: 'k-lookup-1',
      ok: true,
    });
    const afterHold = advanceErrandWorkflow(afterLookup.checkpoint, {
      stepId: 'hold',
      idempotencyKey: 'k-hold-1',
      ok: true,
    });
    const failed = advanceErrandWorkflow(afterHold.checkpoint, {
      stepId: 'notify',
      idempotencyKey: 'k-notify-1',
      ok: false,
      approvalToken: 'tok-verified-2',
      error: 'provider_down',
    });

    expect(failed.checkpoint.status).toBe('compensating');
    expect(failed.compensationQueue.map((s) => s.stepId)).toEqual(['hold']);

    const rolledBack = markStepsCompensated(failed.checkpoint, ['hold']);
    expect(rolledBack.status).toBe('compensated');
  });
});
