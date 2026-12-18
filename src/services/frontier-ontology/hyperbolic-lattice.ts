/**
 * Poincaré Ball Hyperbolic Geometry for Concept Lattices.
 *
 * Embeds hierarchical life concepts (core values -> life chapters -> projects ->
 * daily events) in the open Poincaré ball B^d_c so tree-like hierarchies preserve
 * exponential volume without Euclidean distortion. Distance from origin encodes
 * identity centrality; geodesic distance encodes semantic-structural closeness.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/hyperbolic-lattice
 */

export interface ConceptHierarchyNode {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string | null;
  readonly domain?: string;
}

export type AbstractionBand = 'core' | 'mid' | 'surface';

interface EmbeddedHyperbolicConcept {
  readonly id: string;
  readonly label: string;
  readonly domain?: string;
  readonly depth: number;
  readonly coords: readonly [number, number];
  readonly radius: number;
  readonly band: AbstractionBand;
  readonly ancestorPath: readonly string[];
}

interface HyperbolicZoomMatch {
  readonly concept: EmbeddedHyperbolicConcept;
  readonly hyperbolicDistance: number;
}

const MAX_RADIUS = 1 - 1e-5;

function dot(a: readonly number[], b: readonly number[]): number {
  let acc = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) acc += (a[i] ?? 0) * (b[i] ?? 0);
  return acc;
}

function normSq(a: readonly number[]): number {
  return dot(a, a);
}

/** Projects any vector strictly inside the open Poincaré ball of curvature -c. */
function projectToPoincareBall(vec: readonly number[], curvature = 1): number[] {
  const c = Math.max(1e-6, curvature);
  const maxNorm = MAX_RADIUS / Math.sqrt(c);
  const n = Math.sqrt(normSq(vec));
  if (n <= maxNorm || n === 0) return [...vec];
  const scale = maxNorm / n;
  return vec.map((v) => v * scale);
}

/** Exact Möbius addition x (+) y in the Poincaré ball of curvature -c. */
export function mobiusAdd(x: readonly number[], y: readonly number[], curvature = 1): number[] {
  const c = Math.max(1e-6, curvature);
  const px = projectToPoincareBall(x, c);
  const py = projectToPoincareBall(y, c);
  const xy = dot(px, py);
  const x2 = normSq(px);
  const y2 = normSq(py);
  const denom = Math.max(1e-12, 1 + 2 * c * xy + c * c * x2 * y2);
  const coefX = 1 + 2 * c * xy + c * y2;
  const coefY = 1 - c * x2;
  const out = px.map((xi, i) => (coefX * xi + coefY * (py[i] ?? 0)) / denom);
  return projectToPoincareBall(out, c);
}

/**
 * Exact hyperbolic geodesic distance on the Poincaré ball B^d_c:
 * d(x, y) = (1 / sqrt(c)) * arccosh(1 + 2c ||x - y||^2 / ((1 - c||x||^2)(1 - c||y||^2)))
 */
export function poincareDistance(
  x: readonly number[],
  y: readonly number[],
  curvature = 1
): number {
  const c = Math.max(1e-6, curvature);
  const px = projectToPoincareBall(x, c);
  const py = projectToPoincareBall(y, c);
  let diffSq = 0;
  const len = Math.max(px.length, py.length);
  for (let i = 0; i < len; i++) {
    const d = (px[i] ?? 0) - (py[i] ?? 0);
    diffSq += d * d;
  }
  if (diffSq <= 1e-15) return 0;
  const denom = Math.max(1e-12, (1 - c * normSq(px)) * (1 - c * normSq(py)));
  const arg = Math.max(1, 1 + (2 * c * diffSq) / denom);
  return Math.acosh(arg) / Math.sqrt(c);
}

function classifyBand(radius: number): AbstractionBand {
  if (radius < 0.45) return 'core';
  if (radius < 0.78) return 'mid';
  return 'surface';
}

/**
 * Deterministically embeds a concept forest/DAG into the 2D Poincaré disk using
 * radial hyperbolic depth scaling (r = tanh(0.45 * depth)) and hierarchical
 * angular sector subdivision so sibling subtrees separate cleanly.
 */
export function embedConceptHierarchy(
  nodes: readonly ConceptHierarchyNode[]
): readonly EmbeddedHyperbolicConcept[] {
  const byId = new Map<string, ConceptHierarchyNode>();
  const children = new Map<string, ConceptHierarchyNode[]>();
  const roots: ConceptHierarchyNode[] = [];

  for (const node of nodes) byId.set(node.id, node);
  for (const node of nodes) {
    if (node.parentId && byId.has(node.parentId) && node.parentId !== node.id) {
      const list = children.get(node.parentId) ?? [];
      list.push(node);
      children.set(node.parentId, list);
    } else {
      roots.push(node);
    }
  }

  const embedded: EmbeddedHyperbolicConcept[] = [];
  const visited = new Set<string>();

  const placeSubtree = (
    node: ConceptHierarchyNode,
    depth: number,
    angleStart: number,
    angleEnd: number,
    ancestors: readonly string[]
  ): void => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    const angle = (angleStart + angleEnd) / 2;
    const radius = depth === 0 ? 0.08 : Math.min(MAX_RADIUS, Math.tanh(0.45 * depth + 0.08));
    const coords: readonly [number, number] = [
      Number((radius * Math.cos(angle)).toFixed(6)),
      Number((radius * Math.sin(angle)).toFixed(6)),
    ];
    embedded.push({
      id: node.id,
      label: node.label,
      ...(node.domain ? { domain: node.domain } : {}),
      depth,
      coords,
      radius: Number(radius.toFixed(6)),
      band: classifyBand(radius),
      ancestorPath: ancestors,
    });

    const kids = (children.get(node.id) ?? []).slice().sort((a, b) => a.id.localeCompare(b.id));
    if (kids.length === 0) return;
    const span = (angleEnd - angleStart) / kids.length;
    const nextAncestors = [...ancestors, node.id];
    kids.forEach((child, idx) => {
      placeSubtree(
        child,
        depth + 1,
        angleStart + idx * span,
        angleStart + (idx + 1) * span,
        nextAncestors
      );
    });
  };

  const sortedRoots = roots.slice().sort((a, b) => a.id.localeCompare(b.id));
  if (sortedRoots.length > 0) {
    const rootSpan = (2 * Math.PI) / sortedRoots.length;
    sortedRoots.forEach((root, idx) => {
      placeSubtree(root, 0, idx * rootSpan, (idx + 1) * rootSpan, []);
    });
  }

  // Handle any disconnected cycles deterministically at depth 1.
  for (const node of nodes) {
    if (!visited.has(node.id)) {
      placeSubtree(node, 1, 0, Math.PI / 4, []);
    }
  }

  return embedded;
}

/**
 * Zooms from a focal concept across the Poincaré disk, ranking neighbors by
 * exact hyperbolic geodesic distance with optional abstraction-band filtering.
 */
export function zoomHyperbolicConcepts(
  embedded: readonly EmbeddedHyperbolicConcept[],
  focalConceptId: string,
  options: { readonly band?: AbstractionBand; readonly limit?: number } = {}
): readonly HyperbolicZoomMatch[] {
  const focal = embedded.find((c) => c.id === focalConceptId);
  if (!focal) return [];
  const limit = Math.max(1, Math.min(50, options.limit ?? 8));

  return embedded
    .filter((candidate) => !options.band || candidate.band === options.band)
    .map((candidate) => ({
      concept: candidate,
      hyperbolicDistance: Number(poincareDistance(focal.coords, candidate.coords).toFixed(6)),
    }))
    .sort((a, b) => a.hyperbolicDistance - b.hyperbolicDistance)
    .slice(0, limit);
}
