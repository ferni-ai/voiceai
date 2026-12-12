import { afterEach, describe, expect, it, vi } from 'vitest';

const loggedModules = vi.hoisted(() => new Map<string, unknown[][]>());

vi.mock('../../utils/safe-logger.js', () => ({
  createLogger: (opts: { module?: string } | string) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const record = (...args: unknown[]) => {
      const list = loggedModules.get(mod) ?? [];
      list.push(args);
      loggedModules.set(mod, list);
    };
    return {
      debug: record,
      info: record,
      warn: record,
      error: record,
      child: () => ({ debug: record, info: record, warn: record, error: record }),
    };
  },
  getLogger: () => {
    const noop = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      child: () => noop,
    };
    return noop;
  },
}));

vi.mock('../../services/calendar/calendar-bridge.js', () => ({
  syncAppointmentToCalendar: vi.fn(async () => ({ success: false })),
  updateCalendarSyncedItem: vi.fn(async () => undefined),
  removeCalendarSyncedItem: vi.fn(async () => undefined),
}));

vi.mock('../../services/scheduling/appointment-followup.js', () => ({
  getAppointmentFollowUpService: () => ({ trackAppointment: vi.fn() }),
}));

vi.mock('firebase-admin/firestore', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, FieldPath: { documentId: () => '__name__' } };
});

vi.mock('../../services/platform/erasure-keys.js', () => ({
  gatherErasureKeys: vi.fn(async () => ({
    linkedUserIds: [],
    phoneNumbers: [],
    emails: [],
    stripeCustomerIds: [],
  })),
  keepStripeCustomersForCleanup: vi.fn(async () => undefined),
}));

import {
  eraseUserRecord,
  findUserRecordRemnants,
} from '../../services/platform/erase-user-record.js';
import {
  exportUserRecords,
  KNOWN_USER_STORES,
  WITHHELD_STORES,
} from '../../services/platform/user-records-export.js';
import { ERASED_STORES } from '../../services/platform/user-stores.js';
import { getDurableAppointmentsStore } from '../../services/stores/appointments-store.js';
import { getDurableProjectsStore } from '../../services/stores/projects-store.js';
import {
  createAppointmentRequest,
  getAppointment,
  updateAppointmentStatus,
} from '../../tools/scheduling/appointment-core.js';
import { definitions as projectToolDefs } from '../../tools/domains/projects/index.js';
import { verifyPostCondition } from '../contract-verifier.js';
import { DurableWorkflowRunner } from '../durable-runner.js';
import { FirestoreExecutionStore } from '../firestore-execution-store.js';
import { getDurableAppointmentsPort, getDurableProjectsPort } from '../index.js';
import type { VettedWorkflowDefinition } from '../types.js';
import { AIWorkflowStore } from '../workflow-store.js';
import { createFakeFirestore } from './fake-firestore.js';

const NEW_COLLECTIONS = [
  'durable_workflow_runs',
  'saga_undo_records',
  'resource_frontiers',
  'scheduled_appointments',
  'user_projects',
] as const;

describe('Wave 10 PR 10.2: Firestore Persistence, GDPR Erasure/Export & Zero-PII Logger Spy', () => {
  afterEach(() => {
    delete process.env.DURABLE_WORKFLOW_ENGINE;
    delete process.env.SAGA_COMPENSATING_ROLLBACK;
  });

  it('persists all 5 collections to Firestore, erases 0 residual docs, exports allowlisted stores, and logs zero PII (M4)', async () => {
    loggedModules.clear();
    process.env.DURABLE_WORKFLOW_ENGINE = 'on';
    process.env.SAGA_COMPENSATING_ROLLBACK = 'on';

    const { db, cols } = createFakeFirestore();
    const uid = 'fictional-user-gdpr-01';
    const piiSentinels = [
      'PII_EMAIL_SENTINEL@example.invalid',
      'PII_PHONE_555_0199',
      'PII_SECRET_NOTE_9991',
    ];

    getDurableAppointmentsPort(db);
    getDurableProjectsPort(db);

    const apt = await createAppointmentRequest({
      userId: uid,
      type: 'restaurant',
      businessName: 'Bistro Solis',
      businessPhone: piiSentinels[1],
      requestedDateTime: new Date('2026-12-20T19:00:00.000Z'),
      specialRequests: piiSentinels[2],
    });
    expect(getAppointment(apt.id)?.businessName).toBe('Bistro Solis');
    getDurableAppointmentsStore().clearUserCache(uid);
    const updated = await updateAppointmentStatus(apt.id, 'confirmed', piiSentinels[2]);
    expect(updated?.status).toBe('confirmed');
    expect(cols.get('scheduled_appointments')?.size).toBe(1);

    const createProjectTool = projectToolDefs
      .find((t) => t.id === 'createProject')!
      .create({ userId: uid } as never);
    await (createProjectTool as unknown as { execute: (p: unknown) => Promise<string> }).execute({
      name: 'Garden Studio Build',
      description: piiSentinels[0],
    });
    getDurableProjectsStore().clearUserCache(uid);
    const reloadedProjects = await getDurableProjectsStore().listForUser(uid);
    expect(reloadedProjects).toHaveLength(1);
    expect(reloadedProjects[0].name).toBe('Garden Studio Build');

    const fsStore = new FirestoreExecutionStore(db);
    const def: VettedWorkflowDefinition = {
      definitionId: 'gdpr-saga-v1',
      version: 1,
      name: 'GDPR Saga Test',
      vetted: true,
      steps: [
        {
          id: 'step_a',
          name: 'Step A',
          actionKind: 'reserve_slot',
          mutating: true,
          resourceKey: 'calendar:slot:fictional-1',
        },
        { id: 'step_b', name: 'Step B', actionKind: 'confirm_slot', mutating: true },
      ],
    };
    const runner = new DurableWorkflowRunner({
      workflowStore: new AIWorkflowStore([def]),
      persistence: fsStore,
    });

    const ok = await runner.startRun({
      userId: uid,
      definitionId: 'gdpr-saga-v1',
      initialContext: { note: piiSentinels[2], email: piiSentinels[0] },
      handlers: {
        step_a: {
          execute: async () => ({ ok: true, data: { email: piiSentinels[0] } }),
          verifyPostCondition: async () => ({ stateMatches: true, observedStateHash: 'ok-h1' }),
        },
        step_b: {
          execute: async () => ({ ok: true, data: { phone: piiSentinels[1] } }),
          verifyPostCondition: async () => ({ stateMatches: true, observedStateHash: 'ok-h2' }),
        },
      },
    });
    expect(ok.ok).toBe(true);

    await runner.startRun({
      userId: uid,
      definitionId: 'gdpr-saga-v1',
      enableCompensation: true,
      handlers: {
        step_a: {
          execute: async () => ({ ok: true }),
          compensate: async () => ({ undone: true }),
        },
        step_b: {
          execute: async () => ({ ok: true }),
          verifyPostCondition: async () => ({ stateMatches: false }),
        },
      },
    });

    await fsStore.acquireFrontier({
      userId: uid,
      resourceKey: 'calendar:slot:active-lease',
      ownerPersona: 'jordan',
      traceId: 'tr-active',
      runId: 'run-active',
      epoch: 1,
      nowIso: '2026-12-10T10:00:00.000Z',
      ttlMs: 60_000,
    });
    await verifyPostCondition(
      { run: ok.run, step: def.steps[0], idempotencyKey: 'k', context: {} },
      { ok: true },
      async () => ({ stateMatches: true })
    );

    for (const col of NEW_COLLECTIONS) {
      expect(cols.get(col)?.size ?? 0, `expected docs in ${col}`).toBeGreaterThan(0);
      expect(ERASED_STORES).toContainEqual({ collection: col, field: 'userId' });
    }

    const exported = await exportUserRecords(uid, undefined, db);
    expect(exported.durable_workflow_runs).toBeDefined();
    expect(exported.saga_undo_records).toBeDefined();
    expect(exported.scheduled_appointments).toBeDefined();
    expect(exported.user_projects).toBeDefined();
    expect(exported.resource_frontiers).toBeUndefined();
    expect(WITHHELD_STORES).toHaveProperty('resource_frontiers');
    for (const col of [
      'durable_workflow_runs',
      'saga_undo_records',
      'scheduled_appointments',
      'user_projects',
    ]) {
      expect(KNOWN_USER_STORES).toContain(col);
    }

    const targetStores = ERASED_STORES.filter((s) =>
      (NEW_COLLECTIONS as readonly string[]).includes(s.collection)
    );
    await eraseUserRecord(uid, db, targetStores, []);

    const remnants = await findUserRecordRemnants(db, uid, targetStores);
    expect(remnants).toEqual([]);
    for (const col of NEW_COLLECTIONS) {
      expect(cols.get(col)?.size ?? 0, `residual docs left in ${col}`).toBe(0);
    }

    const expectedLoggerModules = [
      'execution-workflow-store',
      'execution-firestore-store',
      'execution-contract-verifier',
      'execution-undo-stack',
      'execution-saga-rollback',
      'execution-saga-coordinator',
      'execution-durable-runner',
      'appointments-store',
      'projects-store',
    ];
    for (const mod of expectedLoggerModules) {
      const hits = loggedModules.get(mod) ?? [];
      expect(hits.length, `expected >= 1 log hit from logger module ${mod}`).toBeGreaterThanOrEqual(
        1
      );
      const serialized = JSON.stringify(hits);
      for (const sentinel of piiSentinels) {
        expect(serialized, `PII sentinel leaked by logger module ${mod}`).not.toContain(sentinel);
      }
    }
  });
});
