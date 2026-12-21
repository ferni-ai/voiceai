import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackgroundData } from '../../services/scheduling/background-types.js';
import type { TaskQueueService } from '../../services/scheduling/task-queue.js';
import { WorkflowEngine } from '../../services/scheduling/workflow-engine.js';
import {
  DurableWorkflowRunner,
  isDurableWorkflowEngineEnabled,
  isSagaCompensatingRollbackEnabled,
} from '../durable-runner.js';
import type { CloudTaskScheduler, VettedWorkflowDefinition } from '../types.js';
import { AIWorkflowStore, InMemoryExecutionStore } from '../workflow-store.js';

const FIVE_STEP_DEF: VettedWorkflowDefinition = {
  definitionId: 'booking-journey-v1',
  version: 1,
  name: 'Multi-step booking journey',
  vetted: true,
  steps: [
    { id: 'step_1', name: 'Hold table', actionKind: 'hold_table', mutating: true },
    { id: 'step_2', name: 'Reserve ride', actionKind: 'reserve_ride', mutating: true },
    { id: 'step_3', name: 'Pin calendar', actionKind: 'pin_calendar', mutating: true },
    { id: 'step_4', name: 'Confirm vendor', actionKind: 'confirm_vendor', mutating: true },
    { id: 'step_5', name: 'Notify guest', actionKind: 'notify_guest', mutating: false },
  ],
};

describe('Wave 10 PR 10.2: Durable Workflows, Flag-Off Parity, Crash Recovery & Multi-Day Waits', () => {
  afterEach(() => {
    delete process.env.DURABLE_WORKFLOW_ENGINE;
    delete process.env.SAGA_COMPENSATING_ROLLBACK;
  });

  it('keeps DURABLE_WORKFLOW_ENGINE and SAGA_COMPENSATING_ROLLBACK off by default with byte-identical WorkflowEngine parity', async () => {
    expect(isDurableWorkflowEngineEnabled({})).toBe(false);
    expect(isSagaCompensatingRollbackEnabled({})).toBe(false);

    const data: BackgroundData = {
      userId: 'fictional-user-parity',
      tasks: [],
      workflows: [],
      pendingActions: [],
      scheduledJobs: [],
      delegations: [],
      lastUpdated: new Date(),
    };
    const allData = new Map<string, BackgroundData>([[data.userId, data]]);
    const executed: string[] = [];
    const taskQueue = {
      createTask: vi.fn(async (p: { description: string }) => ({ id: `t_${p.description}`, ...p })),
      executeTask: vi.fn(async (t: { description: string }) => {
        executed.push(t.description);
        return { ok: true };
      }),
    } as unknown as TaskQueueService;

    const engine = new WorkflowEngine(async () => data, vi.fn(), taskQueue);
    const wf = await engine.createWorkflow({
      userId: data.userId,
      name: 'Parity flow',
      description: 'Runs legacy path when flag is off',
      steps: [
        { name: 'alpha', taskType: 'research', parameters: {} },
        { name: 'beta', taskType: 'research', parameters: {} },
      ],
    });
    await engine.runWorkflow(allData, wf.id);

    expect(wf.status).toBe('completed');
    expect(executed).toEqual(['alpha', 'beta']);
  });

  it('rejects unvetted or malformed definitions in AIWorkflowStore', () => {
    const store = new AIWorkflowStore();
    expect(() =>
      store.registerDefinition({
        definitionId: 'dup-steps',
        version: 1,
        name: 'Dup',
        vetted: true,
        steps: [
          { id: 's1', name: 'A', actionKind: 'a', mutating: false },
          { id: 's1', name: 'B', actionKind: 'b', mutating: false },
        ],
      })
    ).toThrow(/Duplicate step id/);
    expect(() => store.requireVettedDefinition('missing-workflow')).toThrow(/not found/);
  });

  it('resumes cleanly after a mid-workflow process crash without re-executing steps 1-3', async () => {
    const persistence = new InMemoryExecutionStore();
    const execCounts: Record<string, number> = {
      step_1: 0,
      step_2: 0,
      step_3: 0,
      step_4: 0,
      step_5: 0,
    };

    const runnerBeforeCrash = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([FIVE_STEP_DEF]),
      persistence,
    });

    const firstAttempt = await runnerBeforeCrash.startRun({
      userId: 'fictional-user-crash',
      definitionId: 'booking-journey-v1',
      runId: 'run-crash-01',
      enableCompensation: false,
      handlers: {
        step_1: {
          execute: async () => {
            execCounts.step_1++;
            return { ok: true, data: { holdId: 'h1' } };
          },
        },
        step_2: {
          execute: async () => {
            execCounts.step_2++;
            return { ok: true, data: { rideId: 'r1' } };
          },
        },
        step_3: {
          execute: async () => {
            execCounts.step_3++;
            return { ok: true, data: { eventId: 'e1' } };
          },
        },
        step_4: {
          execute: async () => {
            execCounts.step_4++;
            throw new Error('simulated process crash at step 4');
          },
        },
        step_5: {
          execute: async () => {
            execCounts.step_5++;
            return { ok: true };
          },
        },
      },
    });

    expect(firstAttempt.ok).toBe(false);
    expect(firstAttempt.run.epoch).toBe(1);
    expect(execCounts).toEqual({ step_1: 1, step_2: 1, step_3: 1, step_4: 1, step_5: 0 });

    const runnerAfterRestart = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([FIVE_STEP_DEF]),
      persistence,
    });

    const resumed = await runnerAfterRestart.resumeRun({
      userId: 'fictional-user-crash',
      runId: 'run-crash-01',
      enableCompensation: true,
      handlers: {
        step_1: {
          execute: async () => {
            execCounts.step_1++;
            return { ok: true };
          },
        },
        step_2: {
          execute: async () => {
            execCounts.step_2++;
            return { ok: true };
          },
        },
        step_3: {
          execute: async () => {
            execCounts.step_3++;
            return { ok: true };
          },
        },
        step_4: {
          execute: async () => {
            execCounts.step_4++;
            return { ok: true, data: { vendorRef: 'v-ok' } };
          },
        },
        step_5: {
          execute: async () => {
            execCounts.step_5++;
            return { ok: true, data: { notified: true } };
          },
        },
      },
    });

    expect(resumed.ok).toBe(true);
    expect(resumed.reasonCode).toBe('COMPLETED');
    expect(resumed.run.epoch).toBe(2);
    expect(execCounts).toEqual({ step_1: 1, step_2: 1, step_3: 1, step_4: 2, step_5: 1 });
  });

  it('pauses across multi-day waits via CloudTaskScheduler and resumes when due', async () => {
    const persistence = new InMemoryExecutionStore();
    let currentTime = new Date('2026-12-10T10:00:00.000Z');
    const scheduledWakeups: Array<{ runId: string; wakeAt: string; epoch: number }> = [];
    const taskScheduler: CloudTaskScheduler = {
      scheduleWakeup: async (req) => {
        scheduledWakeups.push({ runId: req.runId, wakeAt: req.wakeAt, epoch: req.epoch });
        return { taskId: `ct_${req.runId}_${req.epoch}` };
      },
    };

    const waitDef: VettedWorkflowDefinition = {
      definitionId: 'multi-day-followup-v1',
      version: 1,
      name: 'Multi-day follow up',
      vetted: true,
      steps: [
        { id: 'send_invite', name: 'Send invite', actionKind: 'invite', mutating: true },
        { id: 'await_rsvp', name: 'Await RSVP', actionKind: 'wait_rsvp', mutating: false },
      ],
    };

    const runner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([waitDef]),
      persistence,
      taskScheduler,
      now: () => currentTime,
    });

    let rsvpReady = false;
    const handlers = {
      send_invite: { execute: async () => ({ ok: true, data: { sent: true } }) },
      await_rsvp: {
        execute: async () =>
          rsvpReady
            ? { ok: true, data: { rsvp: 'confirmed' } }
            : { ok: true, waitUntil: '2026-12-13T10:00:00.000Z' },
      },
    };

    const paused = await runner.startRun({
      userId: 'fictional-user-wait',
      definitionId: 'multi-day-followup-v1',
      handlers,
    });
    expect(paused.ok).toBe(true);
    expect(paused.reasonCode).toBe('WAITING');
    expect(scheduledWakeups).toHaveLength(1);
    expect(scheduledWakeups[0].wakeAt).toBe('2026-12-13T10:00:00.000Z');

    currentTime = new Date('2026-12-13T10:05:00.000Z');
    rsvpReady = true;
    const dueResults = await runner.processDueRuns(() => handlers);
    expect(dueResults).toHaveLength(1);
    expect(dueResults[0].ok).toBe(true);
    expect(dueResults[0].reasonCode).toBe('COMPLETED');
    expect(dueResults[0].run.epoch).toBe(2);
  });
});
