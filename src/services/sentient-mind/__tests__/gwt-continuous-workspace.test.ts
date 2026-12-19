import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AmbientState, AmbientSyncRequest } from '../../ambient-mode/types.js';
import * as ambientStateManager from '../../ambient-mode/ambient-state-manager.js';
import { ambientMode, buildAmbientModeInjection } from '../../ambient-mode/index.js';
import * as bgHold from '../../../utils/minor-care-background-hold.js';
import * as firestoreUtils from '../../../utils/firestore-utils.js';
import { competeInGlobalWorkspace, formatGlobalWorkspacePrompt } from '../gwt-competition.js';
import {
  feedAmbientSyncToGlobalWorkspace,
  loadGlobalWorkspaceContinuity,
} from '../gwt-workspace-runtime.js';

function createMockFirestore(): {
  db: Firestore;
  store: Map<string, Record<string, unknown>>;
} {
  const store = new Map<string, Record<string, unknown>>();
  const makeDoc = (path: string) => ({
    collection: (sub: string) => ({
      doc: (id: string) => makeDoc(`${path}/${sub}/${id}`),
    }),
    get: async () => ({
      exists: store.has(path),
      data: () => store.get(path),
    }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (store.get(path) ?? {}) : {};
      store.set(path, { ...prev, ...data });
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDoc(`${name}/${id}`),
    }),
  } as unknown as Firestore;
  return { db, store };
}

function makeAmbientState(overrides: Partial<AmbientState> = {}): AmbientState {
  return {
    userId: 'u_gwt_1',
    updatedAt: '2026-12-18T23:30:00Z',
    timezone: 'America/New_York',
    localTime: '23:30',
    timeOfDay: 'late_night',
    deviceType: 'ios',
    deviceActive: true,
    locationType: 'home',
    ...overrides,
  };
}

describe('Continuous Global Workspace Architecture (GWT)', () => {
  afterEach(() => {
    delete process.env.SENTIENT_GWT_CONTINUOUS_MIND;
    vi.restoreAllMocks();
  });

  it('runs winner-take-all lateral inhibition across specialists and suppresses ignition during DND/meetings', () => {
    const nowIso = '2026-12-18T23:30:00Z';
    const snapshot = competeInGlobalWorkspace({
      ambientState: makeAmbientState({
        locationType: 'gym',
        timeOfDay: 'late_night',
        deviceActive: true,
      }),
      stress: 0.65,
      energy: 0.35,
      cognitiveLoad: 0.4,
      activeIntentions: [],
      priorSnapshot: null,
      nowIso,
    });

    // Late-night somatic proposal beats gym ambient proposal via lateral inhibition
    expect(snapshot.ignited?.specialist).toBe('somatic');
    expect(snapshot.ignited?.id).toBe('somatic-late-night');
    expect(snapshot.subconsciousBuffer.some((p) => p.id === 'ambient-workout')).toBe(true);
    expect(snapshot.totalIgnitions).toBe(1);

    // DND boundary raises dynamic ignition threshold and suppresses broadcast
    const dndSnapshot = competeInGlobalWorkspace({
      ambientState: makeAmbientState({ doNotDisturbEnabled: true }),
      stress: 0.65,
      energy: 0.35,
      cognitiveLoad: 0.4,
      activeIntentions: [],
      priorSnapshot: null,
      nowIso,
    });
    expect(dndSnapshot.ignitionThreshold).toBeGreaterThanOrEqual(0.9);
    expect(dndSnapshot.ignited).toBeNull();
    expect(dndSnapshot.subconsciousBuffer.length).toBeGreaterThanOrEqual(1);

    // Stale ignited snapshot (> 24h old) produces empty prompt
    const staleMs = Date.parse(nowIso) + 26 * 3_600_000;
    expect(formatGlobalWorkspacePrompt(snapshot, staleMs)).toBe('');
  });

  it('maintains byte-identical flag-off parity and fails closed for minors', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockImplementation(async (uid) => uid === 'u_minor');
    const { db, store } = createMockFirestore();
    const request: AmbientSyncRequest = {
      userId: 'u_off',
      state: makeAmbientState({ userId: 'u_off' }),
    };

    // Flag off: zero writes, returns null/empty
    expect(await feedAmbientSyncToGlobalWorkspace(request, db, {})).toBeNull();
    expect(await loadGlobalWorkspaceContinuity('u_off', db, {})).toBe('');
    expect(store.size).toBe(0);

    // Minor account with flag on: fail-closed with zero writes
    const envOn = { SENTIENT_GWT_CONTINUOUS_MIND: 'on' };
    const minorReq: AmbientSyncRequest = {
      userId: 'u_minor',
      state: makeAmbientState({ userId: 'u_minor' }),
    };
    expect(await feedAmbientSyncToGlobalWorkspace(minorReq, db, envOn)).toBeNull();
    expect(await loadGlobalWorkspaceContinuity('u_minor', db, envOn)).toBe('');
    expect(store.size).toBe(0);
  });

  it('wires real ambientMode.handleSync -> GWT persistence -> live buildAmbientModeInjection end to end', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db, store } = createMockFirestore();
    vi.spyOn(firestoreUtils, 'getFirestoreDb').mockReturnValue(db);
    vi.spyOn(ambientStateManager, 'handleAmbientSync').mockResolvedValue({
      success: true,
      syncedAt: '2026-12-18T23:30:00Z',
    } as never);
    vi.spyOn(ambientStateManager, 'buildAmbientContext').mockResolvedValue({
      hasAmbientData: false,
      insights: [],
      conversationStarters: [],
    } as never);

    // Flag OFF -> buildAmbientModeInjection returns null (byte-identical)
    expect(await buildAmbientModeInjection('u_gwt_e2e')).toBeNull();

    // Flag ON -> real ambientMode.handleSync feeds GWT, promotes intention, and
    // buildAmbientModeInjection surfaces the ignited continuity cue on next call
    process.env.SENTIENT_GWT_CONTINUOUS_MIND = 'on';
    const syncReq: AmbientSyncRequest = {
      userId: 'u_gwt_e2e',
      state: makeAmbientState({ userId: 'u_gwt_e2e' }),
    };
    await ambientMode.handleSync(syncReq);
    // Allow non-blocking GWT microtask chain to finish
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 15);
    });

    expect(store.has('bogle_users/u_gwt_e2e/frontier_cognitive/gwt_workspace')).toBe(true);
    expect(store.has('bogle_users/u_gwt_e2e/frontier_cognitive/state')).toBe(true);

    const injection = await buildAmbientModeInjection('u_gwt_e2e');
    expect(injection).not.toBeNull();
    expect(injection?.content).toContain('CONTINUOUS GLOBAL WORKSPACE');
    expect(injection?.content).toContain('Still up late');
  });
});
