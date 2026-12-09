/**
 * Kernel-helper duplicate rule for the architecture gate: blocks new duplicate
 * implementations of canonical memory domain helpers (`normalizeName`, `isForgotten`,
 * `hasContactData`) outside their canonical modules.
 *
 * Pre-existing legacy declarations are ratcheted in kernel-helper-duplicates-baseline.json
 * (shrink-only via `--update`); any new duplicate declaration fails CI. Pure imports and
 * `export { ... }` re-exports are allowed.
 *
 * @module quality/kernel-helper-duplicates
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import ts from 'typescript';
import { fileURLToPath } from 'url';

export const CANONICAL_HELPERS = {
  normalizeName: 'src/memory/domain/person-key.ts',
  isForgotten: 'src/memory/domain/forgotten.ts',
  hasContactData: 'src/memory/domain/contact-data.ts',
} as const;

export type KernelHelperName = keyof typeof CANONICAL_HELPERS;
export const KERNEL_HELPER_NAMES = Object.keys(CANONICAL_HELPERS) as readonly KernelHelperName[];
export type KernelHelperBaseline = Record<KernelHelperName, string[]>;

export const KERNEL_HELPER_BASELINE = join(
  dirname(fileURLToPath(import.meta.url)),
  'kernel-helper-duplicates-baseline.json'
);

export interface KernelHelperDeclaration {
  name: KernelHelperName;
  file: string;
  line: number;
}

const HELPER_SET = new Set<string>(KERNEL_HELPER_NAMES);

function isHelperName(name: string): name is KernelHelperName {
  return HELPER_SET.has(name);
}

/**
 * Find every function declaration (top-level or nested) and every top-level variable
 * declaration implementing one of the watched canonical helper names.
 */
export function kernelHelperDeclarations(
  root: string,
  files: readonly string[]
): KernelHelperDeclaration[] {
  const mention = new RegExp(`\\b(${KERNEL_HELPER_NAMES.join('|')})\\b`);
  const out: KernelHelperDeclaration[] = [];
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    if (!mention.test(text)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const seen = new Set<string>();
    const record = (name: KernelHelperName, node: ts.Node): void => {
      const key = `${name}:${file}`;
      if (seen.has(key)) return;
      seen.add(key);
      const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      out.push({ name, file, line });
    };
    for (const stmt of sf.statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name) && isHelperName(decl.name.text)) {
            record(decl.name.text, decl);
          }
        }
      }
    }
    const visitFunctions = (node: ts.Node): void => {
      if (ts.isFunctionDeclaration(node) && node.name && isHelperName(node.name.text)) {
        record(node.name.text, node);
      }
      ts.forEachChild(node, visitFunctions);
    };
    visitFunctions(sf);
  }
  return out;
}

/** Non-canonical declarations grouped by helper name, sorted. */
export function toKernelHelperBaseline(
  decls: readonly KernelHelperDeclaration[]
): KernelHelperBaseline {
  const filesFor = (name: KernelHelperName): string[] =>
    [
      ...new Set(
        decls
          .filter((d) => d.name === name && d.file !== CANONICAL_HELPERS[name])
          .map((d) => d.file)
      ),
    ].sort();
  return Object.fromEntries(
    KERNEL_HELPER_NAMES.map((n) => [n, filesFor(n)])
  ) as KernelHelperBaseline;
}

/** Duplicate declarations not in the canonical module and not grandfathered in `base`. */
export function newHelperDuplicates(
  base: KernelHelperBaseline,
  now: readonly KernelHelperDeclaration[]
): KernelHelperDeclaration[] {
  return now.filter((d) => {
    if (d.file === CANONICAL_HELPERS[d.name]) return false;
    return !(base[d.name] ?? []).includes(d.file);
  });
}

/** Shrink-only baseline update: drops removed duplicates, never adds new ones. */
export function lowerKernelHelperBaseline(
  base: KernelHelperBaseline,
  now: readonly KernelHelperDeclaration[]
): KernelHelperBaseline {
  const current = toKernelHelperBaseline(now);
  return Object.fromEntries(
    KERNEL_HELPER_NAMES.map((n) => [n, (base[n] ?? []).filter((f) => current[n].includes(f))])
  ) as KernelHelperBaseline;
}

/**
 * Gate step wired into architecture-gate.ts. Returns true when any new duplicate helper
 * declaration is found so the caller can fail the run.
 */
export function kernelHelperDuplicateGate(
  root: string,
  files: readonly string[],
  args: readonly string[],
  say: (t: string) => unknown
): boolean {
  const now = kernelHelperDeclarations(root, files);
  const nonCanonical = now.filter((d) => d.file !== CANONICAL_HELPERS[d.name]);
  const summary = KERNEL_HELPER_NAMES.map(
    (n) => `${n} ${nonCanonical.filter((d) => d.name === n).length}`
  ).join(', ');
  say(`Kernel helper duplicates (kernel-duplicates rule): ${summary}.`);
  const write = (b: KernelHelperBaseline): void =>
    writeFileSync(KERNEL_HELPER_BASELINE, JSON.stringify(b, null, 1) + '\n');
  if (!existsSync(KERNEL_HELPER_BASELINE)) {
    throw new Error(`No baseline at ${KERNEL_HELPER_BASELINE}`);
  }
  const base = JSON.parse(readFileSync(KERNEL_HELPER_BASELINE, 'utf8')) as KernelHelperBaseline;
  if (args.includes('--update')) write(lowerKernelHelperBaseline(base, now));
  const added = newHelperDuplicates(base, now);
  if (added.length === 0) return false;
  say(`\n❌ ${added.length} new duplicate implementation(s) of a canonical memory helper:`);
  for (const d of added) {
    say(
      `  kernel-duplicates  ${d.file}:${d.line} declares ${d.name}\n      fix: import ${d.name} from ${CANONICAL_HELPERS[d.name]} (or src/memory/index.ts) instead of re-implementing it`
    );
  }
  return true;
}
