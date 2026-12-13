/**
 * Use cases for canonical OntologyEntity lifecycle: create/upsert, update,
 * and transactional merge-with-redirect (`mergedIntoId`).
 *
 * Strictly gated by `ONTOLOGY_CORE` (off by default: zero reads/writes when off).
 * Depends only on pure domain modules and the `OntologyEntityStore` port
 * (zero Firestore imports — memory-purity invariant).
 * Logs only opaque IDs, counts, ops, and enum reasons (zero PII).
 *
 * @module memory/ontology/use-cases/entity-writer
 */

import { createHash } from 'node:crypto';
import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  entityRejectionReason,
  resolveEntityKey,
  type CoreEntityType,
  type EntityJunkReason,
  type OntologyEntity,
} from '../domain/entity.js';
import { asEntityId, type EntityId } from '../domain/primitives.js';
import type { OntologyEntityStore } from '../ports/ontology-store.js';
import {
  buildCreatedEntity,
  buildPatchedEntity,
  buildUpdatedFromUpsert,
  type UpdateEntityPatch,
  type UpsertEntityInput,
} from './entity-merge-helpers.js';
import {
  MAX_REDIRECT_HOPS,
  buildMergeBatch,
  isValidMemberUserId,
  ontologyCoreEnabled,
  resolveEntityByName,
  resolveEntityRedirect,
  resolveRedirectInTx,
  type RedirectResolutionResult,
  type ResolveEntityByNameOptions,
} from './entity-redirect.js';

export {
  MAX_REDIRECT_HOPS,
  ontologyCoreEnabled,
  resolveEntityByName,
  resolveEntityRedirect,
  type RedirectResolutionResult,
  type ResolveEntityByNameOptions,
  type UpdateEntityPatch,
  type UpsertEntityInput,
};

const log = createLogger({ module: 'ontology-entity-writer' });

/** Deterministic opaque EntityId derived from canonicalKey (never carries raw PII). */
export function deriveEntityId(type: CoreEntityType, canonicalKey: string): EntityId {
  if (type === 'self') return asEntityId('self');
  return asEntityId(`ent_${createHash('sha256').update(canonicalKey).digest('hex').slice(0, 20)}`);
}

export interface MergeEntitiesOptions {
  readonly at?: Date;
  readonly env?: Env;
}

export type EntityWriteRefusal =
  | 'disabled'
  | 'not_member'
  | 'erased'
  | 'junk'
  | 'persona'
  | 'invalid'
  | 'not_found'
  | 'forgotten'
  | 'same_entity'
  | 'cannot_merge_self'
  | 'redirect_cycle'
  | 'broken_redirect'
  | 'max_hops_exceeded';

export type UpsertEntityResult =
  | {
      readonly ok: true;
      readonly op: 'created' | 'updated';
      readonly entity: OntologyEntity;
      readonly redirectedFromId: EntityId | null;
    }
  | {
      readonly ok: false;
      readonly reason: EntityWriteRefusal;
      readonly junkReason?: EntityJunkReason;
    };

export type UpdateEntityResult =
  | {
      readonly ok: true;
      readonly entity: OntologyEntity;
      readonly redirectedFromId: EntityId | null;
    }
  | {
      readonly ok: false;
      readonly reason: EntityWriteRefusal;
      readonly junkReason?: EntityJunkReason;
    };

export type MergeEntitiesResult =
  | {
      readonly ok: true;
      readonly op: 'merged' | 'noop';
      readonly winner: OntologyEntity;
      readonly loser: OntologyEntity;
      readonly repointedIds: readonly EntityId[];
    }
  | { readonly ok: false; readonly reason: EntityWriteRefusal };

/** Creates a new `OntologyEntity` or resolves and updates an existing one atomically. */
export async function upsertEntity(
  store: OntologyEntityStore,
  userId: string,
  input: UpsertEntityInput,
  env: Env = process.env
): Promise<UpsertEntityResult> {
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };

  const cleanedName = input.canonicalName.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const junkReason = entityRejectionReason(cleanedName, input.type, {
    statedRelation: input.statedRelation,
  });
  if (junkReason !== null) {
    const reason = junkReason === 'persona' ? 'persona' : 'junk';
    log.debug({ uid: userId, type: input.type, reason, junkReason }, 'Rejected entity proposal');
    return { ok: false, reason, junkReason };
  }

  const canonicalKey = resolveEntityKey(input.type, cleanedName);
  if (!canonicalKey) return { ok: false, reason: 'invalid' };
  const derivedId = deriveEntityId(input.type, canonicalKey);
  const nowIso = (input.at ?? new Date()).toISOString();

  return store.runTransaction(async (tx): Promise<UpsertEntityResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const found =
      (await tx.getByCanonicalKey(userId, canonicalKey)) ?? (await tx.getById(userId, derivedId));

    if (found) {
      const resolved = await resolveRedirectInTx(tx, userId, found);
      if (!resolved.ok) return { ok: false, reason: resolved.reason };
      if (resolved.entity.forgottenAt !== null) return { ok: false, reason: 'forgotten' };
      const redirectedFromId = resolved.hops > 0 ? found.id : null;
      const updated = buildUpdatedFromUpsert(
        resolved.entity,
        input,
        cleanedName,
        redirectedFromId !== null,
        nowIso
      );
      if (!updated) return { ok: false, reason: 'invalid' };
      tx.save(userId, updated);
      log.info(
        { uid: userId, entityId: updated.id, op: 'updated', redirected: redirectedFromId !== null },
        'Ontology entity updated'
      );
      return { ok: true, op: 'updated', entity: updated, redirectedFromId };
    }

    const created = buildCreatedEntity(
      { userId, derivedId, canonicalKey, cleanedName, nowIso },
      input
    );
    if (!created) return { ok: false, reason: 'invalid' };
    tx.save(userId, created);
    log.info(
      { uid: userId, entityId: created.id, op: 'created', type: created.type },
      'Ontology entity created'
    );
    return { ok: true, op: 'created', entity: created, redirectedFromId: null };
  });
}

/** Updates an existing `OntologyEntity` by ID (following any redirect chain safely). */
export async function updateEntity(
  store: OntologyEntityStore,
  userId: string,
  entityId: EntityId,
  patch: UpdateEntityPatch,
  env: Env = process.env
): Promise<UpdateEntityResult> {
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  const nowIso = (patch.at ?? new Date()).toISOString();

  return store.runTransaction(async (tx): Promise<UpdateEntityResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const initial = await tx.getById(userId, entityId);
    if (!initial) return { ok: false, reason: 'not_found' };
    const resolved = await resolveRedirectInTx(tx, userId, initial);
    if (!resolved.ok) return { ok: false, reason: resolved.reason };
    const target = resolved.entity;
    if (target.forgottenAt !== null) return { ok: false, reason: 'forgotten' };

    let nextName = target.canonicalName;
    if (patch.canonicalName !== undefined) {
      const cleaned = patch.canonicalName.normalize('NFKC').replace(/\s+/g, ' ').trim();
      const junkReason = entityRejectionReason(cleaned, target.type, {
        statedRelation: patch.statedRelation,
      });
      if (junkReason !== null) {
        return { ok: false, reason: junkReason === 'persona' ? 'persona' : 'junk', junkReason };
      }
      nextName = cleaned;
    }

    const updated = buildPatchedEntity(target, nextName, patch, nowIso);
    if (!updated) return { ok: false, reason: 'invalid' };
    tx.save(userId, updated);
    const redirectedFromId = resolved.hops > 0 ? initial.id : null;
    log.info(
      { uid: userId, entityId: updated.id, op: 'updated', redirected: redirectedFromId !== null },
      'Ontology entity patched'
    );
    return { ok: true, entity: updated, redirectedFromId };
  });
}

/**
 * Non-destructive transactional merge-with-redirect (Invariant E4):
 * Sets `mergedIntoId = finalWinner.id` on `loser`, folds loser's aliases/labels/URIs/salience
 * onto `finalWinner`, records `mergedFromIds`, and compresses any prior redirects pointing at
 * `loser` directly to `finalWinner` inside one atomic transaction.
 */
export async function mergeEntities(
  store: OntologyEntityStore,
  userId: string,
  loserId: EntityId,
  winnerId: EntityId,
  opts: MergeEntitiesOptions = {}
): Promise<MergeEntitiesResult> {
  const env = opts.env ?? process.env;
  if (!ontologyCoreEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };
  if (loserId === winnerId) return { ok: false, reason: 'same_entity' };
  const nowIso = (opts.at ?? new Date()).toISOString();

  return store.runTransaction(async (tx): Promise<MergeEntitiesResult> => {
    if (await tx.isAccountErased(userId)) return { ok: false, reason: 'erased' };
    const loser = await tx.getById(userId, loserId);
    const winner = await tx.getById(userId, winnerId);
    if (!loser || !winner) return { ok: false, reason: 'not_found' };
    if (loser.type === 'self') return { ok: false, reason: 'cannot_merge_self' };
    if (loser.forgottenAt !== null || winner.forgottenAt !== null) {
      return { ok: false, reason: 'forgotten' };
    }

    const resolvedWinner = await resolveRedirectInTx(tx, userId, winner);
    if (!resolvedWinner.ok) return { ok: false, reason: resolvedWinner.reason };
    const finalWinner = resolvedWinner.entity;
    if (finalWinner.forgottenAt !== null) return { ok: false, reason: 'forgotten' };
    if (finalWinner.id === loser.id) {
      log.warn(
        { uid: userId, loserId: loser.id, winnerId: winner.id, reason: 'redirect_cycle' },
        'Refused entity merge that would create a redirect cycle'
      );
      return { ok: false, reason: 'redirect_cycle' };
    }
    if (loser.mergedIntoId === finalWinner.id) {
      return { ok: true, op: 'noop', winner: finalWinner, loser, repointedIds: [] };
    }

    const priorRedirects = await tx.listMergedInto(userId, loser.id);
    const merged = buildMergeBatch(finalWinner, loser, priorRedirects, nowIso);
    if (!merged) return { ok: false, reason: 'invalid' };
    for (const doc of [merged.winner, merged.loser, ...merged.repointed]) tx.save(userId, doc);

    const repointedIds = merged.repointed.map((doc) => doc.id);
    log.info(
      {
        uid: userId,
        loserId: loser.id,
        winnerId: finalWinner.id,
        repointedCount: repointedIds.length,
        op: 'merged',
      },
      'Ontology entities merged with redirect'
    );
    return { ok: true, op: 'merged', winner: merged.winner, loser: merged.loser, repointedIds };
  });
}
