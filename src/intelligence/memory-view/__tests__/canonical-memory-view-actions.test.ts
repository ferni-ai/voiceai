import { describe, expect, it, vi } from 'vitest';
import { applyKnownAction } from '../actions.js';
import { toClaim } from '../../../memory/facts/fact.js';
import { readCanonicalRecallFacts } from '../../../memory/recall/one-store-reader.js';
import {
  createFakeFirestore,
  makeActionStore,
  NOW,
  seedClaim,
  UID,
} from './canonical-firestore-double.js';

vi.mock('../../../memory/retrieval/conversation-index.js', () => ({
  removeConversationDocument: vi.fn(async () => undefined),
}));
vi.mock('../../../memory/retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: vi.fn(async () => undefined),
}));

describe('MEMORY_VIEW canonical actions (R7)', () => {
  it('executes confirm, correct (AGM revision), retract (with dependent cascade), and hard_forget (forget-cascade + persisted forgetGeneration bump)', async () => {
    const db = createFakeFirestore();
    seedClaim(db, 'c_confirm');
    seedClaim(db, 'c_correct', { attribute: 'city', value: 'Lives in Austin' });
    seedClaim(db, 'c_retract', { attribute: 'habit', value: 'Plays chess every Tuesday' });
    seedClaim(db, 'c_retract_dep', {
      attribute: 'preference',
      value: 'Enjoys local chess clubs',
      derivedFromIds: ['c_retract'],
    });
    seedClaim(db, 'c_forget', {
      attribute: 'pet',
      value: 'Adopted Biscuit from cedar shelter',
      sourceRefs: ['dynamic_facts:df_biscuit'],
    });
    db.docs.set(`bogle_users/${UID}/dynamic_facts/df_biscuit`, {
      value: 'Adopted Biscuit from cedar shelter',
    });
    db.docs.set(`bogle_users/${UID}/world_facts/wf_biscuit`, {
      subject: 'Sam Rivera',
      attribute: 'pet',
      value: 'Adopted Biscuit from cedar shelter',
      validTo: null,
    });
    db.docs.set(`bogle_users/${UID}/summaries/sum_1`, {
      summary: 'Talked about Adopted Biscuit from cedar shelter',
    });
    db.docs.set(`bogle_users/${UID}/open_loops/ol_1`, {
      topic: 'Check on adopted Biscuit from cedar shelter',
    });
    db.docs.set(`bogle_users/${UID}/teammate_notes/tn_1`, {
      text: 'Sam Rivera Adopted Biscuit from cedar shelter',
    });

    const actionStore = makeActionStore(db);

    // 1. confirm
    const confirmed = await applyKnownAction(
      UID,
      { kind: 'claim', id: 'c_confirm' },
      { action: 'confirm' },
      { store: actionStore, now: NOW }
    );
    expect(confirmed).toEqual({ kind: 'done' });
    const confirmedRaw = db.docs.get(`bogle_users/${UID}/facts/c_confirm`);
    const confirmedDoc = confirmedRaw ? toClaim('c_confirm', confirmedRaw) : null;
    expect(confirmedDoc?.confirmationState).toBe('confirmed_by_caller');
    expect(confirmedDoc?.epistemicState).toBe('corroborated');
    expect(confirmedDoc?.contradictsIds).toEqual([]);
    expect(confirmedDoc?.belief.calibrationBucket).toBe('direct_confirmed');

    // 2. correct (AGM revision)
    const corrected = await applyKnownAction(
      UID,
      { kind: 'claim', id: 'c_correct' },
      { action: 'correct', value: 'Moved to Portland' },
      { store: actionStore, now: NOW }
    );
    expect(corrected.kind).toBe('done');
    const newId = corrected.kind === 'done' ? (corrected.replacedBy ?? '') : '';
    expect(newId).toMatch(/^clm_/);
    const oldRaw = db.docs.get(`bogle_users/${UID}/facts/c_correct`);
    const newRaw = db.docs.get(`bogle_users/${UID}/facts/${newId}`);
    const oldDoc = oldRaw ? toClaim('c_correct', oldRaw) : null;
    const newDoc = newRaw ? toClaim(newId, newRaw) : null;
    expect(oldDoc?.validTo).toBe(NOW.toISOString());
    expect(oldDoc?.epistemicState).toBe('superseded');
    expect(oldDoc?.supersededBy).toBe(newId);
    expect(newDoc?.value).toBe('Moved to Portland');
    expect(newDoc?.confirmationState).toBe('confirmed_by_caller');
    expect(newDoc?.supersedesIds).toEqual(['c_correct']);
    const recallAfterCorrect = readCanonicalRecallFacts(
      [
        { id: 'c_correct', data: oldRaw ?? {} },
        { id: newId, data: newRaw ?? {} },
      ],
      [],
      { nowMs: NOW.getTime() }
    );
    expect(recallAfterCorrect.facts.map((f) => f.value)).toEqual(['Moved to Portland']);

    // 3. retract (AGM contraction + dependent cascade)
    const retracted = await applyKnownAction(
      UID,
      { kind: 'claim', id: 'c_retract' },
      { action: 'retract' },
      { store: actionStore, now: NOW }
    );
    expect(retracted).toEqual({ kind: 'done' });
    const retractedRaw = db.docs.get(`bogle_users/${UID}/facts/c_retract`);
    const depRaw = db.docs.get(`bogle_users/${UID}/facts/c_retract_dep`);
    const retractedDoc = retractedRaw ? toClaim('c_retract', retractedRaw) : null;
    const depDoc = depRaw ? toClaim('c_retract_dep', depRaw) : null;
    expect(retractedDoc?.epistemicState).toBe('retracted');
    expect(retractedDoc?.retractedByUser).toBe(true);
    expect(depDoc?.epistemicState).toBe('retracted');
    const recallAfterRetract = readCanonicalRecallFacts(
      [
        { id: 'c_retract', data: retractedRaw ?? {} },
        { id: 'c_retract_dep', data: depRaw ?? {} },
      ],
      [],
      { nowMs: NOW.getTime() }
    );
    expect(recallAfterRetract.facts).toEqual([]);

    // 4. hard_forget (PR 1.2 forget-cascade + persisted forgetGeneration bump)
    const genBefore = Number(
      (db.docs.get(`bogle_users/${UID}/memory_state/forgotten`)?.generation as
        number | undefined) ?? 0
    );
    const forgotten = await applyKnownAction(
      UID,
      { kind: 'claim', id: 'c_forget' },
      { action: 'hard_forget' },
      { store: actionStore, now: NOW }
    );
    expect(forgotten.kind).toBe('done');
    const persistedGen = db.docs.get(`bogle_users/${UID}/memory_state/forgotten`)
      ?.generation as number;
    expect(persistedGen).toBeGreaterThan(genBefore);
    if (forgotten.kind === 'done') {
      expect(forgotten.forgetGeneration).toBe(persistedGen);
    }
    expect(db.docs.has(`bogle_users/${UID}/facts/c_forget`)).toBe(false);
    expect(db.docs.has(`bogle_users/${UID}/dynamic_facts/df_biscuit`)).toBe(false);
    expect(db.docs.has(`bogle_users/${UID}/world_facts/wf_biscuit`)).toBe(false);
    expect(db.docs.has(`bogle_users/${UID}/summaries/sum_1`)).toBe(false);
    expect(db.docs.has(`bogle_users/${UID}/open_loops/ol_1`)).toBe(false);
    expect(db.docs.has(`bogle_users/${UID}/teammate_notes/tn_1`)).toBe(false);
  });

  it('rejects credential correction and hard-forgets the claim', async () => {
    const db = createFakeFirestore();
    seedClaim(db, 'c_door', { attribute: 'other', value: 'front porch gate' });
    const res = await applyKnownAction(
      UID,
      { kind: 'claim', id: 'c_door' },
      { action: 'correct', value: 'door code is 4821' },
      { store: makeActionStore(db), now: NOW }
    );
    expect(res).toEqual({ kind: 'not-kept', reason: 'credential' });
    expect(db.docs.has(`bogle_users/${UID}/facts/c_door`)).toBe(false);
  });
});
