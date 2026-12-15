/**
 * Bi-temporal 1-hop ontology graph expansion and redirect resolution for turn recall.
 * Pure, synchronous, zero-network helper for `hybrid-rrf-recall.ts`.
 *
 * @module memory/recall/ontology-graph-recall
 */

import type { OntologyEntity } from '../ontology/domain/entity.js';
import type { OntologyHyperedge } from '../ontology/domain/hyperedge.js';
import type { BiTemporalWindow, EntityId } from '../ontology/domain/primitives.js';
import type { OntologyEdge } from '../ontology/domain/relationship.js';
import type { RecallFact } from './session-recall.js';

const MIN_DENSE_COSINE = 0.15;
const MAX_REDIRECT_HOPS = 10;

export interface OntologyRecallSnapshot {
  readonly entities: readonly OntologyEntity[];
  readonly edges: readonly OntologyEdge[];
  readonly hyperedges: readonly OntologyHyperedge[];
}

export interface CandidateBase {
  readonly id: string;
  readonly kind: 'fact' | 'edge' | 'hyperedge';
  readonly entityKey: string;
  readonly text: string;
  readonly fact: RecallFact;
  readonly edge?: OntologyEdge;
  readonly hyperedge?: OntologyHyperedge;
  readonly denseScore: number;
  readonly graphScore: number;
}

export interface CandidateDraft extends CandidateBase {
  readonly historical: boolean;
  readonly confidence: number;
  readonly extractedAt?: string;
}

export interface OntologyIndex {
  readonly byId: ReadonlyMap<EntityId, OntologyEntity>;
  readonly canonicalByPhrase: ReadonlyMap<string, EntityId>;
  readonly seedIds: ReadonlySet<EntityId>;
}

interface CollectCtx {
  readonly now: number;
  readonly includePast: boolean;
  readonly surfaced: ReadonlySet<string>;
  readonly dense?: ReadonlyMap<string, number>;
  readonly qVec?: readonly number[];
}

export function mentionsPhrase(text: string, phrase: string): boolean {
  const p = phrase.trim().toLowerCase();
  if (p.length < 2) return false;
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i').test(text);
}

function cosineSim(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let [dot, na, nb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const [av, bv] = [a[i] ?? 0, b[i] ?? 0];
    dot += av * bv;
    na += av * av;
    nb += bv * bv;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

const temporalBounds = (
  t: BiTemporalWindow
): Pick<RecallFact, 'validAt' | 'invalidAt' | 'supersededAt'> => ({
  ...(t.validFrom ? { validAt: t.validFrom } : {}),
  ...(t.validTo ? { invalidAt: t.validTo } : {}),
  ...(t.supersededAt ? { supersededAt: t.supersededAt } : {}),
});

const isBiTemporalValidAt = (t: BiTemporalWindow, now: number, includePast: boolean): boolean =>
  (t.validFrom === null || now >= Date.parse(t.validFrom)) &&
  (includePast ||
    ((t.validTo === null || now < Date.parse(t.validTo)) &&
      (t.supersededAt === null || now < Date.parse(t.supersededAt))));

const isBiTemporalHistorical = (t: BiTemporalWindow, now: number): boolean =>
  (t.validTo !== null && Date.parse(t.validTo) <= now) ||
  (t.supersededAt !== null && Date.parse(t.supersededAt) <= now);

function resolveRedirect(
  byId: ReadonlyMap<EntityId, OntologyEntity>,
  startId: EntityId
): OntologyEntity | null {
  const visited = new Set<EntityId>();
  let cur: EntityId | null = startId;
  for (let hops = 0; cur !== null && hops <= MAX_REDIRECT_HOPS; hops++) {
    if (visited.has(cur)) return null;
    visited.add(cur);
    const e = byId.get(cur);
    if (!e || e.forgottenAt !== null) return null;
    if (e.mergedIntoId === null) return e;
    cur = e.mergedIntoId;
  }
  return null;
}

export function buildOntologyIndex(ont: OntologyRecallSnapshot, userText: string): OntologyIndex {
  const byId = new Map<EntityId, OntologyEntity>(ont.entities.map((e) => [e.id, e]));
  const canonicalById = new Map<EntityId, OntologyEntity>();
  const namesByCanonical = new Map<EntityId, Set<string>>();
  const canonicalByPhrase = new Map<string, EntityId>();
  for (const e of ont.entities) {
    const target = e.forgottenAt === null ? resolveRedirect(byId, e.id) : null;
    if (!target) continue;
    canonicalById.set(target.id, target);
    const phrases = namesByCanonical.get(target.id) ?? new Set<string>();
    namesByCanonical.set(target.id, phrases);
    for (const raw of [e.canonicalName, ...e.aliases, target.canonicalName, ...target.aliases]) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      phrases.add(cleaned);
      canonicalByPhrase.set(cleaned.toLowerCase(), target.id);
      const bare = /^my\s+/i.test(cleaned) ? cleaned.replace(/^my\s+/i, '').trim() : '';
      if (bare.length >= 3) {
        phrases.add(bare);
        canonicalByPhrase.set(bare.toLowerCase(), target.id);
      }
    }
  }
  const seedIds = new Set<EntityId>();
  for (const [cid, e] of canonicalById) {
    const labels = [...(namesByCanonical.get(cid) ?? [])];
    if (e.type !== 'self' && labels.some((p) => mentionsPhrase(userText, p))) seedIds.add(cid);
  }
  return { byId, canonicalByPhrase, seedIds };
}

export function collectOntologyDrafts(
  ont: OntologyRecallSnapshot,
  idx: OntologyIndex,
  ctx: CollectCtx
): { drafts: CandidateDraft[]; oneHop: Set<EntityId> } {
  const drafts: CandidateDraft[] = [];
  const oneHop = new Set<EntityId>();
  for (const edge of ont.edges) {
    if (edge.forgottenAt !== null || ctx.surfaced.has(edge.id)) continue;
    if (!isBiTemporalValidAt(edge.temporal, ctx.now, ctx.includePast)) continue;
    const src = resolveRedirect(idx.byId, edge.sourceId);
    const dst = resolveRedirect(idx.byId, edge.targetId);
    if ((idx.byId.has(edge.sourceId) && !src) || (idx.byId.has(edge.targetId) && !dst)) continue;
    const sHit = src !== null && idx.seedIds.has(src.id);
    const dHit = dst !== null && idx.seedIds.has(dst.id);
    if (sHit && dst && dst.type !== 'self') oneHop.add(dst.id);
    if (dHit && src && src.type !== 'self') oneHop.add(src.id);
    const entity = src?.type === 'self' ? 'Speaker' : (src?.canonicalName ?? String(edge.sourceId));
    const dstName = dst?.canonicalName ?? String(edge.targetId);
    const value = edge.qualifier ? `${dstName} (${edge.qualifier})` : dstName;
    const fact: RecallFact = {
      entity,
      key: edge.predicate,
      value,
      confidence: edge.belief.mean,
      extractedAt: edge.temporal.lastConfirmedAt,
      ...temporalBounds(edge.temporal),
    };
    const boost = sHit && dHit ? 1.3 : 1;
    drafts.push({
      id: edge.id,
      kind: 'edge',
      entityKey: entity.toLowerCase(),
      text: `${entity} ${edge.predicate.replace(/_/g, ' ')} ${value}`,
      fact,
      edge,
      denseScore: Math.max(0, ctx.dense?.get(edge.id) ?? 0),
      graphScore: sHit || dHit ? Math.max(0.05, edge.strength * edge.belief.mean * boost) : 0,
      historical: isBiTemporalHistorical(edge.temporal, ctx.now),
      confidence: edge.belief.mean,
      extractedAt: edge.temporal.lastConfirmedAt,
    });
  }
  for (const h of ont.hyperedges) {
    if (h.forgottenAt !== null || ctx.surfaced.has(h.id)) continue;
    if (!isBiTemporalValidAt(h.temporal, ctx.now, ctx.includePast)) continue;
    let [bad, direct, neighbor] = [false, 0, 0];
    const names: string[] = [];
    let primary = 'Speaker';
    for (const r of h.roles) {
      const res = resolveRedirect(idx.byId, r.entityId);
      if (idx.byId.has(r.entityId) && !res) {
        bad = true;
        break;
      }
      if (res && res.type !== 'self') {
        if (primary === 'Speaker') primary = res.canonicalName;
        names.push(res.canonicalName);
        if (idx.seedIds.has(res.id)) direct++;
        else if (oneHop.has(res.id)) neighbor++;
      }
    }
    if (bad) continue;
    const cos = ctx.qVec && h.embedding ? cosineSim(ctx.qVec, h.embedding) : 0;
    const gScore =
      direct > 0
        ? Math.max(0.05, h.belief.mean * (1 + 0.25 * direct + 0.15 * h.affect.intensity))
        : neighbor > 0
          ? Math.max(0.05, 0.65 * h.belief.mean)
          : 0;
    drafts.push({
      id: h.id,
      kind: 'hyperedge',
      entityKey: primary.toLowerCase(),
      text: `${names.join(' ')} ${h.trigger} ${h.summary}`.trim(),
      fact: {
        entity: primary,
        key: h.trigger,
        value: h.summary,
        confidence: h.belief.mean,
        extractedAt: h.temporal.lastConfirmedAt,
        factType: 'event',
        ...temporalBounds(h.temporal),
      },
      hyperedge: h,
      denseScore: Math.max(0, ctx.dense?.get(h.id) ?? (cos >= MIN_DENSE_COSINE ? cos : 0)),
      graphScore: gScore,
      historical: isBiTemporalHistorical(h.temporal, ctx.now),
      confidence: h.belief.mean,
      extractedAt: h.temporal.lastConfirmedAt,
    });
  }
  return { drafts, oneHop };
}
