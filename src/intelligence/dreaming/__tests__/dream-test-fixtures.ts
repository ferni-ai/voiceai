/**
 * Shared fictional fixtures and in-memory port builders for Dreaming Engine tests.
 *
 * Fictional fixtures only: Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com.
 */

import { vi } from 'vitest';
import type {
  DreamClaimItem,
  DreamEpisodeItem,
  DreamHyperedgeItem,
  DreamSafetyPort,
  DreamSafetySnapshot,
  MicroDreamInput,
  MicroDreamPort,
  NightlyDreamInput,
  NightlyDreamPort,
  WeeklyDreamInput,
  WeeklyDreamPort,
} from '../index.js';

export const UID_SAM = 'u-sam-rivera';
export const UID_MIA = 'u-mia-rivera';
export const FLAG_ON = { FERNI_DREAMING: 'on' };
export const FLAG_OFF = { FERNI_DREAMING: 'off' };

export const BASE_SAFETY: DreamSafetySnapshot = {
  isAccountErased: false,
  isCrisisActive: false,
  isMinorHoldActive: false,
  isUserOptedOut: false,
  forgetGeneration: 3,
};

export function createSafetyPort(
  overrides: Partial<DreamSafetySnapshot> | (() => Promise<DreamSafetySnapshot>) = {}
): DreamSafetyPort & { readonly readSafetyState: ReturnType<typeof vi.fn> } {
  const impl =
    typeof overrides === 'function' ? overrides : async () => ({ ...BASE_SAFETY, ...overrides });
  return {
    readSafetyState: vi.fn(impl),
  };
}

export function makeClaim(partial: Partial<DreamClaimItem> & { id: string }): DreamClaimItem {
  return {
    subjectId: 'ent_sam',
    objectEntityId: null,
    attribute: 'city',
    normalizedValueHash: 'hash_austin_v1',
    domain: 'general',
    speaker: 'caller',
    epistemicState: 'asserted',
    confidence: 0.85,
    variance: 0.03,
    recordedAt: '2026-12-08T15:00:00.000Z',
    validFrom: '2026-12-08T15:00:00.000Z',
    validTo: null,
    editedByUser: false,
    contradictsIds: [],
    forgottenAt: null,
    ...partial,
  };
}

export function makeHyperedge(
  partial: Partial<DreamHyperedgeItem> & { id: string }
): DreamHyperedgeItem {
  return {
    eventConceptId: 'cnc_vet_visit',
    participantEntityIds: ['ent_sam', 'ent_biscuit'],
    domain: 'dates',
    lifecycle: 'upcoming',
    recordedAt: '2026-12-08T15:05:00.000Z',
    forgottenAt: null,
    ...partial,
  };
}

export function makeEpisode(partial: Partial<DreamEpisodeItem> & { id: string }): DreamEpisodeItem {
  return {
    sessionId: 'sess_sam_01',
    occurredAt: '2026-12-08T18:00:00.000Z',
    domains: ['work'],
    entityIds: ['ent_sam'],
    emotionTags: ['focused'],
    valence: 0.4,
    forgottenAt: null,
    ...partial,
  };
}

export function createMicroPort(input: MicroDreamInput) {
  return {
    loadCallReplay: vi.fn(async () => input),
    applyEntityEdgeLinks: vi.fn(
      async (_uid: string, updates: readonly unknown[]) => updates.length
    ),
    recordCueTriggers: vi.fn(async (_uid: string, triggers: readonly unknown[]) => triggers.length),
    emitEgoV2Patch: vi.fn(async () => true),
  } satisfies MicroDreamPort;
}

export function createNightlyPort(input: NightlyDreamInput) {
  return {
    loadNightlyInputs: vi.fn(async () => input),
    applyContradictionResolutions: vi.fn(
      async (_uid: string, resolutions: readonly unknown[]) => resolutions.length
    ),
    recordCrossDomainLinks: vi.fn(async (_uid: string, links: readonly unknown[]) => links.length),
    triggerPrewarm: vi.fn(async () => true),
  } satisfies NightlyDreamPort;
}

export function createWeeklyPort(input: WeeklyDreamInput) {
  return {
    loadWeeklyInputs: vi.fn(async () => input),
    recordLifeArcSynthesis: vi.fn(async () => true),
    invokeConceptEvolution: vi.fn(async (_uid: string, req: { candidateCount: number }) => ({
      invoked: true,
      candidatesEvaluated: req.candidateCount,
    })),
  } satisfies WeeklyDreamPort;
}
