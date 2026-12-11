/**
 * L1 Firestore action adapter for canonical MEMORY_VIEW: implements confirm,
 * correct (AGM belief revision), retract (AGM contraction with dependent
 * cascade), and hard_forget (PR 1.2 forget-cascade + persisted
 * forgetGeneration bump). Never logs PII.
 *
 * @module memory/storage/canonical-memory-view-actions
 */

import type { Firestore } from '@google-cloud/firestore';
import { createLogger } from '../../utils/safe-logger.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { cleanForFirestore, safeUpdate } from '../../utils/safe-firestore.js';
import { normalizeValue, toClaim, type OntologyClaim } from '../facts/fact.js';
import { forgetTokens, isForgotten, storedTopic } from '../domain/forgotten.js';
import { addForgottenTopic, bumpForgetGeneration } from '../adapters/firestore/forgotten-store.js';
import { runForgetHardDeleteCascade } from '../adapters/firestore/forget-cascade.js';
import { credentialCategory } from '../spoken-credential.js';
import type {
  CanonicalActionResult,
  CanonicalActionStore,
} from '../../intelligence/memory-view/canonical-actions.js';
import {
  buildCorrectedClaim,
  collectTransitiveDependents,
  deterministicClaimId,
  isEditableClaim,
  laterIso,
} from './canonical-memory-view-helpers.js';

const log = createLogger({ module: 'CanonicalMemoryViewActions' });
const MAX_CLAIMS = 500;
const MIN_TOPIC_WORDS = 2;

async function readClaim(db: Firestore, userId: string, id: string): Promise<OntologyClaim | null> {
  const snap = await db.collection('bogle_users').doc(userId).collection('facts').doc(id).get();
  return snap.exists ? toClaim(snap.id, snap.data() as Record<string, unknown>) : null;
}

async function hardForgetClaimDoc(
  db: Firestore,
  userId: string,
  id: string
): Promise<{ found: boolean; forgetGeneration?: number }> {
  const claim = await readClaim(db, userId, id);
  if (!claim) return { found: false };
  const subjectText =
    claim.subjectId && claim.subjectId !== 'self'
      ? claim.subjectId.replace(/^[^:_-]+[:_-]/, '').replace(/[_-]+/g, ' ')
      : '';
  const rawText = [subjectText, claim.value].filter(Boolean).join(' ');
  const specific = forgetTokens(rawText).filter((w) => w.length >= 3);
  const topic = specific.length >= MIN_TOPIC_WORDS ? storedTopic(specific.join(' ')) : '';
  const valueLower = claim.value.trim().toLowerCase();
  const about = (text: string): boolean =>
    (topic ? isForgotten(text, [topic]) : false) ||
    (valueLower.length >= 3 && text.toLowerCase().includes(valueLower));

  const userRef = db.collection('bogle_users').doc(userId);
  const snap = await userRef.collection('facts').doc(id).get();
  const rawData = (snap.data() as Record<string, unknown> | undefined) ?? {
    sourceRefs: claim.sourceRefs,
  };
  await userRef.collection('facts').doc(id).delete();
  const c = await runForgetHardDeleteCascade(db, userId, about, [
    { collection: 'facts', id: claim.id, data: rawData },
  ]);
  if (topic) {
    await addForgottenTopic(db, userId, topic, rawText).catch((err: unknown) => {
      log.warn({ error: String(err) }, 'Could not record narrow forgotten topic on hard_forget');
    });
  }
  const gen = await bumpForgetGeneration(db, userId);
  const forgetGeneration = typeof gen === 'number' ? gen : undefined;
  const cascadedTotal =
    c.facts +
    c.sourceRefs +
    c.worldFacts +
    c.summaries +
    c.embeddings +
    c.openLoops +
    c.teammateNotes;
  log.info(
    { op: 'hard_forget', cascadedTotal, forgetGeneration: forgetGeneration ?? -1 },
    'Completed canonical claim hard_forget cascade'
  );
  return { found: true, ...(forgetGeneration !== undefined && { forgetGeneration }) };
}

async function confirmClaimDoc(
  db: Firestore,
  userId: string,
  id: string,
  at: string
): Promise<boolean> {
  const claim = await readClaim(db, userId, id);
  if (!isEditableClaim(claim)) return false;
  const ref = db.collection('bogle_users').doc(userId).collection('facts').doc(id);
  await safeUpdate(ref, {
    confirmationState: 'confirmed_by_caller',
    epistemicState: 'corroborated',
    provenance: 'user_said',
    confidence: Math.max(claim.confidence, 0.95),
    lastConfirmedAt: at,
    contradictsIds: [],
    belief: {
      mean: Math.max(claim.belief.mean, 0.95),
      variance: Math.min(claim.belief.variance, 0.015),
      observationCount: claim.belief.observationCount + 1,
      calibrationBucket: 'direct_confirmed',
    },
  });
  log.info({ op: 'confirm', updated: true }, 'Confirmed canonical claim');
  return true;
}

async function correctClaimDoc(
  db: Firestore,
  userId: string,
  id: string,
  value: string,
  at: string
): Promise<CanonicalActionResult> {
  const old = await readClaim(db, userId, id);
  if (!isEditableClaim(old)) return { kind: 'not-found' };
  if (credentialCategory(old.attribute, value) !== null) {
    await hardForgetClaimDoc(db, userId, id);
    log.info(
      { op: 'correct', reason: 'credential' },
      'Rejected credential correction; hard-forgot claim'
    );
    return { kind: 'not-kept', reason: 'credential' };
  }
  const normalized = normalizeValue(old.attribute, value);
  if (normalized === null) {
    return { kind: 'invalid', reason: 'value is not valid for this memory field' };
  }
  const newId = deterministicClaimId(old.id, normalized, at);
  const closeAt = old.validFrom ? laterIso(at, old.validFrom) : at;
  const col = db.collection('bogle_users').doc(userId).collection('facts');
  const oldPatch = cleanForFirestore({
    validTo: closeAt,
    retiredAt: at,
    supersededBy: newId,
    epistemicState: 'superseded',
    agmLastOp: 'REV',
  });
  const nextBody = cleanForFirestore(buildCorrectedClaim(old, normalized, at));
  await db.runTransaction(async (tx) => {
    tx.update(col.doc(old.id), oldPatch);
    tx.set(col.doc(newId), nextBody);
  });
  const gen = await bumpForgetGeneration(db, userId);
  const forgetGeneration = typeof gen === 'number' ? gen : undefined;
  log.info({ op: 'correct', replaced: true }, 'Applied AGM revision correction to canonical claim');
  return {
    kind: 'done',
    replacedBy: newId,
    ...(forgetGeneration !== undefined && { forgetGeneration }),
  };
}

async function retractClaimDoc(
  db: Firestore,
  userId: string,
  id: string,
  at: string
): Promise<boolean> {
  const col = db.collection('bogle_users').doc(userId).collection('facts');
  const target = await readClaim(db, userId, id);
  if (
    !target ||
    target.forgottenAt !== null ||
    target.retractedByUser ||
    target.epistemicState === 'retracted'
  ) {
    return false;
  }
  const snap = await col.limit(MAX_CLAIMS).get();
  const all = new Map<string, OntologyClaim>();
  for (const d of snap.docs) {
    const parsed = toClaim(d.id, d.data());
    if (parsed) all.set(parsed.id, parsed);
  }
  const toRetract = [id, ...collectTransitiveDependents(id, all)];
  const batch = db.batch();
  const patch = cleanForFirestore({
    epistemicState: 'retracted',
    retractedByUser: true,
    retiredAt: at,
    validTo: target.validTo ?? at,
    agmLastOp: 'CON',
  });
  for (const claimId of toRetract) batch.update(col.doc(claimId), cleanForFirestore(patch));
  await batch.commit();
  await bumpForgetGeneration(db, userId);
  log.info({ op: 'retract', retractedCount: toRetract.length }, 'Retracted canonical claim');
  return true;
}

const predDoc = (db: Firestore, userId: string, id: string) =>
  db.collection('bogle_users').doc(userId).collection('ontology_predictions').doc(id);

async function updatePredStatus(
  db: Firestore | null,
  userId: string,
  id: string,
  status: string,
  at: string,
  bump: boolean
): Promise<boolean> {
  if (!db) return false;
  const ref = predDoc(db, userId, id);
  if (!(await ref.get()).exists) return false;
  await safeUpdate(ref, { status, updatedAt: at });
  if (bump) await bumpForgetGeneration(db, userId);
  return true;
}

export function createCanonicalMemoryViewActionStore(
  getDb: () => Firestore | null = getFirestoreDb
): CanonicalActionStore {
  return {
    confirmClaim: async (u, id, at) => {
      const db = getDb();
      return db ? confirmClaimDoc(db, u, id, at) : false;
    },
    correctClaim: async (u, id, val, at) => {
      const db = getDb();
      return db ? correctClaimDoc(db, u, id, val, at) : { kind: 'not-found' };
    },
    retractClaim: async (u, id, at) => {
      const db = getDb();
      return db ? retractClaimDoc(db, u, id, at) : false;
    },
    hardForgetClaim: async (u, id) => {
      const db = getDb();
      return db ? hardForgetClaimDoc(db, u, id) : { found: false };
    },
    confirmPrediction: (u, id, at) => updatePredStatus(getDb(), u, id, 'confirmed', at, false),
    retractPrediction: (u, id, at) =>
      updatePredStatus(getDb(), u, id, 'dismissed_by_user', at, true),
    hardForgetPrediction: async (u, id) => {
      const db = getDb();
      if (!db || !(await predDoc(db, u, id).get()).exists) return { found: false };
      await predDoc(db, u, id).delete();
      const gen = await bumpForgetGeneration(db, u);
      return { found: true, ...(typeof gen === 'number' && { forgetGeneration: gen }) };
    },
  };
}
