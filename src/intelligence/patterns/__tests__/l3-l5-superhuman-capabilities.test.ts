import { describe, expect, it, vi } from 'vitest';

const mockForgottenTopics = vi.hoisted(() => vi.fn<() => Promise<string[] | null>>(async () => []));

vi.mock('../../../memory/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../memory/index.js')>();
  return {
    ...actual,
    forgottenTopicsOrNull: mockForgottenTopics,
  };
});

import { adaptSensorSourceRecord } from '../../../memory/ontology/ports/index.js';
import { evaluateCrossDomainOverload } from '../overload-arbiter.js';
import {
  buildAnticipatoryMeetingDossier,
  setMeetingDossierPort,
} from '../../../services/workflows/anticipatory-meeting-dossier.js';
import {
  executeErrandThroughDurableRunner,
  getDurableAppointmentsPort,
  getSharedDurableWorkflowRunner,
  resolveRegisteredDurableHandlers,
  undoUserLastAction,
} from '../../../execution/index.js';
import { getToolDefinitions as getWorkflowToolDefinitions } from '../../../tools/domains/workflows/index.js';

describe('L3-L5 Superhuman Capabilities & External Ontology Ports', () => {
  it('adapts all 5 newly added external provider ports when ONTOLOGY_COMPOUNDING_WIRES=on', () => {
    const env = { ONTOLOGY_COMPOUNDING_WIRES: 'on' };
    const ts = '2026-12-15T18:00:00.000Z';
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'google_calendar_snapshot',
          userId: 'u1',
          observedAtIso: ts,
          meetingCountToday: 7,
          totalMeetingMinutesToday: 360,
          backToBackBlocks: 3,
        },
        env
      ).ok
    ).toBe(true);
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'gmail_thread_summary',
          userId: 'u1',
          observedAtIso: ts,
          awaitingReplyCount: 4,
          overdueThreadCount: 2,
        },
        env
      ).ok
    ).toBe(true);
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'plaid_account_snapshot',
          userId: 'u1',
          observedAtIso: ts,
          linkedAccountCount: 3,
          monthlyRecurringCount: 12,
          spendingAnomalyDetected: true,
        },
        env
      ).ok
    ).toBe(true);
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'whoop_recovery_snapshot',
          userId: 'u1',
          observedAtIso: ts,
          recoveryScorePct: 38,
          sleepHours: 5.1,
          hrvMs: 44,
        },
        env
      ).ok
    ).toBe(true);
    const spot = adaptSensorSourceRecord(
      {
        kind: 'spotify_listening_snapshot',
        userId: 'u1',
        observedAtIso: ts,
        topGenre: 'ambient',
        valenceScore: 0.42,
      },
      env
    );
    expect(spot.ok).toBe(true);
  });

  it('scores cross-domain overload across sleep, calendar density, capacity, and commitments', () => {
    expect(
      evaluateCrossDomainOverload({
        userId: 'u1',
        capacityScore: 8,
        sleepHours: 7.8,
        meetingsToday: 2,
        overdueCommitments: 0,
      }).severity
    ).toBe('low');

    const critical = evaluateCrossDomainOverload({
      userId: 'u1',
      capacityScore: 2,
      sleepHours: 4.8,
      meetingsToday: 7,
      meetingMinutesToday: 360,
      overdueCommitments: 3,
    });
    expect(critical.severity).toBe('critical');
    expect(critical.recommendedAction).toContain('45-minute recovery buffer');
  });

  it('matches anticipatory meeting dossier items strictly by whole attendee names only', async () => {
    setMeetingDossierPort({
      loadInputs: async () => ({
        openCommitments: [
          'Send Sarah Chen the Q4 roadmap before Friday',
          'Weekly review of laundry and groceries',
          'Also buy milk on the way home',
        ],
        waitingOnItems: ['Sarah Chen: updated pricing deck', 'Roadmap sync notes from Alex'],
      }),
      hasDedupe: async () => false,
      markDedupe: async () => undefined,
    });

    const dossier = await buildAnticipatoryMeetingDossier('u1', {
      id: 'evt_1',
      title: 'Weekly Roadmap Review Sync',
      startTime: new Date('2026-12-16T15:00:00Z'),
      endTime: new Date('2026-12-16T15:30:00Z'),
      attendees: ['Sarah Chen <sarah.chen@example.com>', 'Al <al@example.com>'],
      provider: 'google',
    } as never);

    expect(dossier.eventId).toBe('evt_1');
    expect(dossier.openCommitments).toEqual(['Send Sarah Chen the Q4 roadmap before Friday']);
    expect(dossier.waitingOnItems).toEqual(['Sarah Chen: updated pricing deck']);
  });

  it('executes real built-in compensating rollback via undoUserLastAction and speaks human copy', async () => {
    const runner = getSharedDurableWorkflowRunner(null);
    const apptStore = getDurableAppointmentsPort(null);
    await apptStore.save({
      id: 'appt_undo_1',
      userId: 'u_undo',
      type: 'dentist',
      businessName: 'Smile Dental',
      requestedDateTime: '2026-12-20T15:00:00Z',
      status: 'confirmed',
      callAttempts: 1,
      notes: [],
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    });

    const runRes = await runner.startRun({
      userId: 'u_undo',
      definitionId: 'errand-durable-v1',
      definitionVersion: 1,
      personaId: 'ferni',
      handlers: {
        plan: { execute: async () => ({ ok: true }) },
        dispatch: { execute: async () => ({ ok: true, data: { appointmentId: 'appt_undo_1' } }) },
      },
    });
    expect(runRes.ok).toBe(true);

    // Invoke via the actual voice tool to verify real undo + human speech (no internal reason codes).
    const defs = await getWorkflowToolDefinitions();
    const undoTool = defs
      .find((d) => d.id === 'undoLastAction')!
      .create({ userId: 'u_undo' } as never) as {
      execute: (args: Record<string, unknown>) => Promise<string>;
    };

    const spokenSuccess = await undoTool.execute({});
    expect(spokenSuccess).toContain('undone');
    expect(spokenSuccess).not.toContain('UNDONE');
    expect((await apptStore.getById('appt_undo_1'))?.status).toBe('cancelled');

    // Second undo has nothing left and must not leak NO_UNDOABLE_ACTION or COMPENSATOR_MISSING.
    const secondUndo = await undoUserLastAction('u_undo');
    expect(secondUndo.ok).toBe(false);
    expect(secondUndo.reasonCode).toBe('NO_UNDOABLE_ACTION');

    const spokenEmpty = await undoTool.execute({});
    expect(spokenEmpty).not.toContain('NO_UNDOABLE_ACTION');
    expect(spokenEmpty).not.toContain('COMPENSATOR_MISSING');

    // Extra custom compensator override also works cleanly.
    const spy = vi.fn(async () => ({ reverted: true }));
    await runner.startRun({
      userId: 'u_undo_custom',
      definitionId: 'routine-schedule-v1',
      definitionVersion: 1,
      personaId: 'ferni',
      handlers: {
        evaluate: { execute: async () => ({ ok: true }) },
        execute: { execute: async () => ({ ok: true, data: { note: 'ran' } }) },
      },
    });
    const customRes = await undoUserLastAction('u_undo_custom', { execute: spy });
    expect(customRes.ok).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);

    // Non-reversible errand dispatch (output { dispatched: 2 }, no compensator, no appt/project)
    // must NOT falsely claim success — tool must say it can't be undone automatically.
    await runner.startRun({
      userId: 'u_undo_errand_noreverse',
      definitionId: 'errand-durable-v1',
      definitionVersion: 1,
      personaId: 'ferni',
      handlers: {
        plan: { execute: async () => ({ ok: true }) },
        dispatch: { execute: async () => ({ ok: true, data: { dispatched: 2 } }) },
      },
    });
    const nonRevRes = await undoUserLastAction('u_undo_errand_noreverse');
    expect(nonRevRes.ok).toBe(false);
    expect(nonRevRes.reasonCode).toBe('COMPENSATOR_MISSING');

    const nonRevTool = defs
      .find((d) => d.id === 'undoLastAction')!
      .create({ userId: 'u_undo_errand_noreverse' } as never) as {
      execute: (args: Record<string, unknown>) => Promise<string>;
    };
    const nonRevSpoken = await nonRevTool.execute({});
    expect(nonRevSpoken).toContain("can't be undone automatically");
    expect(nonRevSpoken).not.toContain('Done');
  });

  it('excludes attendee-matched dossier items on forgotten topics and fails closed when forget lookup fails', async () => {
    setMeetingDossierPort({
      loadInputs: async () => ({
        openCommitments: [
          'Send Sarah Chen the Q4 roadmap slides',
          'Discuss Sarah Chen divorce paperwork',
        ],
        waitingOnItems: ['Sarah Chen: divorce lawyer invoice'],
      }),
      hasDedupe: async () => false,
      markDedupe: async () => undefined,
    });

    mockForgottenTopics.mockResolvedValueOnce(['divorce']);
    const filtered = await buildAnticipatoryMeetingDossier('u1', {
      id: 'evt-forget-1',
      title: '1:1 Sync',
      startTime: new Date(),
      endTime: new Date(Date.now() + 30 * 60 * 1000),
      attendees: ['Sarah Chen <sarah@example.com>'],
    } as never);
    expect(filtered.openCommitments).toEqual(['Send Sarah Chen the Q4 roadmap slides']);
    expect(filtered.waitingOnItems).toEqual([]);

    // Fail closed when forgottenTopicsOrNull returns null
    mockForgottenTopics.mockResolvedValueOnce(null);
    const failedClosed = await buildAnticipatoryMeetingDossier('u1', {
      id: 'evt-forget-2',
      title: '1:1 Sync',
      startTime: new Date(),
      endTime: new Date(Date.now() + 30 * 60 * 1000),
      attendees: ['Sarah Chen <sarah@example.com>'],
    } as never);
    expect(failedClosed.openCommitments).toEqual([]);
    expect(failedClosed.waitingOnItems).toEqual([]);
    expect(failedClosed.suggestedFocus).toBeNull();
  });

  it('resumes due waiting runs with registered handlers and skips runs without handlers', async () => {
    const runner = getSharedDurableWorkflowRunner(null);
    let dispatchCalls = 0;

    // 1. Errand run started through executeErrandThroughDurableRunner pauses (WAITING),
    // then completes when resumed by processDueRuns(resolveRegisteredDurableHandlers).
    const started = await executeErrandThroughDurableRunner({
      runner,
      errand: {
        id: 'err-tick-1',
        userId: 'u-tick-1',
        stepVersion: 1,
        state: 'open',
      } as never,
      signal: { kind: 'start' } as never,
      stepContext: { now: new Date().toISOString() } as never,
      dispatchEffect: async () => {
        dispatchCalls += 1;
        if (dispatchCalls === 1) {
          return {
            ok: true,
            waitUntil: new Date(Date.now() - 1000).toISOString(),
            data: { waiting: true },
          };
        }
        return { ok: true, data: { dispatched: 1 } };
      },
    });
    expect(started.reasonCode).toBe('WAITING');

    // 2. Unregistered definition: should be skipped (stay waiting), NOT failed with HANDLER_MISSING.
    const unregStarted = await runner.startRun({
      userId: 'u-tick-1',
      definitionId: 'routine-schedule-v1',
      definitionVersion: 1,
      personaId: 'ferni',
      initialContext: {},
      handlers: {
        evaluate: {
          execute: async () => ({
            ok: true,
            waitUntil: new Date(Date.now() - 1000).toISOString(),
            data: {},
          }),
        },
        execute: { execute: async () => ({ ok: true, data: {} }) },
      },
    });
    expect(unregStarted.reasonCode).toBe('WAITING');

    const resumed = await runner.processDueRuns(resolveRegisteredDurableHandlers, 10);
    expect(resumed).toHaveLength(1);
    expect(resumed[0]?.run.runId).toBe(started.run.runId);
    expect(resumed[0]?.run.status).toBe('completed');
    expect(resumed[0]?.ok).toBe(true);
  });
});
