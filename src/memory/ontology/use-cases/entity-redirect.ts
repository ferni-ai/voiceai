/**
 * Cycle-safe redirect chain resolution (`mergedIntoId`) and name-based lookup
 * for ontology entities.
 *
 * Strictly gated by `ONTOLOGY_CORE` (off by default: zero reads when off).
 * Depends only on pure domain modules and the `OntologyEntityStore` port.
 * Logs only opaque IDs, hop counts, and enum reasons (zero PII).
 *
 * @module memory/ontology/use-cases/entity-redirect
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { namesNoAccount } from '../../../utils/synthetic-user.js';
import {
  buildEntitySearchTokens,
  entityRejectionReason,
  normalizeEntityAliases,
  resolveEntityKey,
  toOntologyEntity,
  type CoreEntityType,
  type OntologyEntity,
} from '../domain/entity.js';
import type { EntityId } from '../domain/primitives.js';
import type { OntologyEntityStore, OntologyEntityTransaction } from '../ports/ontology-store.js';
import {
  dedupe,
  mergeExternalUris,
  mergeOpenLabels,
  mergeSalience,
  storedDoc,
} from './entity-merge-helpers.js';

const log = createLogger({ module: 'ontology-entity-redirect' });
const UID_RE = /^[\w:.@+-]{1,200}$/;

/** Maximum redirect hops followed before failing closed against runaway chains. */
export const MAX_REDIRECT_HOPS = 10;

export function ontologyCoreEnabled(env: Env = process.env): boolean {
  return flagOn('ONTOLOGY_CORE', env);
}

export function isValidMemberUserId(userId: string): boolean {
  return UID_RE.test(userId) && !userId.includes('..') && !namesNoAccount(userId);
}

export type RedirectResolutionResult =
  | { readonly status: 'disabled' }
  | { readonly status: 'not_found'; readonly chain: readonly EntityId[] }
  | {
      readonly status: 'resolved';
      readonly entity: OntologyEntity;
      readonly hops: number;
      readonly chain: readonly EntityId[];
    }
  | {
      readonly status: 'cycle_detected';
      readonly cycleAtId: EntityId;
      readonly chain: readonly EntityId[];
    }
  | {
      readonly status: 'max_hops_exceeded';
      readonly lastId: EntityId;
      readonly chain: readonly EntityId[];
    };

export type TxResolveOutcome =
  | { readonly ok: true; readonly entity: OntologyEntity; readonly hops: number }
  | {
      readonly ok: false;
      readonly reason: 'redirect_cycle' | 'broken_redirect' | 'max_hops_exceeded';
    };

async function stepTxRedirect(
  tx: OntologyEntityTransaction,
  userId: string,
  current: OntologyEntity,
  visited: Set<EntityId>,
  hops: number
): Promise<TxResolveOutcome> {
  if (current.mergedIntoId === null) return { ok: true, entity: current, hops };
  const nextId = current.mergedIntoId;
  if (visited.has(nextId)) {
    log.warn(
      { uid: userId, entityId: current.id, hops, reason: 'redirect_cycle' },
      'Entity redirect cycle detected'
    );
    return { ok: false, reason: 'redirect_cycle' };
  }
  if (hops >= MAX_REDIRECT_HOPS) {
    log.warn(
      { uid: userId, entityId: current.id, hops, reason: 'max_hops_exceeded' },
      'Entity redirect chain exceeded max hops'
    );
    return { ok: false, reason: 'max_hops_exceeded' };
  }
  const next = await tx.getById(userId, nextId);
  if (!next) {
    log.warn(
      { uid: userId, entityId: current.id, hops, reason: 'broken_redirect' },
      'Entity redirect target not found'
    );
    return { ok: false, reason: 'broken_redirect' };
  }
  visited.add(next.id);
  return stepTxRedirect(tx, userId, next, visited, hops + 1);
}

export async function resolveRedirectInTx(
  tx: OntologyEntityTransaction,
  userId: string,
  start: OntologyEntity
): Promise<TxResolveOutcome> {
  return stepTxRedirect(tx, userId, start, new Set<EntityId>([start.id]), 0);
}

async function stepStoreRedirect(
  store: OntologyEntityStore,
  userId: string,
  currentId: EntityId,
  state: { readonly visited: Set<EntityId>; readonly chain: EntityId[]; readonly hops: number }
): Promise<RedirectResolutionResult> {
  state.visited.add(currentId);
  state.chain.push(currentId);
  const entity = await store.getById(userId, currentId);
  if (!entity) return { status: 'not_found', chain: state.chain };
  if (entity.mergedIntoId === null) {
    return { status: 'resolved', entity, hops: state.hops, chain: state.chain };
  }
  if (state.visited.has(entity.mergedIntoId)) {
    log.warn(
      { uid: userId, entityId: entity.id, hops: state.hops, reason: 'redirect_cycle' },
      'Entity redirect cycle detected'
    );
    return {
      status: 'cycle_detected',
      cycleAtId: entity.mergedIntoId,
      chain: [...state.chain, entity.mergedIntoId],
    };
  }
  if (state.hops >= MAX_REDIRECT_HOPS) {
    log.warn(
      { uid: userId, entityId: entity.id, hops: state.hops, reason: 'max_hops_exceeded' },
      'Entity redirect chain exceeded max hops'
    );
    return { status: 'max_hops_exceeded', lastId: entity.id, chain: state.chain };
  }
  return stepStoreRedirect(store, userId, entity.mergedIntoId, {
    visited: state.visited,
    chain: state.chain,
    hops: state.hops + 1,
  });
}

/**
 * Resolves an `EntityId` by following any `mergedIntoId` redirect chain safely with a
 * visited-set cycle guard and bounded hop limit. Returns `{ status: 'disabled' }` with
 * zero store reads when `ONTOLOGY_CORE` is off.
 */
export async function resolveEntityRedirect(
  store: OntologyEntityStore,
  userId: string,
  entityId: EntityId,
  env: Env = process.env
): Promise<RedirectResolutionResult> {
  if (!ontologyCoreEnabled(env)) return { status: 'disabled' };
  if (!isValidMemberUserId(userId)) return { status: 'not_found', chain: [] };
  return stepStoreRedirect(store, userId, entityId, {
    visited: new Set<EntityId>(),
    chain: [],
    hops: 0,
  });
}

export interface ResolveEntityByNameOptions {
  readonly statedRelation?: string | null;
  readonly env?: Env;
}

/**
 * Resolves an entity by `(type, rawName)` using Unicode-safe `resolveEntityKey`,
 * following any `mergedIntoId` redirects safely. Returns `null` when `ONTOLOGY_CORE` is off.
 */
export async function resolveEntityByName(
  store: OntologyEntityStore,
  userId: string,
  type: CoreEntityType,
  rawName: string,
  opts: ResolveEntityByNameOptions = {}
): Promise<OntologyEntity | null> {
  const env = opts.env ?? process.env;
  if (!ontologyCoreEnabled(env) || !isValidMemberUserId(userId)) return null;
  if (entityRejectionReason(rawName, type, { statedRelation: opts.statedRelation }) !== null) {
    return null;
  }
  const key = resolveEntityKey(type, rawName);
  if (!key) return null;
  const found = await store.getByCanonicalKey(userId, key);
  if (!found) return null;
  if (found.mergedIntoId === null) return found.forgottenAt === null ? found : null;
  const resolved = await resolveEntityRedirect(store, userId, found.id, env);
  return resolved.status === 'resolved' && resolved.entity.forgottenAt === null
    ? resolved.entity
    : null;
}

export function buildMergeBatch(
  finalWinner: OntologyEntity,
  loser: OntologyEntity,
  priorRedirects: readonly OntologyEntity[],
  nowIso: string
): {
  readonly winner: OntologyEntity;
  readonly loser: OntologyEntity;
  readonly repointed: readonly OntologyEntity[];
} | null {
  const mergedAliases = normalizeEntityAliases(finalWinner.canonicalName, [
    ...finalWinner.aliases,
    loser.canonicalName,
    ...loser.aliases,
  ]);
  const mergedLabels = mergeOpenLabels(finalWinner.openLabels, loser.openLabels);
  if (!mergedLabels) return null;
  const mergedFromIds = dedupe([
    ...finalWinner.mergedFromIds,
    loser.id,
    ...loser.mergedFromIds,
  ]).filter((id): id is EntityId => id !== finalWinner.id);

  const updatedWinner = toOntologyEntity(
    finalWinner.id,
    storedDoc({
      ...finalWinner,
      aliases: mergedAliases,
      searchTokens: buildEntitySearchTokens(finalWinner.canonicalName, mergedAliases),
      conceptIds: dedupe([...finalWinner.conceptIds, ...loser.conceptIds]),
      openLabels: mergedLabels,
      domains: dedupe([...finalWinner.domains, ...loser.domains]),
      externalUris: mergeExternalUris(finalWinner.externalUris, loser.externalUris),
      salience: mergeSalience(finalWinner.salience, loser.salience, nowIso, 0),
      mergedFromIds,
      sourceRefs: dedupe([...finalWinner.sourceRefs, ...loser.sourceRefs]),
      updatedAt: nowIso,
    })
  );
  const updatedLoser = toOntologyEntity(
    loser.id,
    storedDoc({ ...loser, mergedIntoId: finalWinner.id, updatedAt: nowIso })
  );
  if (!updatedWinner || !updatedLoser) return null;

  const repointed: OntologyEntity[] = [];
  for (const doc of priorRedirects) {
    if (doc.id === finalWinner.id || doc.id === loser.id) continue;
    const valid = toOntologyEntity(
      doc.id,
      storedDoc({ ...doc, mergedIntoId: finalWinner.id, updatedAt: nowIso })
    );
    if (!valid) return null;
    repointed.push(valid);
  }
  return { winner: updatedWinner, loser: updatedLoser, repointed };
}
