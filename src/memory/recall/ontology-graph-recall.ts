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

const [MIN_DENSE_COSINE, MAX_REDIRECT_HOPS] = [0.15, 10];
export interface OntologyRecallSnapshot {
  readonly entities: readonly OntologyEntity[];
  readonly edges: readonly OntologyEdge[];
  readonly hyperedges: readonly OntologyHyperedge[];
}
export interface CandidateDraft {
  readonly id: string;
  readonly kind: 'fact' | 'edge' | 'hyperedge';
  readonly entityKey: string;
  readonly text: string;
  readonly fact: RecallFact;
  readonly edge?: OntologyEdge;
  readonly hyperedge?: OntologyHyperedge;
  readonly denseScore: number;
  readonly graphScore: number;
  readonly historical: boolean;
  readonly confidence: number;
  readonly extractedAt?: string;
}
export interface OntologyIndex {
  readonly byId: ReadonlyMap<EntityId, OntologyEntity>;
  readonly canonicalByPhrase: ReadonlyMap<string, EntityId>;
  readonly seedIds: ReadonlySet<EntityId>;
}
export const finitePos = (v: number | undefined): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
export function mentionsPhrase(text: string, phrase: string): boolean {
  const p = phrase.trim().toLowerCase();
  if (p.length < 2) return false;
  return new RegExp(
    `(^|[^a-z0-9])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}($|[^a-z0-9])`,
    'i'
  ).test(text);
}

function cosineSim(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let [dot, na, nb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const [av, bv] = [a[i] ?? NaN, b[i] ?? NaN];
    if (!Number.isFinite(av) || !Number.isFinite(bv)) return 0;
    dot += av * bv;
    na += av * av;
    nb += bv * bv;
  }
  const sim = na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
  return Number.isFinite(sim) ? sim : 0;
}
const temporalBounds = (
  t: BiTemporalWindow
): Pick<RecallFact, 'validAt' | 'invalidAt' | 'supersededAt'> => ({
  ...(t.validFrom ? { validAt: t.validFrom } : {}),
  ...(t.validTo ? { invalidAt: t.validTo } : {}),
  ...(t.supersededAt ? { supersededAt: t.supersededAt } : {}),
});
const parseIso = (iso: string | null): number => (iso === null ? NaN : Date.parse(iso));
const validBound = (iso: string | null, ok: (ms: number) => boolean): boolean =>
  iso === null || (Number.isFinite(Date.parse(iso)) && ok(Date.parse(iso)));
const isBiTemporalValidAt = (t: BiTemporalWindow, now: number, includePast: boolean): boolean =>
  Number.isFinite(now) &&
  validBound(t.validFrom, (s) => now >= s) &&
  (includePast ||
    (validBound(t.validTo, (e) => now < e) && validBound(t.supersededAt, (s) => now < s)));
const isBiTemporalHistorical = (t: BiTemporalWindow, now: number): boolean =>
  Number.isFinite(now) &&
  ((Number.isFinite(parseIso(t.validTo)) && parseIso(t.validTo) <= now) ||
    (Number.isFinite(parseIso(t.supersededAt)) && parseIso(t.supersededAt) <= now));

export function resolveRedirect(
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
      for (const p of [
        cleaned,
        ...(/^my\s+/i.test(cleaned) ? [cleaned.replace(/^my\s+/i, '').trim()] : []),
      ]) {
        if (p.length >= 2) {
          phrases.add(p);
          canonicalByPhrase.set(p.toLowerCase(), target.id);
        }
      }
    }
  }
  const seedIds = new Set<EntityId>();
  for (const [cid, e] of canonicalById) {
    if (
      e.type !== 'self' &&
      [...(namesByCanonical.get(cid) ?? [])].some((p) => mentionsPhrase(userText, p))
    )
      seedIds.add(cid);
  }
  return { byId, canonicalByPhrase, seedIds };
}

export function collectOntologyDrafts(
  ont: OntologyRecallSnapshot,
  idx: OntologyIndex,
  ctx: {
    now: number;
    includePast: boolean;
    surfaced: ReadonlySet<string>;
    dense?: ReadonlyMap<string, number>;
    qVec?: readonly number[];
  }
): { drafts: CandidateDraft[]; oneHop: Set<EntityId> } {
  const drafts: CandidateDraft[] = [];
  const oneHop = new Set<EntityId>();
  const mkFact = (
    entity: string,
    key: string,
    value: string,
    confidence: number,
    t: BiTemporalWindow,
    factType?: string
  ): RecallFact => ({
    entity,
    key,
    value,
    confidence,
    extractedAt: t.lastConfirmedAt,
    ...(factType ? { factType } : {}),
    ...temporalBounds(t),
  });
  for (const edge of ont.edges) {
    if (
      edge.forgottenAt !== null ||
      ctx.surfaced.has(edge.id) ||
      !isBiTemporalValidAt(edge.temporal, ctx.now, ctx.includePast)
    )
      continue;
    const [src, dst] = [
      resolveRedirect(idx.byId, edge.sourceId),
      resolveRedirect(idx.byId, edge.targetId),
    ];
    if (!src || !dst) continue;
    const [sHit, dHit] = [idx.seedIds.has(src.id), idx.seedIds.has(dst.id)];
    if (sHit && dst.type !== 'self') oneHop.add(dst.id);
    if (dHit && src.type !== 'self') oneHop.add(src.id);
    const entity = src.type === 'self' ? 'Speaker' : src.canonicalName;
    const value = edge.qualifier ? `${dst.canonicalName} (${edge.qualifier})` : dst.canonicalName;
    const conf = finitePos(edge.belief.mean);
    const rawGraph = finitePos(edge.strength) * conf * (sHit && dHit ? 1.3 : 1);
    const fact = mkFact(entity, edge.predicate, value, conf, edge.temporal);
    drafts.push({
      id: edge.id,
      kind: 'edge',
      entityKey: entity.toLowerCase(),
      text: `${entity} ${edge.predicate.replace(/_/g, ' ')} ${value}`,
      fact,
      edge,
      denseScore: finitePos(ctx.dense?.get(edge.id)),
      graphScore: sHit || dHit ? Math.max(0.05, rawGraph) : 0,
      historical: isBiTemporalHistorical(edge.temporal, ctx.now),
      confidence: conf,
      extractedAt: edge.temporal.lastConfirmedAt,
    });
  }
  for (const h of ont.hyperedges) {
    if (
      h.forgottenAt !== null ||
      ctx.surfaced.has(h.id) ||
      !isBiTemporalValidAt(h.temporal, ctx.now, ctx.includePast)
    )
      continue;
    let [bad, direct, neighbor] = [false, 0, 0];
    const names: string[] = [];
    let primary = 'Speaker';
    for (const r of h.roles) {
      const res = resolveRedirect(idx.byId, r.entityId);
      if (!res) {
        bad = true;
        break;
      }
      if (res.type === 'self') continue;
      if (primary === 'Speaker') primary = res.canonicalName;
      names.push(res.canonicalName);
      if (idx.seedIds.has(res.id)) direct++;
      else if (oneHop.has(res.id)) neighbor++;
    }
    if (bad) continue;
    const [conf, intensity] = [finitePos(h.belief.mean), finitePos(h.affect.intensity)];
    const cos = ctx.qVec && h.embedding ? cosineSim(ctx.qVec, h.embedding) : 0;
    const graphScore =
      direct > 0
        ? Math.max(0.05, conf * (1 + 0.25 * direct + 0.15 * intensity))
        : neighbor > 0
          ? Math.max(0.05, 0.65 * conf)
          : 0;
    const fact = mkFact(primary, h.trigger, h.summary, conf, h.temporal, 'event');
    drafts.push({
      id: h.id,
      kind: 'hyperedge',
      entityKey: primary.toLowerCase(),
      text: `${names.join(' ')} ${h.trigger} ${h.summary}`.trim(),
      fact,
      hyperedge: h,
      denseScore: finitePos(ctx.dense?.get(h.id) ?? (cos >= MIN_DENSE_COSINE ? cos : 0)),
      graphScore,
      historical: isBiTemporalHistorical(h.temporal, ctx.now),
      confidence: conf,
      extractedAt: h.temporal.lastConfirmedAt,
    });
  }
  return { drafts, oneHop };
}
