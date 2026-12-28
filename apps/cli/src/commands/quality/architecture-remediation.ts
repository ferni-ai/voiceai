/**
 * Single-turn remediation recipes for architecture-gate violations (CA-4).
 *
 * Maps every Rule emitted by architecture-gate.ts to a concrete, path-specific
 * fix instruction naming the exact barrel, port, or L2 type extraction needed
 * for the violating `from -> to` edge.
 *
 * @module quality/architecture-remediation
 */
import { existsSync, readFileSync } from 'fs';
import { dirname, join, relative } from 'path';
import { LAYER_MAP, type Context, type Layer } from './architecture-layers.js';
import type { Rule, Violation } from './architecture-gate.js';

export interface RemediationPlacement {
  layer: Layer;
  context?: Context;
  prefix: string;
}

export interface RemediationRecipe {
  rule: Rule;
  summary: string;
  steps: string[];
  verify: string;
}

function resolvePlacement(file: string, map: Record<string, string>): RemediationPlacement | null {
  const prefix = Object.keys(map)
    .filter((p) => file === p || file.startsWith(`${p}/`))
    .reduce((best, p) => (p.length > best.length ? p : best), '');
  const value = prefix ? map[prefix] : undefined;
  if (!value || value === 'unassigned') return null;
  const [layer, context] = value.split(':') as [Layer, Context | undefined];
  return { layer, context, prefix };
}

function relativeImportSpec(fromFile: string, toFile: string): string {
  const rel = relative(dirname(fromFile), toFile)
    .replace(/\\/g, '/')
    .replace(/\.tsx?$/, '.js');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function findNearestEntry(
  to: string,
  root: string,
  prefix: string
): { kind: 'same-dir' | 'ancestor' | 'prefix-root' | 'none'; entry: string; lineCount?: number } {
  const toDir = dirname(to);
  for (let dir = toDir; dir.length >= prefix.length; dir = dirname(dir)) {
    const entry = [`${dir}/index.ts`, `${dir}/index.tsx`].find((f) => existsSync(join(root, f)));
    if (entry) {
      if (dir === toDir) return { kind: 'same-dir', entry };
      if (dir === prefix) {
        const lineCount = readFileSync(join(root, entry), 'utf8').split('\n').length;
        return { kind: 'prefix-root', entry, lineCount };
      }
      return { kind: 'ancestor', entry };
    }
    if (dir === dirname(dir)) break;
  }
  return { kind: 'none', entry: `${toDir}/index.ts` };
}

function vendorAdapterHint(pkg: string): string {
  if (pkg === 'firebase-admin') return 'src/services/persistence/ or src/utils/safe-firestore.ts';
  if (pkg.startsWith('@livekit/') || pkg === 'livekit-server-sdk')
    return 'src/agents/model-provider/ or src/speech/providers/';
  if (pkg.startsWith('@google/')) return 'src/services/llm/';
  return 'an L1 adapter under src/services/external-apis/';
}

function buildOrchestrationRecipe(
  v: Violation,
  isType: boolean,
  root: string,
  toPlace: RemediationPlacement | null
): RemediationRecipe {
  const prefix = toPlace?.prefix ?? dirname(v.to);
  const found = findNearestEntry(v.to, root, prefix);
  const ownBarrel = `${dirname(v.to)}/index.ts`;
  const importKind = isType ? 'import type' : 'import';
  const exportKind = isType ? 'export type' : 'export';

  if (found.kind === 'same-dir') {
    const spec = relativeImportSpec(v.from, found.entry);
    return {
      rule: v.rule,
      summary: `Import ${found.entry} instead of ${v.to} (${exportKind} the needed symbols there).`,
      steps: [
        `Ensure the symbols needed from ${v.to} are re-exported via ${exportKind} in ${found.entry}.`,
        `Replace the ${importKind} at ${v.from}:${v.line} with ${importKind} { ... } from '${spec}'.`,
      ],
      verify: 'pnpm quality:arch',
    };
  }

  if (found.kind === 'ancestor') {
    const spec = relativeImportSpec(v.from, found.entry);
    return {
      rule: v.rule,
      summary: `${dirname(v.to)}/ has no index.ts; use nearest entry ${found.entry} or add ${ownBarrel}.`,
      steps: [
        `Re-export the needed symbols via ${exportKind} from ${found.entry} (or create ${ownBarrel}).`,
        `Update ${v.from}:${v.line} to ${importKind} from '${spec}' (or '${relativeImportSpec(v.from, ownBarrel)}').`,
      ],
      verify: 'pnpm quality:arch',
    };
  }

  const spec = relativeImportSpec(v.from, ownBarrel);
  const rootNote =
    found.kind === 'prefix-root'
      ? ` (nearest entry is the ${found.lineCount}-line ${found.entry})`
      : ` (no index.ts between ${dirname(v.to)}/ and ${prefix}/)`;
  return {
    rule: v.rule,
    summary: `Add ${ownBarrel}${rootNote} and ${importKind} it from ${v.from}:${v.line}.`,
    steps: [
      `Create ${ownBarrel} with ${exportKind} re-exports for the needed symbols from ${v.to}.`,
      `Update ${v.from}:${v.line} to ${importKind} from '${spec}' instead of ${v.to}.`,
      ...(isType ? ['Alternatively, move shared DTO types to src/types/ (L2 shared kernel).'] : []),
    ],
    verify: 'pnpm quality:arch',
  };
}

function buildContextInternalRecipe(
  v: Violation,
  isType: boolean,
  fromPlace: RemediationPlacement | null,
  toPlace: RemediationPlacement | null
): RemediationRecipe {
  const fromCtx = fromPlace?.context ?? 'caller';
  const toCtx = toPlace?.context ?? 'target';
  const barrel = `${toPlace?.prefix ?? dirname(v.to)}/index.ts`;
  const spec = relativeImportSpec(v.from, barrel);
  if (isType) {
    return {
      rule: v.rule,
      summary: `Re-export type via ${barrel} or promote shared type from ${v.to} to src/types/ (L2).`,
      steps: [
        `Add export type { ... } in ${barrel}, or extract the shared type from ${v.to} into src/types/ so both ${fromCtx} and ${toCtx} can import it.`,
        `Update ${v.from}:${v.line} to import type from '${spec}' (or src/types/).`,
      ],
      verify: 'pnpm quality:arch',
    };
  }
  return {
    rule: v.rule,
    summary: `Import ${toCtx}'s public barrel ${barrel} instead of internal file ${v.to}.`,
    steps: [
      `Export the public contract needed by ${fromCtx} from ${barrel} (or decouple via an L2 domain event in src/types/).`,
      `Update ${v.from}:${v.line} to import from '${spec}' instead of ${v.to}.`,
    ],
    verify: 'pnpm quality:arch',
  };
}

function buildCoreToPlatformRecipe(
  v: Violation,
  isType: boolean,
  fromPlace: RemediationPlacement | null
): RemediationRecipe {
  const fromLayer = fromPlace?.layer ?? 'L2/L3';
  const portFile = `${fromPlace?.prefix ?? dirname(v.from)}/ports.ts`;
  if (isType) {
    return {
      rule: v.rule,
      summary: `Extract pure data/port types out of L1 ${v.to} into src/types/ (L2) or ${portFile}.`,
      steps: [
        `Move the referenced type definition from ${v.to} into src/types/ (L2) or ${portFile} (${fromLayer}).`,
        `Update both ${v.from}:${v.line} and ${v.to} to import type from that lower-layer type file.`,
      ],
      verify: 'pnpm quality:arch',
    };
  }
  return {
    rule: v.rule,
    summary: `Invert L1 dependency ${v.to} behind a port interface in ${portFile} (${fromLayer}) and inject from L4/L5.`,
    steps: [
      `Define a narrow port interface in ${portFile} (${fromLayer}) for the operations used from ${v.to}.`,
      `Implement that port in ${v.to} (L1) and pass the adapter into ${v.from} from L4/L5 wiring.`,
      `Remove the direct import of ${v.to} at ${v.from}:${v.line}.`,
    ],
    verify: 'pnpm quality:arch',
  };
}

function buildUpwardRecipe(
  v: Violation,
  isType: boolean,
  fromPlace: RemediationPlacement | null,
  toPlace: RemediationPlacement | null
): RemediationRecipe {
  const fromLayer = fromPlace?.layer ?? 'lower layer';
  const toLayer = toPlace?.layer ?? 'outer layer';
  if (isType) {
    return {
      rule: v.rule,
      summary: `Move the shared type from ${toLayer} (${v.to}) down into src/types/ (L2) or ${fromPlace?.prefix ?? dirname(v.from)}/.`,
      steps: [
        `Extract the imported type from ${v.to} into src/types/ (L2 shared kernel) so ${fromLayer} and ${toLayer} both import it.`,
        `Update ${v.from}:${v.line} and ${v.to} to import type from the extracted L2 module.`,
      ],
      verify: 'pnpm quality:arch',
    };
  }
  return {
    rule: v.rule,
    summary: `Move helper from ${toLayer} (${v.to}) down to ${fromLayer}/L2, or inject it from the ${toLayer} caller.`,
    steps: [
      `Either move the pure helper in ${v.to} down into ${fromPlace?.prefix ?? 'src/utils/'} (${fromLayer}/L2), or accept it as a parameter/callback in ${v.from}.`,
      `Remove the upward import ${v.from}:${v.line} -> ${v.to}.`,
    ],
    verify: 'pnpm quality:arch',
  };
}

function buildVendorRecipe(
  v: Violation,
  fromPlace: RemediationPlacement | null
): RemediationRecipe {
  const fromLayer = fromPlace?.layer ?? 'L2/L3';
  const portFile = `${fromPlace?.prefix ?? dirname(v.from)}/ports.ts`;
  const adapterLoc = vendorAdapterHint(v.to);
  return {
    rule: v.rule,
    summary: `Wrap vendor SDK '${v.to}' in an L1 adapter (${adapterLoc}) behind a port in ${portFile} (${fromLayer}).`,
    steps: [
      `Define a vendor-agnostic port interface in ${portFile} (${fromLayer}) for '${v.to}'.`,
      `Implement the port in ${adapterLoc} (L1) and inject it from L4/L5.`,
      `Remove the direct '${v.to}' import at ${v.from}:${v.line}.`,
    ],
    verify: 'pnpm quality:arch',
  };
}

function buildCycleRecipe(v: Violation): RemediationRecipe {
  const targetIsBarrel = /(^|\/)index\.tsx?$/.test(v.to);
  const directHint = targetIsBarrel
    ? `Import the specific sibling module directly instead of barrel ${v.to}`
    : `Extract shared types/helpers from ${v.from} and ${v.to} into a leaf module`;
  return {
    rule: v.rule,
    summary: `Break static cycle ${v.from}:${v.line} -> ${v.to}: ${directHint}, or convert to import type / lazy import().`,
    steps: [
      `${directHint} so neither file statically imports the other.`,
      `If only types are needed at ${v.from}:${v.line}, switch to 'import type'; if only used at runtime inside a function, use lazy 'await import(...)'.`,
    ],
    verify: 'pnpm quality:arch',
  };
}

/** Structured single-turn remediation recipe for any architecture-gate violation. */
export function remediationFor(
  v: Violation,
  root = process.cwd(),
  map: Record<string, string> = LAYER_MAP
): RemediationRecipe {
  const fromPlace = resolvePlacement(v.from, map);
  const toPlace = v.rule === 'vendor' ? null : resolvePlacement(v.to, map);
  const isType = v.rule.startsWith('type-');
  const baseRule = isType ? v.rule.slice(5) : v.rule;

  switch (baseRule) {
    case 'orchestration-internal':
      return buildOrchestrationRecipe(v, isType, root, toPlace);
    case 'context-internal':
      return buildContextInternalRecipe(v, isType, fromPlace, toPlace);
    case 'core-to-platform':
      return buildCoreToPlatformRecipe(v, isType, fromPlace);
    case 'upward':
      return buildUpwardRecipe(v, isType, fromPlace, toPlace);
    case 'vendor':
      return buildVendorRecipe(v, fromPlace);
    case 'cycle':
      return buildCycleRecipe(v);
    default:
      return {
        rule: v.rule,
        summary: `Remove disallowed edge ${v.from}:${v.line} -> ${v.to} per architecture-layers.ts.`,
        steps: [`Refactor ${v.from}:${v.line} so it no longer imports ${v.to}.`],
        verify: 'pnpm quality:arch',
      };
  }
}

/** Single-line concrete fix hint for terminal output and GitHub Actions annotations. */
export function formatRemediationHint(
  v: Violation,
  root = process.cwd(),
  map: Record<string, string> = LAYER_MAP
): string {
  const recipe = remediationFor(v, root, map);
  return `${recipe.summary} [verify: ${recipe.verify}]`;
}
