/**
 * Beyond-Frontier 2027 Wire 2 — Live Memory Reranker (Spreading Activation + KL Surprise)
 *
 * Composes merged `runSpreadingActivation` (#5461) and `evaluateSurpriseGate` (#5460)
 * inside `ProactiveMemorySurfacing.selectBestMemory` behind `FRONTIER_LIVE_MEMORY_OUTREACH`.
 *
 * @module services/intelligence/frontier-memory-reranker
 */

import { flagOn } from '../../config/env-flag.js';
import { runSpreadingActivation, type ActivationHyperedge } from '../prospective-wisdom/index.js';
import { evaluateSurpriseGate } from '../sleep-consolidation/index.js';

interface CandidateMemoryLite {
  readonly id: string;
  readonly connectionStrength: 'strong' | 'moderate' | 'subtle';
  readonly connectionType: string;
  readonly importance?: number;
}

interface GraphLinkLite {
  readonly id?: string;
  readonly sourceMemoryId: string;
  readonly targetMemoryId: string;
  readonly strength: number;
}

export async function loadFrontierMemoryBoosts(
  loadLinks: () => Promise<readonly GraphLinkLite[]>,
  seeds: readonly string[],
  memories: readonly {
    readonly item: { readonly id: string };
    readonly connectionStrength: 'strong' | 'moderate' | 'subtle';
    readonly connectionType: string;
  }[]
): Promise<Map<string, number> | null> {
  if (!flagOn('FRONTIER_LIVE_MEMORY_OUTREACH')) return null;
  try {
    const links = await loadLinks();
    return computeFrontierMemoryBoosts(
      seeds,
      memories.map((m) => ({
        id: m.item.id,
        connectionStrength: m.connectionStrength,
        connectionType: m.connectionType,
        importance:
          m.connectionStrength === 'strong'
            ? 0.85
            : m.connectionStrength === 'moderate'
              ? 0.55
              : 0.25,
      })),
      links
    );
  } catch {
    return null;
  }
}

/**
 * Computes bounded multiplicative score boosts (`[1.0, 1.65]`) for candidate
 * memories using 2-3 hop spreading activation over the user's memory graph
 * plus KL surprise salience.
 */
function computeFrontierMemoryBoosts(
  seedIds: readonly string[],
  memories: readonly CandidateMemoryLite[],
  links: readonly GraphLinkLite[]
): Map<string, number> {
  const boosts = new Map<string, number>();
  if (memories.length === 0) return boosts;

  const hyperedges: ActivationHyperedge[] = links
    .filter((l) => l.sourceMemoryId && l.targetMemoryId && Number.isFinite(l.strength))
    .slice(0, 128)
    .map((l, idx) => ({
      id: l.id ?? `link-${idx}`,
      label: 'memory-link',
      nodeIds: [l.sourceMemoryId, l.targetMemoryId],
      confidence: Math.max(0.05, Math.min(1, l.strength)),
    }));

  const seedSet = new Set<string>();
  const seeds: Record<string, number> = Object.create(null);
  for (const sid of seedIds) {
    const clean = sid.trim();
    if (clean) {
      seedSet.add(clean);
      seeds[clean] = 1;
    }
  }

  const activated =
    hyperedges.length > 0 && Object.keys(seeds).length > 0
      ? runSpreadingActivation(hyperedges, seeds, {
          hops: 3,
          damping: 0.75,
          limit: 32,
          includeSeeds: false,
        })
      : [];

  const energyById = new Map<string, number>();
  for (const node of activated) {
    if (!seedSet.has(node.nodeId)) {
      energyById.set(node.nodeId, node.energy);
    }
  }

  const baselinePrior = {
    expectedDist: {
      topic_match: 0.45,
      continuation: 0.25,
      commitment: 0.1,
      emotional_echo: 0.1,
      milestone: 0.1,
    },
  };

  for (const mem of memories) {
    // Seed candidates anchor the graph and must never self-boost.
    if (seedSet.has(mem.id)) {
      boosts.set(mem.id, 1);
      continue;
    }
    const activationEnergy = Math.min(1, energyById.get(mem.id) ?? 0);
    // Only candidates reached over memory_links receive a spreading-activation
    // boost (optionally modulated by KL surprise salience).
    if (activationEnergy <= 0) {
      boosts.set(mem.id, 1);
      continue;
    }
    const observedDist: Record<string, number> = {
      [mem.connectionType]: 0.85,
      topic_match: mem.connectionType === 'topic_match' ? 0.85 : 0.15,
    };
    const surprise = evaluateSurpriseGate(baselinePrior, {
      observedDist,
      explicitImportance: mem.importance,
    });
    const surpriseBonus =
      surprise.action === 'deep_encode' ? 0.25 : surprise.action === 'compress_gist' ? 0.1 : 0;
    const totalBoost = Number(
      Math.min(1.65, 1 + 0.4 * activationEnergy + surpriseBonus).toFixed(4)
    );
    boosts.set(mem.id, totalBoost);
  }

  return boosts;
}
