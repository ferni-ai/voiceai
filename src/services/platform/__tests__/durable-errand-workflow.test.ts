import { describe, expect, it } from 'vitest';
import {
  applyStepOutcome,
  planDurableWorkflowStep,
  type WorkflowStepSpec,
} from '../durable-errand-workflow.js';

const SPECS: readonly WorkflowStepSpec[] = [
  {
    id: 'reserve-table',
    action: 'restaurant.reserve',
    dependsOn: [],
    maxAttempts: 3,
    baseBackoffMs: 1_000,
    compensationAction: 'restaurant.cancel',
    idempotencyKey: 'errand-1:reserve',
  },
  {
    id: 'send-calendar-invite',
    action: 'calendar.create',
    dependsOn: ['reserve-table'],
    maxAttempts: 2,
    baseBackoffMs: 2_000,
    compensationAction: 'calendar.delete',
    idempotencyKey: 'errand-1:calendar',
  },
  {
    id: 'notify-caller',
    action: 'sms.send',
    dependsOn: ['send-calendar-invite'],
    maxAttempts: 2,
    baseBackoffMs: 1_000,
    idempotencyKey: 'errand-1:sms',
  },
];

describe('durable-errand-workflow', () => {
  it('dispatches dependency-ready steps with deterministic idempotency keys and lease tokens', () => {
    const plan = planDurableWorkflowStep({
      workflowId: 'wf-1',
      nowMs: 10_000,
      workerId: 'worker-a',
      leaseTtlMs: 15_000,
      specs: SPECS,
      states: [],
    });

    expect(plan.status).toBe('running');
    expect(plan.runnable).toHaveLength(1);
    expect(plan.runnable[0]).toMatchObject({
      kind: 'execute',
      stepId: 'reserve-table',
      attempt: 1,
      idempotencyKey: 'errand-1:reserve:execute:1',
      leaseExpiresAtMs: 25_000,
    });
  });

  it('reclaims expired leases and schedules immediate retry when attempts remain', () => {
    const plan = planDurableWorkflowStep({
      workflowId: 'wf-1',
      nowMs: 50_000,
      workerId: 'worker-b',
      specs: SPECS,
      states: [
        {
          id: 'reserve-table',
          status: 'running',
          attempts: 1,
          leaseOwner: 'worker-a',
          leaseExpiresAtMs: 40_000,
        },
      ],
    });

    expect(plan.expiredLeasesReclaimed).toEqual(['reserve-table']);
    expect(plan.runnable).toHaveLength(1);
    expect(plan.runnable[0]?.attempt).toBe(2);
    expect(plan.runnable[0]?.leaseToken).toContain('worker-b');
  });

  it('plans reverse-order compensations and dead-letters on terminal step failure', () => {
    const plan = planDurableWorkflowStep({
      workflowId: 'wf-1',
      nowMs: 60_000,
      workerId: 'worker-c',
      specs: SPECS,
      states: [
        { id: 'reserve-table', status: 'completed', attempts: 1, completedAtMs: 12_000 },
        { id: 'send-calendar-invite', status: 'dead_lettered', attempts: 2, lastError: 'quota' },
      ],
    });

    expect(plan.status).toBe('compensating');
    expect(plan.runnable).toHaveLength(0);
    expect(plan.deadLetters.map((d) => d.stepId)).toEqual(['send-calendar-invite']);
    expect(plan.compensations.map((c) => c.action)).toEqual(['restaurant.cancel']);
  });

  it('enforces lease fencing in applyStepOutcome and computes bounded exponential backoff', () => {
    const [firstSpec] = SPECS;
    if (!firstSpec) throw new Error('Expected first spec');

    const fenced = applyStepOutcome(
      { id: 'reserve-table', status: 'running', attempts: 1, leaseOwner: 'worker-a' },
      firstSpec,
      { ok: false, nowMs: 10_000, error: 'timeout', leaseOwner: 'stale-worker' }
    );
    expect(fenced.status).toBe('running');

    const retried1 = applyStepOutcome(
      { id: 'reserve-table', status: 'running', attempts: 1, leaseOwner: 'worker-a' },
      firstSpec,
      { ok: false, nowMs: 10_000, error: 'timeout', leaseOwner: 'worker-a' }
    );
    expect(retried1.status).toBe('failed');
    expect(retried1.nextRetryAtMs).toBe(11_000);

    const retried2 = applyStepOutcome(
      { id: 'reserve-table', status: 'running', attempts: 2, leaseOwner: 'worker-a' },
      firstSpec,
      { ok: false, nowMs: 10_000, error: 'timeout', leaseOwner: 'worker-a' }
    );
    expect(retried2.nextRetryAtMs).toBe(12_000);
  });
});
