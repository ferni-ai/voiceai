import { describe, expect, it } from 'vitest';
import type { Errand, Signal, StepContext } from '../../services/errands/index.js';
import { verifyPostCondition } from '../contract-verifier.js';
import { DurableWorkflowRunner } from '../durable-runner.js';
import { executeErrandThroughDurableRunner } from '../index.js';
import type { VettedWorkflowDefinition } from '../types.js';
import { ResourceFrontierGuard } from '../undo-stack.js';
import { AIWorkflowStore, InMemoryExecutionStore } from '../workflow-store.js';

describe('Wave 10 PR 10.2: Per-Resource Frontiers, Executable Contracts & Errands Bridge', () => {
  it('rejects parallel persona collisions on the same calendar slot via per-resource frontier (M3)', async () => {
    const persistence = new InMemoryExecutionStore();
    const slotKey = 'calendar:slot:2026-12-15T14:00:00Z';

    const calendarDef: VettedWorkflowDefinition = {
      definitionId: 'calendar-book-v1',
      version: 1,
      name: 'Book calendar slot',
      vetted: true,
      steps: [
        { id: 'prep', name: 'Prepare invite', actionKind: 'prep_invite', mutating: true },
        {
          id: 'book_slot',
          name: 'Reserve calendar slot',
          actionKind: 'calendar_write',
          mutating: true,
          resourceKey: slotKey,
        },
      ],
    };

    const runner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([calendarDef]),
      persistence,
    });

    // Persona A ("jordan") acquires frontier and holds it while Persona B ("alex") races the same slot
    let releasePersonaA!: () => void;
    const personaAHolding = new Promise<void>((resolve) => {
      releasePersonaA = resolve;
    });
    let personaAEntered!: () => void;
    const waitForPersonaA = new Promise<void>((resolve) => {
      personaAEntered = resolve;
    });

    const personaACall = runner.startRun({
      userId: 'fictional-user-frontier',
      definitionId: 'calendar-book-v1',
      personaId: 'jordan',
      enableCompensation: true,
      handlers: {
        prep: { execute: async () => ({ ok: true }) },
        book_slot: {
          execute: async () => {
            personaAEntered();
            await personaAHolding;
            return { ok: true, data: { eventId: 'evt-jordan-1' } };
          },
        },
      },
    });

    await waitForPersonaA;

    const personaBCompensated: string[] = [];
    const personaBResult = await runner.startRun({
      userId: 'fictional-user-frontier',
      definitionId: 'calendar-book-v1',
      personaId: 'alex',
      enableCompensation: true,
      handlers: {
        prep: {
          execute: async () => ({ ok: true }),
          compensate: async () => {
            personaBCompensated.push('prep');
          },
        },
        book_slot: {
          execute: async () => ({ ok: true, data: { eventId: 'evt-alex-collision' } }),
        },
      },
    });

    expect(personaBResult.ok).toBe(false);
    expect(personaBResult.reasonCode).toBe('FRONTIER_COLLISION');
    expect(personaBCompensated).toEqual(['prep']);

    releasePersonaA();
    const personaAResult = await personaACall;
    expect(personaAResult.ok).toBe(true);
    expect(personaAResult.reasonCode).toBe('COMPLETED');

    // Once Persona A finishes, the frontier lease is released and available again
    const guard = new ResourceFrontierGuard(persistence);
    const reacquire = await guard.acquire({
      userId: 'fictional-user-frontier',
      resourceKey: slotKey,
      ownerPersona: 'alex',
      traceId: 'tr-after-release',
      runId: 'run-after-release',
      epoch: 1,
    });
    expect(reacquire.acquired).toBe(true);
  });

  it('catches silent "ok" external API no-ops via verifyPostCondition() and triggers compensation (M1)', async () => {
    const persistence = new InMemoryExecutionStore();
    const def: VettedWorkflowDefinition = {
      definitionId: 'external-write-contract-v1',
      version: 1,
      name: 'External write with read-after-write contract',
      vetted: true,
      steps: [
        { id: 'allocate_budget', name: 'Allocate hold', actionKind: 'budget_hold', mutating: true },
        {
          id: 'external_booking',
          name: 'Write external booking',
          actionKind: 'ext_write',
          mutating: true,
        },
      ],
    };

    const runner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([def]),
      persistence,
      requirePostConditionForMutations: true,
    });

    // External provider returns ok:true, but actual world state never changed!
    const worldBookings = new Set<string>();
    const compensated: string[] = [];

    const silentNoopOutcome = await runner.startRun({
      userId: 'fictional-user-contract',
      definitionId: 'external-write-contract-v1',
      enableCompensation: true,
      handlers: {
        allocate_budget: {
          execute: async () => ({ ok: true, data: { holdId: 'hold-77' } }),
          verifyPostCondition: async () => ({
            stateMatches: true,
            observedStateHash: 'hash-hold-77',
          }),
          compensate: async () => {
            compensated.push('allocate_budget');
          },
        },
        external_booking: {
          // Silent no-op: claims ok:true without inserting into worldBookings!
          execute: async () => ({ ok: true, data: { bookingId: 'ghost-booking-01' } }),
          verifyPostCondition: async (_input, output) => ({
            stateMatches: worldBookings.has(String(output.data?.bookingId)),
          }),
        },
      },
    });

    expect(silentNoopOutcome.ok).toBe(false);
    expect(silentNoopOutcome.reasonCode).toBe('SILENT_NOOP_DETECTED');
    expect(silentNoopOutcome.failedStepId).toBe('external_booking');
    expect(silentNoopOutcome.run.steps[1].postConditionVerified).toBe(false);
    expect(compensated).toEqual(['allocate_budget']);

    // Direct unit check on verifyPostCondition when state actually changes
    worldBookings.add('real-booking-02');
    const directCheck = await verifyPostCondition(
      {
        run: silentNoopOutcome.run,
        step: def.steps[1],
        idempotencyKey: 'k1',
        context: {},
      },
      { ok: true, data: { bookingId: 'real-booking-02' } },
      async (_in, out) => ({
        stateMatches: worldBookings.has(String(out.data?.bookingId)),
        observedStateHash: 'hash-real-02',
      })
    );
    expect(directCheck.verified).toBe(true);
    expect(directCheck.reasonCode).toBe('POST_CONDITION_VERIFIED');
  });

  it('bridges services/errands step() cleanly through DurableWorkflowRunner', async () => {
    const persistence = new InMemoryExecutionStore();
    const runner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore(),
      persistence,
    });

    const errand: Errand = {
      id: 'err_fictional_01',
      userId: 'fictional-user-errand',
      stepVersion: 1,
      kind: 'reservation',
      state: 'planning',
      title: 'Book fictional table',
      createdAt: '2026-12-10T12:00:00.000Z',
      updatedAt: '2026-12-10T12:00:00.000Z',
      candidates: [],
      attempts: 0,
      maxAttempts: 3,
      epoch: 1,
      zone: 'America/New_York',
      policy: {
        hours: { open: '09:00', close: '20:00', days: [1, 2, 3, 4, 5] },
        textWaitMs: 60_000,
        maxParallel: 1,
        retry: { maxAttempts: 3, baseDelayMs: 60_000, maxDelayMs: 300_000 },
      },
    } as unknown as Errand;

    const signal = { type: 'tick' } as unknown as Signal;
    const stepContext = {
      now: new Date('2026-12-10T14:00:00.000Z'),
      prefs: { callWindow: undefined },
    } as unknown as StepContext;

    const outcome = await executeErrandThroughDurableRunner({
      runner,
      errand,
      signal,
      stepContext,
      dispatchEffect: async ({ effects }) => ({ ok: true, data: { effectCount: effects.length } }),
      verifyEffect: async () => ({ stateMatches: true, observedStateHash: 'errand-ok' }),
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.reasonCode).toBe('COMPLETED');
    expect(outcome.run.definitionId).toBe('errand-durable-v1');
    expect(outcome.run.steps[1].postConditionVerified).toBe(true);
  });
});
