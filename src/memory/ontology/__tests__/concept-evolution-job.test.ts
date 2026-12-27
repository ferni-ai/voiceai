/**
 * Tests the flag-gated concept evolution hook inside `handleKnowledgeGraphConsolidation`
 * (`src/api/scheduled-jobs/knowledge-graph-jobs.ts`):
 * - `ONTOLOGY_CONCEPT_EVOLUTION=off`: byte-identical JSON payload, zero concept-store reads/writes.
 * - `ONTOLOGY_CONCEPT_EVOLUTION=on`: invokes `runWeeklyConceptEvolution` and includes summary stats.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  consolidationRun: vi.fn(),
  runWeeklyConceptEvolution: vi.fn(),
  firestoreOntologyConceptStore: vi.fn(),
  getAdminFirestore: vi.fn(),
}));

vi.mock('../../../services/outreach/minor-care-background-read.js', () => ({}));
vi.mock('../../../tasks/scheduled/knowledge-graph-jobs.js', () => ({
  ConsolidationJob: class {
    run = mocks.consolidationRun;
  },
}));
vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: mocks.getAdminFirestore,
}));
vi.mock('../adapters/firestore/index.js', () => ({
  firestoreOntologyConceptStore: mocks.firestoreOntologyConceptStore,
}));
vi.mock('../use-cases/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../use-cases/index.js')>();
  return {
    ...actual,
    runWeeklyConceptEvolution: mocks.runWeeklyConceptEvolution,
  };
});

import { handleKnowledgeGraphConsolidation } from '../../../api/scheduled-jobs/knowledge-graph-jobs.js';

function makeRes() {
  let body = '';
  const writeHead = vi.fn();
  const end = vi.fn((chunk?: string) => {
    body = chunk ?? '';
  });
  return {
    res: { writeHead, end },
    writeHead,
    json: () => JSON.parse(body) as Record<string, unknown>,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.consolidationRun.mockResolvedValue({
    processedUsers: 3,
    entitiesMerged: 2,
    entitiesDecayed: 1,
  });
  mocks.getAdminFirestore.mockReturnValue({ __fakeDb: true });
  mocks.firestoreOntologyConceptStore.mockReturnValue({ __fakeStore: true });
  mocks.runWeeklyConceptEvolution.mockResolvedValue({
    ok: true,
    clustersEvaluated: 0,
    promotedGlobalCount: 0,
    mergedCount: 0,
    rejectedKAnonymity: 0,
    rejectedPii: 0,
    rejectedCoherence: 0,
    rejectedCycle: 0,
    promotedConceptIds: [],
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('handleKnowledgeGraphConsolidation concept evolution hook', () => {
  it('is a byte-identical zero-read/zero-write no-op when ONTOLOGY_CONCEPT_EVOLUTION=off', async () => {
    vi.stubEnv('ONTOLOGY_CONCEPT_EVOLUTION', 'off');
    const { res, writeHead, json } = makeRes();

    await handleKnowledgeGraphConsolidation(res as never);

    expect(writeHead).toHaveBeenCalledWith(200, expect.anything());
    const payload = json();
    expect(payload.success).toBe(true);
    expect(payload.job).toBe('knowledge-graph-consolidation');
    expect(payload.stats).toEqual({
      processedUsers: 3,
      entitiesMerged: 2,
      entitiesDecayed: 1,
    });
    expect(mocks.getAdminFirestore).not.toHaveBeenCalled();
    expect(mocks.firestoreOntologyConceptStore).not.toHaveBeenCalled();
    expect(mocks.runWeeklyConceptEvolution).not.toHaveBeenCalled();
  });

  it('invokes weekly concept evolution and reports stats when ONTOLOGY_CONCEPT_EVOLUTION=on', async () => {
    vi.stubEnv('ONTOLOGY_CONCEPT_EVOLUTION', 'on');
    mocks.runWeeklyConceptEvolution.mockResolvedValue({
      ok: true,
      clustersEvaluated: 4,
      promotedGlobalCount: 1,
      mergedCount: 1,
      rejectedKAnonymity: 1,
      rejectedPii: 1,
      rejectedCoherence: 0,
      rejectedCycle: 0,
      promotedConceptIds: [],
    });
    const { res, writeHead, json } = makeRes();

    await handleKnowledgeGraphConsolidation(res as never);

    expect(writeHead).toHaveBeenCalledWith(200, expect.anything());
    expect(mocks.firestoreOntologyConceptStore).toHaveBeenCalledTimes(1);
    expect(mocks.runWeeklyConceptEvolution).toHaveBeenCalledTimes(1);
    expect(json().stats).toEqual({
      processedUsers: 3,
      entitiesMerged: 2,
      entitiesDecayed: 1,
      conceptEvolution: {
        clustersEvaluated: 4,
        promotedGlobalCount: 1,
        mergedCount: 1,
      },
    });
  });
});
