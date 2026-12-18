/**
 * Damped Multi-Hop Spreading Activation over Ontology Hyperedges.
 *
 * Propagates activation energy from focal seed nodes across n-ary hyperedges
 * weighted by belief confidence and emotional intensity, surfacing associative
 * memories 2-3 hops away without requiring lexical/keyword overlap.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/prospective-wisdom/spreading-activation
 */

export interface ActivationHyperedge {
  readonly id: string;
  readonly label: string;
  readonly nodeIds: readonly string[];
  /** Edge strength / belief posterior in (0, 1]. */
  readonly confidence?: number;
  /** Optional emotional intensity boost in [0, 1]. */
  readonly affectIntensity?: number;
}

interface ActivatedNode {
  readonly nodeId: string;
  readonly energy: number;
  readonly minHops: number;
  readonly viaHyperedges: readonly string[];
}

export interface SpreadingActivationOptions {
  /** Damping factor alpha in (0, 1); default 0.72. */
  readonly damping?: number;
  /** Propagation iterations (1..5); default 3. */
  readonly hops?: number;
  /** Maximum non-seed results returned; default 10. */
  readonly limit?: number;
  /** Include seed nodes in output; default false. */
  readonly includeSeeds?: boolean;
}

/**
 * Runs damped hypergraph random-walk spreading activation:
 * E^{(t+1)} = (1 - alpha) E^{(0)} + alpha * D_v^{-1} H W D_e^{-1} H^T E^{(t)}
 */
export function runSpreadingActivation(
  hyperedges: readonly ActivationHyperedge[],
  seedEnergies: Readonly<Record<string, number>>,
  options: SpreadingActivationOptions = {}
): readonly ActivatedNode[] {
  const alpha = Math.max(0.1, Math.min(0.95, options.damping ?? 0.72));
  const hops = Math.max(1, Math.min(5, Math.floor(options.hops ?? 3)));
  const limit = Math.max(1, Math.min(50, options.limit ?? 10));
  const includeSeeds = options.includeSeeds === true;

  const nodeDegree = new Map<string, number>();
  const nodeToEdges = new Map<string, ActivationHyperedge[]>();
  const edgeWeights = new Map<string, number>();

  for (const edge of hyperedges) {
    const uniqueNodes = Array.from(new Set(edge.nodeIds.filter((n) => n.trim().length > 0)));
    if (uniqueNodes.length < 2) continue;
    const conf = Math.max(0.05, Math.min(1, edge.confidence ?? 0.8));
    const affectBoost = 1 + 0.35 * Math.max(0, Math.min(1, edge.affectIntensity ?? 0));
    const weight = conf * affectBoost;
    edgeWeights.set(edge.id, weight);

    for (const nodeId of uniqueNodes) {
      nodeDegree.set(nodeId, (nodeDegree.get(nodeId) ?? 0) + weight);
      const list = nodeToEdges.get(nodeId) ?? [];
      list.push(edge);
      nodeToEdges.set(nodeId, list);
    }
  }

  const seedSet = new Set<string>();
  const initial = new Map<string, number>();
  let seedSum = 0;
  for (const [nodeId, rawVal] of Object.entries(seedEnergies)) {
    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0) {
      seedSet.add(nodeId);
      initial.set(nodeId, rawVal);
      seedSum += rawVal;
    }
  }
  if (seedSum <= 0) return [];
  for (const [k, v] of initial.entries()) initial.set(k, v / seedSum);

  let current = new Map<string, number>(initial);
  const minHops = new Map<string, number>();
  const viaMap = new Map<string, Set<string>>();
  for (const s of seedSet) minHops.set(s, 0);

  for (let step = 1; step <= hops; step++) {
    const edgeEnergy = new Map<string, number>();
    for (const edge of hyperedges) {
      const w = edgeWeights.get(edge.id);
      if (w === undefined) continue;
      let sum = 0;
      const uniqueNodes = Array.from(new Set(edge.nodeIds));
      for (const u of uniqueNodes) {
        const eu = current.get(u) ?? 0;
        const deg = nodeDegree.get(u) ?? 1;
        if (eu > 0) sum += (eu * w) / deg;
      }
      if (sum > 0) edgeEnergy.set(edge.id, sum / uniqueNodes.length);
    }

    const next = new Map<string, number>();
    for (const [s, v] of initial.entries()) {
      next.set(s, (1 - alpha) * v);
    }

    for (const edge of hyperedges) {
      const share = edgeEnergy.get(edge.id);
      if (!share) continue;
      const uniqueNodes = Array.from(new Set(edge.nodeIds));
      for (const v of uniqueNodes) {
        next.set(v, (next.get(v) ?? 0) + alpha * share);
        if (!minHops.has(v)) minHops.set(v, step);
        const set = viaMap.get(v) ?? new Set<string>();
        set.add(edge.id);
        viaMap.set(v, set);
      }
    }
    current = next;
  }

  return Array.from(current.entries())
    .filter(([nodeId, energy]) => energy > 1e-5 && (includeSeeds || !seedSet.has(nodeId)))
    .map(([nodeId, energy]) => ({
      nodeId,
      energy: Number(energy.toFixed(6)),
      minHops: minHops.get(nodeId) ?? hops,
      viaHyperedges: Array.from(viaMap.get(nodeId) ?? []).slice(0, 4),
    }))
    .sort((a, b) => b.energy - a.energy || a.minHops - b.minHops)
    .slice(0, limit);
}
