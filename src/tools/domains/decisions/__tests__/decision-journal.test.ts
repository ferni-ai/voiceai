import { afterEach, describe, expect, it, vi } from 'vitest';
import { getToolDefinitions } from '../index.js';
import { getDecisionJournalPort, setDecisionJournalPort } from '../journal-port.js';
import { firestoreDecisionJournalPort } from '../../../../services/stores/decision-journal-store.js';

const { dbState } = vi.hoisted(() => ({
  dbState: { current: null as unknown },
}));

vi.mock('../../../../utils/firestore-utils.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../utils/firestore-utils.js')>();
  return {
    ...actual,
    getFirestoreDb: () => dbState.current,
  };
});

describe('decision journal tools & Firestore adapter', () => {
  const originalPort = getDecisionJournalPort();

  afterEach(() => {
    setDecisionJournalPort(originalPort);
    dbState.current = null;
  });

  it('returns success: false from logDecision when persistence returns false', async () => {
    setDecisionJournalPort({
      save: async () => false,
      recordOutcome: async () => false,
      list: async () => [],
    });

    const defs = await getToolDefinitions();
    const logDef = defs.find((d) => d.id === 'logDecision')!;
    const tool = logDef.create({
      userId: 'u_dec',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    } as never) as { execute: (args: Record<string, unknown>) => Promise<Record<string, unknown>> };

    const res = await tool.execute({ decision: 'Switch teams' });
    expect(res.success).toBe(false);
    expect(String(res.error)).toContain("couldn't save");
  });

  it('reports truthfully from reflectOnPastDecisions when recordOutcome returns false vs true', async () => {
    const recordOutcome = vi.fn(async () => false);
    setDecisionJournalPort({
      save: async () => true,
      recordOutcome,
      list: async () => [],
    });

    const defs = await getToolDefinitions();
    const reflectDef = defs.find((d) => d.id === 'reflectOnPastDecisions')!;
    const tool = reflectDef.create({
      userId: 'u_dec',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    } as never) as { execute: (args: Record<string, unknown>) => Promise<string> };

    const missing = await tool.execute({
      decisionId: 'dec_missing',
      outcome: 'good',
      lessonsLearned: 'Move faster',
    });
    expect(missing).toContain("couldn't find that saved decision");

    recordOutcome.mockResolvedValueOnce(true);
    const updated = await tool.execute({
      decisionId: 'dec_real',
      outcome: 'good',
      lessonsLearned: 'Move faster',
    });
    expect(updated).toContain('Recorded your post-mortem update');
  });

  it('rejects path-traversal and unknown decisionIds in firestoreDecisionJournalPort without creating phantom docs', async () => {
    const docs = new Map<string, Record<string, unknown>>();
    const setSpy = vi.fn(async (path: string, data: Record<string, unknown>) => {
      docs.set(path, data);
    });
    const updateSpy = vi.fn(async (path: string, data: Record<string, unknown>) => {
      docs.set(path, { ...(docs.get(path) ?? {}), ...data });
    });

    dbState.current = {
      collection: (root: string) => ({
        doc: (uid: string) => ({
          collection: (sub: string) => ({
            doc: (id: string) => {
              const path = `${root}/${uid}/${sub}/${id}`;
              return {
                get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
                set: (data: Record<string, unknown>) => setSpy(path, data),
                update: (data: Record<string, unknown>) => updateSpy(path, data),
              };
            },
          }),
        }),
      }),
    };

    // Traversal ID rejected before touching Firestore.
    const traversal = await firestoreDecisionJournalPort.recordOutcome(
      'u1',
      '../../u2/decision_journal/stolen',
      { outcome: 'bad' }
    );
    expect(traversal).toBe(false);
    expect(setSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();

    // Unknown ID returns false and does not create a phantom outcome-only doc.
    const unknown = await firestoreDecisionJournalPort.recordOutcome('u1', 'dec_does_not_exist', {
      outcome: 'good',
    });
    expect(unknown).toBe(false);
    expect(docs.size).toBe(0);

    // Saved decision updates cleanly.
    const saved = await firestoreDecisionJournalPort.save('u1', {
      id: 'dec_valid_1',
      decision: 'Take sabbatical',
      category: 'career',
      rationale: null,
      expectedOutcome: null,
      confidence: 8,
      status: 'active',
      createdAt: '2026-12-16T00:00:00Z',
      reviewAt: '2027-01-15T00:00:00Z',
      outcome: null,
    });
    expect(saved).toBe(true);
    const updated = await firestoreDecisionJournalPort.recordOutcome('u1', 'dec_valid_1', {
      outcome: 'good',
      lessonsLearned: 'Worth it',
    });
    expect(updated).toBe(true);
    expect(docs.get('bogle_users/u1/decision_journal/dec_valid_1')?.status).toBe('reviewed');
  });
});
