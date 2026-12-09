/**
 * Memory-purity rule for the architecture gate: domain, port, use-case, mapping,
 * dreaming and reasoning layers must stay pure and never import Firestore directly.
 *
 * Only `adapters/firestore/**` (or an explicit ratcheted legacy baseline, shrink-only)
 * may import `@google-cloud/firestore`, `firebase-admin/firestore`, internal Firestore
 * wrappers, or `getFirestore` / `getAdminFirestore` / `getFirestoreDb`.
 *
 * @module quality/memory-purity
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import ts from 'typescript';
import { fileURLToPath } from 'url';

export const MEMORY_PURITY_ROOTS = [
  'src/memory/domain',
  'src/memory/use-cases',
  'src/memory/ontology/domain',
  'src/memory/ontology/ports',
  'src/memory/ontology/use-cases',
  'src/memory/ontology/mapping',
  'src/intelligence/dreaming',
  'src/intelligence/reasoning',
] as const;

export const MEMORY_PURITY_BASELINE = join(
  dirname(fileURLToPath(import.meta.url)),
  'memory-purity-baseline.json'
);

const FIRESTORE_PACKAGES = [
  '@google-cloud/firestore',
  'firebase-admin/firestore',
  'firebase-admin',
];
const FIRESTORE_HELPER_MODULES =
  /(?:^|\/)(?:firebase-admin-app|firestore-query|firestore-utils|safe-firestore)(?:\.(?:[cm]?[jt]sx?))?$/;
const FIRESTORE_NAMED_IMPORTS = new Set(['getFirestore', 'getAdminFirestore', 'getFirestoreDb']);

export interface MemoryPurityViolation {
  file: string;
  target: string;
  line: number;
}

export const memoryPurityKey = (v: Pick<MemoryPurityViolation, 'file' | 'target'>): string =>
  `${v.file} -> ${v.target}`;

/** True when `file` sits inside one of the pure memory/ontology/dreaming/reasoning roots. */
export function isMemoryPurityPath(file: string): boolean {
  if (file.includes('/adapters/firestore/')) return false;
  return MEMORY_PURITY_ROOTS.some((root) => file === root || file.startsWith(`${root}/`));
}

function forbiddenSpecifier(spec: string): string | null {
  for (const pkg of FIRESTORE_PACKAGES) {
    if (spec === pkg || spec.startsWith(`${pkg}/`)) return spec;
  }
  if (spec.startsWith('.') && FIRESTORE_HELPER_MODULES.test(spec)) return spec;
  return null;
}

function forbiddenNamedImports(node: ts.ImportDeclaration): string[] {
  const named = node.importClause?.namedBindings;
  if (!named || !ts.isNamedImports(named)) return [];
  const hits: string[] = [];
  for (const el of named.elements) {
    const imported = el.propertyName?.text ?? el.name.text;
    if (FIRESTORE_NAMED_IMPORTS.has(imported)) hits.push(imported);
  }
  return hits;
}

function scanFile(root: string, file: string): MemoryPurityViolation[] {
  const text = readFileSync(join(root, file), 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = new Map<string, MemoryPurityViolation>();
  const record = (target: string, node: ts.Node): void => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const key = `${file} -> ${target}`;
    if (!found.has(key)) found.set(key, { file, target, line });
  };
  const checkSpec = (spec: string, node: ts.Node): void => {
    const bad = forbiddenSpecifier(spec);
    if (bad) record(bad, node);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      const bad = forbiddenSpecifier(spec);
      if (bad) record(bad, node);
      else for (const name of forbiddenNamedImports(node)) record(`${spec}#${name}`, node);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      checkSpec(node.moduleSpecifier.text, node);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const expr = node.moduleReference.expression;
      if (ts.isStringLiteral(expr)) checkSpec(expr.text, node);
    } else if (
      ts.isCallExpression(node) &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword) checkSpec(node.arguments[0].text, node);
      else if (ts.isIdentifier(callee) && callee.text === 'require') {
        checkSpec(node.arguments[0].text, node);
      }
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      checkSpec(node.argument.literal.text, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...found.values()];
}

/** Scan all production files under MEMORY_PURITY_ROOTS for direct Firestore imports. */
export function scanMemoryPurity(root: string, files: readonly string[]): MemoryPurityViolation[] {
  return files.filter(isMemoryPurityPath).flatMap((file) => scanFile(root, file));
}

export function newMemoryPurityViolations(
  base: readonly string[],
  now: readonly MemoryPurityViolation[]
): MemoryPurityViolation[] {
  const allowed = new Set(base);
  return now.filter((v) => !allowed.has(memoryPurityKey(v)));
}

export function lowerMemoryPurityBaseline(
  base: readonly string[],
  now: readonly MemoryPurityViolation[]
): string[] {
  const current = new Set(now.map(memoryPurityKey));
  return [...new Set(base.filter((k) => current.has(k)))].sort();
}

/**
 * Gate step wired into architecture-gate.ts. Returns true when any new memory-purity
 * violation is detected so the caller can fail the run.
 */
export function memoryPurityGate(
  root: string,
  files: readonly string[],
  args: readonly string[],
  say: (t: string) => unknown
): boolean {
  const now = scanMemoryPurity(root, files);
  const base: string[] = existsSync(MEMORY_PURITY_BASELINE)
    ? (JSON.parse(readFileSync(MEMORY_PURITY_BASELINE, 'utf8')) as string[])
    : [];
  if (args.includes('--update')) {
    writeFileSync(
      MEMORY_PURITY_BASELINE,
      JSON.stringify(lowerMemoryPurityBaseline(base, now), null, 1) + '\n'
    );
  }
  const added = newMemoryPurityViolations(base, now);
  say(`Memory purity (memory-purity rule): ${now.length} violation(s) (${added.length} new).`);
  if (added.length === 0) return false;
  say(`\n❌ ${added.length} memory-purity violation(s) (Firestore import inside a pure layer):`);
  for (const v of added) {
    say(
      `  memory-purity  ${v.file}:${v.line} -> ${v.target}\n      fix: keep domain/use-case/port/mapping/dreaming/reasoning layers pure; depend on a port interface implemented under adapters/firestore/`
    );
  }
  return true;
}
