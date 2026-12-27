import { describe, expect, it } from 'vitest';
import { UnifiedActionGate } from '../../services/actions/action-gate.js';
import { DurableWorkflowRunner } from '../durable-runner.js';
import type { VettedWorkflowDefinition } from '../types.js';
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

describe('Wave 10 PR 10.2: Atomix/SagaLLM Compensating Rollback, Undo Stack & ActionGate', () => {
  it('runs step 1-3 compensations in strict reverse order when step 4 crashes (M2)', async () => {
    const persistence = new InMemoryExecutionStore();
    const runner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([FIVE_STEP_DEF]),
      persistence,
    });

    const compensationOrder: string[] = [];
    const result = await runner.startRun({
      userId: 'fictional-user-saga',
      definitionId: 'booking-journey-v1',
      enableCompensation: true,
      handlers: {
        step_1: {
          execute: async () => ({ ok: true, data: { ref: 'hold-1' } }),
          compensate: async () => {
            compensationOrder.push('step_1');
            return { released: 'hold-1' };
          },
        },
        step_2: {
          execute: async () => ({ ok: true, data: { ref: 'ride-2' } }),
          compensate: async () => {
            compensationOrder.push('step_2');
            return { cancelled: 'ride-2' };
          },
        },
        step_3: {
          execute: async () => ({ ok: true, data: { ref: 'cal-3' } }),
          compensate: async () => {
            compensationOrder.push('step_3');
            return { removed: 'cal-3' };
          },
        },
        step_4: {
          execute: async () => {
            throw new Error('Vendor gateway outage at step 4');
          },
          compensate: async () => {
            compensationOrder.push('step_4');
          },
        },
        step_5: {
          execute: async () => ({ ok: true }),
        },
      },
    });

    expect(result.ok).toBe(false);
    expect(result.reasonCode).toBe('COMPENSATED');
    expect(result.failedStepId).toBe('step_4');
    expect(result.run.status).toBe('compensated');
    expect(compensationOrder).toEqual(['step_3', 'step_2', 'step_1']);
    expect(result.compensatedStepIds).toEqual(['step_3', 'step_2', 'step_1']);
  });

  it('supports "Undo last action" via SagaUndoStack and enforces UnifiedActionGate denials', async () => {
    const persistence = new InMemoryExecutionStore();
    const gate = new UnifiedActionGate({ allowFinancial: false });
    const def: VettedWorkflowDefinition = {
      definitionId: 'undo-and-gate-v1',
      version: 1,
      name: 'Undo and Gate test',
      vetted: true,
      steps: [{ id: 'book_slot', name: 'Book slot', actionKind: 'book_slot', mutating: true }],
    };

    const runner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([def]),
      persistence,
      actionGate: gate,
    });

    const okRun = await runner.startRun({
      userId: 'fictional-user-undo',
      definitionId: 'undo-and-gate-v1',
      handlers: {
        book_slot: { execute: async () => ({ ok: true, data: { bookingId: 'bk-99' } }) },
      },
    });
    expect(okRun.ok).toBe(true);

    const undoneOutputs: string[] = [];
    const undo = await runner.undoLastAction('fictional-user-undo', {
      book_slot: async (input) => {
        undoneOutputs.push(String(input.output?.bookingId));
        return { cancelled: true };
      },
    });
    expect(undo.ok).toBe(true);
    expect(undo.reasonCode).toBe('UNDONE');
    expect(undoneOutputs).toEqual(['bk-99']);

    const denied = await runner.startRun({
      userId: 'fictional-user-undo',
      definitionId: 'undo-and-gate-v1',
      enableCompensation: true,
      handlers: {
        book_slot: {
          actionProposal: () => ({
            request: {
              userId: 'fictional-user-undo',
              kind: 'wire_transfer',
              channel: 'payment',
              payload: { amount: 500 },
              safety: {
                activeCrisis: false,
                minorHeld: false,
                speakerVerified: true,
                actorKind: 'owner',
              },
            },
          }),
          execute: async () => ({ ok: true }),
        },
      },
    });
    expect(denied.ok).toBe(false);
    expect(denied.reasonCode).toBe('ACTION_GATE_DENIED');
  });
});
