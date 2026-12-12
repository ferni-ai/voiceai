import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import type { Lane } from '../ci/autonomy-lanes.ts';

export const AUTONOMY_LANE_VALUES = [
  'none',
  'privacy',
  'evaluator',
  'crisis',
  'crisis+privacy',
  'crisis+evaluator',
] as const;

export const AutonomyLaneSchema = z.enum(AUTONOMY_LANE_VALUES);
export type AutonomyLane = z.infer<typeof AutonomyLaneSchema>;

export const WaveNodeSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().positive(),
  plan: z.string().min(1),
  name: z.string().min(1),
  dependsOnWaves: z.array(z.string().min(1)).default([]),
});
export type WaveNode = z.infer<typeof WaveNodeSchema>;

export const PrNodeSchema = z.object({
  id: z.string().min(1),
  plan: z.string().min(1),
  wave: z.string().min(1),
  branch: z.string().min(1),
  baseBranch: z.string().min(1),
  dependsOn: z.array(z.string().min(1)).default([]),
  autonomyLane: AutonomyLaneSchema,
  crisisApprovalRequired: z.boolean(),
  flagsIntroduced: z.array(z.string().min(1)).default([]),
  requiresFirestoreIndexDeployFirst: z.boolean().default(false),
});
export type PrNode = z.infer<typeof PrNodeSchema>;

export const ReleaseTrainManifestSchema = z.object({
  version: z.literal(1),
  repo: z.literal('ferni-ai/voiceai'),
  defaultBase: z.string().min(1),
  hotFiles: z.array(z.string().min(1)).min(1),
  waves: z.array(WaveNodeSchema).min(1),
  prs: z.array(PrNodeSchema).min(1),
});
export type ReleaseTrainManifest = z.infer<typeof ReleaseTrainManifestSchema>;

export interface ValidationIssue {
  readonly code:
    | 'schema'
    | 'duplicate-wave'
    | 'duplicate-wave-order'
    | 'missing-wave-dep'
    | 'wave-order-violation'
    | 'wave-cycle'
    | 'duplicate-pr'
    | 'duplicate-branch'
    | 'unknown-wave'
    | 'self-dependency'
    | 'missing-dependency'
    | 'unknown-base-branch'
    | 'stacked-wave-order'
    | 'pr-cycle'
    | 'crisis-approval-mismatch';
  readonly path: string;
  readonly message: string;
}

export type ValidationResult =
  | { readonly ok: true; readonly manifest: ReleaseTrainManifest; readonly issues: readonly [] }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

export const DEFAULT_MANIFEST_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  'release-train-manifest.json'
);

export function expectedLanesOf(lane: AutonomyLane): readonly Lane[] {
  if (lane === 'none') return [];
  if (lane === 'crisis+privacy') return ['crisis', 'privacy'];
  if (lane === 'crisis+evaluator') return ['crisis', 'evaluator'];
  return [lane];
}

function findCycles(adjacency: ReadonlyMap<string, readonly string[]>): string[][] {
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const visit = (node: string): void => {
    state.set(node, 1);
    stack.push(node);
    const deps = adjacency.get(node) ?? [];
    for (const dep of deps) {
      if (!adjacency.has(dep)) continue;
      const depState = state.get(dep) ?? 0;
      if (depState === 1) {
        const start = stack.indexOf(dep);
        cycles.push([...stack.slice(start), dep]);
      } else if (depState === 0) {
        visit(dep);
      }
    }
    stack.pop();
    state.set(node, 2);
  };

  for (const node of adjacency.keys()) {
    if ((state.get(node) ?? 0) === 0) visit(node);
  }
  return cycles;
}

function validateWaves(
  waves: readonly WaveNode[],
  issues: ValidationIssue[]
): ReadonlyMap<string, WaveNode> {
  const byId = new Map<string, WaveNode>();
  const seenOrders = new Map<number, string>();
  const adj = new Map<string, readonly string[]>();

  for (const wave of waves) {
    if (byId.has(wave.id)) {
      issues.push({
        code: 'duplicate-wave',
        path: `waves.${wave.id}`,
        message: `Duplicate wave id "${wave.id}"`,
      });
    } else {
      byId.set(wave.id, wave);
    }
    const existingOrderOwner = seenOrders.get(wave.order);
    if (existingOrderOwner !== undefined) {
      issues.push({
        code: 'duplicate-wave-order',
        path: `waves.${wave.id}.order`,
        message: `Wave "${wave.id}" duplicates order ${wave.order} used by "${existingOrderOwner}"`,
      });
    } else {
      seenOrders.set(wave.order, wave.id);
    }
    adj.set(wave.id, wave.dependsOnWaves);
  }

  for (const wave of waves) {
    for (const depId of wave.dependsOnWaves) {
      const dep = byId.get(depId);
      if (!dep) {
        issues.push({
          code: 'missing-wave-dep',
          path: `waves.${wave.id}.dependsOnWaves`,
          message: `Wave "${wave.id}" depends on unknown wave "${depId}"`,
        });
      } else if (dep.order >= wave.order) {
        issues.push({
          code: 'wave-order-violation',
          path: `waves.${wave.id}.dependsOnWaves`,
          message: `Wave "${wave.id}" (order ${wave.order}) cannot depend on later/same wave "${depId}" (order ${dep.order})`,
        });
      }
    }
  }

  for (const cycle of findCycles(adj)) {
    issues.push({
      code: 'wave-cycle',
      path: 'waves',
      message: `Cyclic wave dependency detected: ${cycle.join(' -> ')}`,
    });
  }
  return byId;
}

function buildPrIndex(
  prs: readonly PrNode[],
  issues: ValidationIssue[]
): { byId: Map<string, PrNode>; byBranch: Map<string, PrNode> } {
  const byId = new Map<string, PrNode>();
  const byBranch = new Map<string, PrNode>();
  for (const pr of prs) {
    if (byId.has(pr.id)) {
      issues.push({
        code: 'duplicate-pr',
        path: `prs.${pr.id}`,
        message: `Duplicate PR id "${pr.id}"`,
      });
    } else {
      byId.set(pr.id, pr);
    }
    if (byBranch.has(pr.branch)) {
      issues.push({
        code: 'duplicate-branch',
        path: `prs.${pr.id}.branch`,
        message: `Duplicate branch "${pr.branch}"`,
      });
    } else {
      byBranch.set(pr.branch, pr);
    }
  }
  return { byId, byBranch };
}

interface PrValidationContext {
  readonly defaultBase: string;
  readonly wavesById: ReadonlyMap<string, WaveNode>;
  readonly byId: ReadonlyMap<string, PrNode>;
  readonly byBranch: ReadonlyMap<string, PrNode>;
}

function validatePrNode(pr: PrNode, ctx: PrValidationContext, issues: ValidationIssue[]): string[] {
  const { defaultBase, wavesById, byId, byBranch } = ctx;
  const edges: string[] = [];
  const prWave = wavesById.get(pr.wave);
  if (!prWave) {
    issues.push({
      code: 'unknown-wave',
      path: `prs.${pr.id}.wave`,
      message: `PR "${pr.id}" references unknown wave "${pr.wave}"`,
    });
  }

  const requiresCrisis = expectedLanesOf(pr.autonomyLane).includes('crisis');
  if (pr.crisisApprovalRequired !== requiresCrisis) {
    issues.push({
      code: 'crisis-approval-mismatch',
      path: `prs.${pr.id}.crisisApprovalRequired`,
      message: `PR "${pr.id}" has autonomyLane="${pr.autonomyLane}" but crisisApprovalRequired=${String(pr.crisisApprovalRequired)}`,
    });
  }

  for (const depId of pr.dependsOn) {
    if (depId === pr.id) {
      issues.push({
        code: 'self-dependency',
        path: `prs.${pr.id}.dependsOn`,
        message: `PR "${pr.id}" cannot depend on itself`,
      });
    } else if (!byId.has(depId)) {
      issues.push({
        code: 'missing-dependency',
        path: `prs.${pr.id}.dependsOn`,
        message: `PR "${pr.id}" depends on unknown PR "${depId}"`,
      });
    } else {
      edges.push(depId);
    }
  }

  if (pr.baseBranch !== defaultBase) {
    const parent = byBranch.get(pr.baseBranch);
    if (!parent) {
      issues.push({
        code: 'unknown-base-branch',
        path: `prs.${pr.id}.baseBranch`,
        message: `PR "${pr.id}" stacks on unknown baseBranch "${pr.baseBranch}"`,
      });
    } else {
      edges.push(parent.id);
      const parentWave = wavesById.get(parent.wave);
      if (prWave && parentWave && parentWave.order > prWave.order) {
        issues.push({
          code: 'stacked-wave-order',
          path: `prs.${pr.id}.baseBranch`,
          message: `PR "${pr.id}" (wave ${pr.wave}) stacks on later-wave PR "${parent.id}" (wave ${parent.wave})`,
        });
      }
    }
  }
  return edges;
}

export function validateReleaseTrainManifest(raw: unknown): ValidationResult {
  const parsed = ReleaseTrainManifestSchema.safeParse(raw);
  if (!parsed.success) {
    const issues: ValidationIssue[] = parsed.error.issues.map((issue) => ({
      code: 'schema',
      path: issue.path.map(String).join('.') || '<root>',
      message: issue.message,
    }));
    return { ok: false, issues };
  }

  const manifest = parsed.data;
  const issues: ValidationIssue[] = [];
  const wavesById = validateWaves(manifest.waves, issues);
  const { byId, byBranch } = buildPrIndex(manifest.prs, issues);
  const adjacency = new Map<string, readonly string[]>();

  const ctx: PrValidationContext = {
    defaultBase: manifest.defaultBase,
    wavesById,
    byId,
    byBranch,
  };
  for (const pr of manifest.prs) {
    adjacency.set(pr.id, validatePrNode(pr, ctx, issues));
  }

  for (const cycle of findCycles(adjacency)) {
    issues.push({
      code: 'pr-cycle',
      path: 'prs',
      message: `Cyclic PR dependency detected: ${cycle.join(' -> ')}`,
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, manifest, issues: [] };
}

function buildPrGraph(manifest: ReleaseTrainManifest): {
  readonly byId: Map<string, PrNode>;
  readonly inDegree: Map<string, number>;
  readonly dependents: Map<string, string[]>;
} {
  const byId = new Map(manifest.prs.map((pr) => [pr.id, pr]));
  const byBranch = new Map(manifest.prs.map((pr) => [pr.branch, pr]));
  const inDegree = new Map<string, number>(manifest.prs.map((pr) => [pr.id, 0]));
  const dependents = new Map<string, string[]>(manifest.prs.map((pr) => [pr.id, []]));

  for (const pr of manifest.prs) {
    const parents = new Set<string>(pr.dependsOn);
    const baseParent = pr.baseBranch !== manifest.defaultBase ? byBranch.get(pr.baseBranch) : null;
    if (baseParent) parents.add(baseParent.id);

    for (const parentId of parents) {
      const list = dependents.get(parentId);
      if (!list) continue;
      list.push(pr.id);
      inDegree.set(pr.id, (inDegree.get(pr.id) ?? 0) + 1);
    }
  }
  return { byId, inDegree, dependents };
}

export function topologicalOrderPrs(manifest: ReleaseTrainManifest): readonly PrNode[] {
  const waveOrder = new Map(manifest.waves.map((w) => [w.id, w.order]));
  const { byId, inDegree, dependents } = buildPrGraph(manifest);

  const rankOf = (id: string): number => {
    const pr = byId.get(id);
    return pr ? (waveOrder.get(pr.wave) ?? Number.MAX_SAFE_INTEGER) : 0;
  };
  const compareIds = (a: string, b: string): number => rankOf(a) - rankOf(b) || a.localeCompare(b);

  const ready = [...inDegree.entries()]
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
    .sort(compareIds);
  const ordered: PrNode[] = [];

  while (ready.length > 0) {
    const nextId = ready.shift();
    if (!nextId) break;
    const node = byId.get(nextId);
    if (node) ordered.push(node);
    for (const childId of dependents.get(nextId) ?? []) {
      const deg = (inDegree.get(childId) ?? 1) - 1;
      inDegree.set(childId, deg);
      if (deg === 0) {
        ready.push(childId);
        ready.sort(compareIds);
      }
    }
  }

  if (ordered.length !== manifest.prs.length) {
    throw new Error('Release-train manifest contains a dependency cycle');
  }
  return ordered;
}

export function loadReleaseTrainManifest(
  manifestPath = DEFAULT_MANIFEST_PATH
): ReleaseTrainManifest {
  const raw: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const result = validateReleaseTrainManifest(raw);
  if (!result.ok) {
    const detail = result.issues.map((i) => `[${i.code}] ${i.path}: ${i.message}`).join('\n');
    throw new Error(`Invalid release-train manifest (${manifestPath}):\n${detail}`);
  }
  return result.manifest;
}
