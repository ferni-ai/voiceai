import { describe, expect, it } from 'vitest';
import { planDurableWorkflow } from '../durable-workflow-planner.js';

const ERRAND_STEPS = [
  {
    stepId: 'reserve_slot',
    actionType: 'calendar.hold',
    dependsOn: [],
    maxRetries: 2,
    timeoutMs: 3000,
    compensationAction: 'calendar.release_hold',
  },
  {
    stepId: 'send_invite',
    actionType: 'email.send',
    dependsOn: ['reserve_slot'],
    maxRetries: 3,
    timeoutMs: 4000,
    compensationAction: 'email.send_cancellation',
  },
  {
    stepId: 'schedule_reminder',
    actionType: 'reminder.create',
    dependsOn: ['reserve_slot'],
    maxRetries: 1,
    timeoutMs: 2000,
  },
  {
    stepId: 'confirm_user',
    actionType: 'sms.send',
    dependsOn: ['send_invite', 'schedule_reminder'],
    maxRetries: 2,
    timeoutMs: 3000,
  },
];

describe('durable-workflow-planner', () => {
  it('builds topological execution waves with deterministic idempotency keys', () => {
    const plan = planDurableWorkflow({
      workflowId: 'dentist-rebook',
      runId: 'run-42',
      steps: ERRAND_STEPS,
    });

    expect(plan.validDag).toBe(true);
    expect(plan.verdict).toBe('ready_to_execute');
    expect(plan.executionWaves).toEqual([
      ['reserve_slot'],
      ['send_invite', 'schedule_reminder'],
      ['confirm_user'],
    ]);
    expect(plan.nextRunnableStepIds).toEqual(['reserve_slot']);
    expect(plan.stepPlans[0]?.idempotencyKey).toHaveLength(24);
  });

  it('resumes cleanly from completed checkpoints', () => {
    const plan = planDurableWorkflow({
      workflowId: 'dentist-rebook',
      runId: 'run-42',
      steps: ERRAND_STEPS,
      completedStepIds: ['reserve_slot'],
    });

    expect(plan.nextRunnableStepIds).toEqual(['send_invite', 'schedule_reminder']);
    expect(plan.verdict).toBe('ready_to_execute');
  });

  it('generates reverse saga compensation sequence when a downstream step fails', () => {
    const plan = planDurableWorkflow({
      workflowId: 'dentist-rebook',
      runId: 'run-42',
      steps: ERRAND_STEPS,
      completedStepIds: ['reserve_slot', 'send_invite', 'schedule_reminder'],
      failedStepId: 'confirm_user',
    });

    expect(plan.verdict).toBe('compensate_and_abort');
    expect(plan.nextRunnableStepIds).toEqual([]);
    expect(plan.compensationSequence).toEqual([
      'send_invite:email.send_cancellation',
      'reserve_slot:calendar.release_hold',
    ]);
  });

  it('rejects cyclic workflow DAGs cleanly', () => {
    const plan = planDurableWorkflow({
      workflowId: 'bad-cycle',
      runId: 'run-1',
      steps: [
        { stepId: 'a', actionType: 'noop', dependsOn: ['b'], maxRetries: 0, timeoutMs: 1000 },
        { stepId: 'b', actionType: 'noop', dependsOn: ['a'], maxRetries: 0, timeoutMs: 1000 },
      ],
    });

    expect(plan.validDag).toBe(false);
    expect(plan.verdict).toBe('invalid_dag');
    expect(plan.validationErrors).toContain('cycle_detected_in_workflow_dag');
  });
});
