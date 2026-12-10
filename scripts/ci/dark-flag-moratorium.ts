/**
 * CI ratchet blocking net-new `experiment` flags whenever
 * `dark_experiments > 50` or `expired_flags > 0`.
 *
 * Usage:
 *   npx tsx scripts/ci/dark-flag-moratorium.ts --base origin/main [--today YYYY-MM-DD] [--json]
 *
 * @module scripts/ci/dark-flag-moratorium
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  listAtBase,
  readAtBase,
  resolveBase,
} from '../../apps/cli/src/commands/quality/merge-base.js';
import { parseBackfill } from '../../src/config/flag-lifecycle-backfill.js';
import { isoDay } from '../../src/config/flag-lifecycle.js';
import { parseFlagFile, parseLegacy, type Spec } from '../flags/legacy-parse.js';
import { isMain } from '../flags/new-flag.js';

export const DARK_EXPERIMENT_CAP = 50;
export const EXPIRED_FLAG_CAP = 0;

export interface MoratoriumInput {
  readonly baseExperiments: readonly string[];
  readonly headExperiments: readonly string[];
  readonly darkExperiments: number;
  readonly expiredFlags: number;
  readonly maxDarkExperiments?: number;
  readonly maxExpiredFlags?: number;
}

export interface MoratoriumVerdict {
  readonly ok: boolean;
  readonly addedExperiments: readonly string[];
  readonly removedExperiments: readonly string[];
  readonly netNewExperiments: number;
  readonly darkExperiments: number;
  readonly expiredFlags: number;
  readonly maxDarkExperiments: number;
  readonly maxExpiredFlags: number;
  readonly reasons: readonly string[];
}

export interface ManifestSnapshot {
  readonly experiments: readonly string[];
  readonly darkExperiments: number;
  readonly expiredFlags: number;
  readonly expiredNames: readonly string[];
}

const CONFIG_DIR = 'src/config';
const BACKFILL_PATH = 'src/config/flag-lifecycle-backfill.ts';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isRegistryPath = (path: string): boolean =>
  /^src\/config\/flag-manifest[\w-]*\.ts$/.test(path) ||
  /^src\/config\/flags\/[A-Z][A-Z0-9_]*\.ts$/.test(path);

/** Parse flag name -> Spec from registry file texts. */
export function parseRegistrySpecs(texts: ReadonlyMap<string, string>): Map<string, Spec> {
  const out = new Map<string, Spec>();
  for (const [file, text] of texts) {
    const entries = file.includes('/flags/')
      ? [parseFlagFile(file, text)]
      : parseLegacy(file, text).entries;
    for (const entry of entries) out.set(entry.name, entry.spec);
  }
  return out;
}

/** Count experiment flags, dark experiments (default: 'off'), and expired flags. */
export function summarizeManifest(
  specs: ReadonlyMap<string, Spec>,
  backfill: ReadonlyMap<string, string>,
  today: string
): ManifestSnapshot {
  const experiments: string[] = [];
  const expiredNames: string[] = [];
  let darkExperiments = 0;

  for (const [name, spec] of specs) {
    const expires = spec.expires ?? backfill.get(name);
    if (expires && ISO_DATE_RE.test(expires) && expires < today) {
      expiredNames.push(name);
    }
    if (spec.kind === 'experiment') {
      experiments.push(name);
      if (spec.default === 'off') darkExperiments += 1;
    }
  }

  experiments.sort();
  expiredNames.sort();
  return {
    experiments,
    darkExperiments,
    expiredFlags: expiredNames.length,
    expiredNames,
  };
}

/**
 * Pure CI moratorium ratchet: blocks net-new `experiment` flags whenever
 * `darkExperiments > maxDarkExperiments` (50) or `expiredFlags > maxExpiredFlags` (0).
 */
export function evaluateMoratorium(input: MoratoriumInput): MoratoriumVerdict {
  const maxDarkExperiments = input.maxDarkExperiments ?? DARK_EXPERIMENT_CAP;
  const maxExpiredFlags = input.maxExpiredFlags ?? EXPIRED_FLAG_CAP;
  const baseSet = new Set(input.baseExperiments);
  const headSet = new Set(input.headExperiments);

  const addedExperiments = [...headSet].filter((name) => !baseSet.has(name)).sort();
  const removedExperiments = [...baseSet].filter((name) => !headSet.has(name)).sort();
  const netNewExperiments = addedExperiments.length - removedExperiments.length;

  const reasons: string[] = [];
  if (netNewExperiments > 0) {
    if (input.darkExperiments > maxDarkExperiments) {
      reasons.push(
        `dark_experiments (${input.darkExperiments}) exceeds moratorium cap (${maxDarkExperiments})`
      );
    }
    if (input.expiredFlags > maxExpiredFlags) {
      reasons.push(
        `expired_flags (${input.expiredFlags}) exceeds moratorium cap (${maxExpiredFlags})`
      );
    }
  }

  return {
    ok: reasons.length === 0,
    addedExperiments,
    removedExperiments,
    netNewExperiments,
    darkExperiments: input.darkExperiments,
    expiredFlags: input.expiredFlags,
    maxDarkExperiments,
    maxExpiredFlags,
    reasons,
  };
}

function readWorktreeRegistry(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const configDir = join(root, CONFIG_DIR);
  for (const file of readdirSync(configDir)) {
    const rel = `${CONFIG_DIR}/${file}`;
    if (isRegistryPath(rel)) out.set(rel, readFileSync(join(root, rel), 'utf8'));
  }
  const flagsDir = join(configDir, 'flags');
  for (const file of readdirSync(flagsDir)) {
    const rel = `${CONFIG_DIR}/flags/${file}`;
    if (isRegistryPath(rel)) out.set(rel, readFileSync(join(root, rel), 'utf8'));
  }
  return out;
}

function readBaseRegistry(baseRef: string, root: string): Map<string, string> {
  const paths = listAtBase(baseRef, [CONFIG_DIR], root).filter(isRegistryPath);
  return readAtBase(baseRef, paths, root);
}

export function runMoratoriumCheck(opts: {
  readonly baseRef?: string;
  readonly today?: string;
  readonly repoRoot?: string;
}): MoratoriumVerdict {
  const repoRoot = opts.repoRoot ?? process.cwd();
  const today = opts.today ?? process.env.FLAG_EXPIRY_TODAY ?? isoDay(new Date());
  const baseRef = opts.baseRef ?? resolveBase(undefined, repoRoot);

  const headSpecs = parseRegistrySpecs(readWorktreeRegistry(repoRoot));
  const baseSpecs = parseRegistrySpecs(readBaseRegistry(baseRef, repoRoot));
  const backfillText = readFileSync(join(repoRoot, BACKFILL_PATH), 'utf8');
  const backfill = parseBackfill(backfillText);

  const headSummary = summarizeManifest(headSpecs, backfill, today);
  const baseSummary = summarizeManifest(baseSpecs, backfill, today);

  return evaluateMoratorium({
    baseExperiments: baseSummary.experiments,
    headExperiments: headSummary.experiments,
    darkExperiments: headSummary.darkExperiments,
    expiredFlags: headSummary.expiredFlags,
  });
}

function parseCliArgs(argv: readonly string[]): {
  baseRef?: string;
  today?: string;
  json: boolean;
} {
  let baseRef: string | undefined;
  let today: string | undefined;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base' && argv[i + 1]) {
      baseRef = argv[i + 1];
      i += 1;
    } else if (arg === '--today' && argv[i + 1]) {
      today = argv[i + 1];
      i += 1;
    } else if (arg === '--json') {
      json = true;
    }
  }
  return { baseRef, today, json };
}

function main(): void {
  const { baseRef, today, json } = parseCliArgs(process.argv.slice(2));
  const verdict = runMoratoriumCheck({ baseRef, today });
  if (json) {
    process.stdout.write(`${JSON.stringify(verdict, null, 2)}\n`);
  } else {
    const status = verdict.ok ? 'PASS' : 'BLOCKED';
    process.stdout.write(
      `Dark-flag moratorium [${status}]: net_new=${verdict.netNewExperiments}, ` +
        `dark_experiments=${verdict.darkExperiments} (cap ${verdict.maxDarkExperiments}), ` +
        `expired_flags=${verdict.expiredFlags} (cap ${verdict.maxExpiredFlags})\n`
    );
    for (const reason of verdict.reasons) {
      process.stderr.write(`  - ${reason}\n`);
    }
  }
  if (!verdict.ok) process.exit(1);
}

if (isMain(import.meta.url)) main();
