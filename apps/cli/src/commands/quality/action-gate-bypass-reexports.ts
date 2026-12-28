/**
 * Re-export resolution for the ActionGate send-bypass ratchet (action-gate-bypass.ts): which raw
 * outbound modules each name a module exports reaches, through `export … from`, local export lists
 * and `export default` of imported bindings, up to BARREL_HOPS barrels.
 *
 * @module quality/action-gate-bypass-reexports
 */
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import ts from 'typescript';
import { NON_SEND_RAW_EXPORTS, RAW_OUTBOUND_MODULES } from './action-gate-bypass-rules.js';

/** The repo file a relative specifier names, or null for a package or a missing file. */
export function resolveRelativeFile(root: string, from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = relative(root, resolve(root, dirname(from), spec)).replace(/\.(js|ts|mjs|cjs)$/, '');
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    base,
  ]) {
    const abs = join(root, candidate);
    if (existsSync(abs) && statSync(abs).isFile()) return candidate;
  }
  return null;
}

/** Barrel files followed from an imported module before giving up (cycles stop sooner). */
const BARREL_HOPS = 3;

const parseFile = (root: string, file: string): ts.SourceFile =>
  ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest, false);

/** Names a module exports from its own declarations, `default` included. */
function declaredExports(sf: ts.SourceFile): string[] {
  return sf.statements.flatMap((st) => {
    if (ts.isExportAssignment(st)) return st.isExportEquals === true ? [] : ['default'];
    const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) : undefined;
    if (mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) !== true) return [];
    if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) return ['default'];
    if (ts.isVariableStatement(st)) {
      return st.declarationList.declarations.flatMap((d) =>
        ts.isIdentifier(d.name) ? [d.name.text] : []
      );
    }
    const named = ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) ? st.name : undefined;
    return named ? [named.text] : [];
  });
}

/** True for a raw module's name that sends: not on its NON_SEND_RAW_EXPORTS entry. */
const sends = (mod: string, name: string): boolean => NON_SEND_RAW_EXPORTS[mod]?.has(name) !== true;

/**
 * The raw outbound modules one exported name reaches. `whole` marks a namespace passed on whole: which
 * of its names a consumer uses is not resolved, so every module behind it counts as a fallback.
 */
export type Reached = { readonly mods: readonly string[]; readonly whole: boolean };
export type RawNames = Map<string, Reached>;
const NONE: Reached = { mods: [], whole: false };

/** What one name of a raw module reaches; `*` is the whole module, as a namespace. */
function rawModuleReach(root: string, target: string, name: string): Reached {
  if (name !== '*') return sends(target, name) ? { mods: [target], whole: false } : NONE;
  const sending = declaredExports(parseFile(root, target)).some((n) => sends(target, n));
  return { mods: sending ? [target] : [], whole: true };
}

/** What one name of a module's re-exports reaches; `*` is all of them, as a namespace. */
const passedReach = (passed: RawNames, name: string): Reached =>
  name === '*'
    ? { mods: [...new Set([...passed.values()].flatMap((r) => r.mods))], whole: true }
    : (passed.get(name) ?? NONE);

/** Resolves names taken from the modules one file imports, reading each module once. */
interface Reacher {
  passed(target: string): RawNames;
  reach(target: string, name: string): Reached;
}

function reacher(root: string, seen: ReadonlySet<string>): Reacher {
  const cache = new Map<string, RawNames>();
  const passed = (target: string): RawNames => {
    const names = cache.get(target) ?? rawReexports(root, target, seen);
    cache.set(target, names);
    return names;
  };
  const reach = (target: string, name: string): Reached =>
    RAW_OUTBOUND_MODULES.has(target)
      ? rawModuleReach(root, target, name)
      : passedReach(passed(target), name);
  return { passed, reach };
}

/** `[exported, name taken from target]` pairs of one `export … from`; `*` for a namespace. */
function exportPairs(
  root: string,
  target: string,
  clause: ts.NamedExportBindings | undefined,
  r: Reacher
): Array<[string, string]> {
  if (clause && ts.isNamespaceExport(clause)) return [[clause.name.text, '*']];
  if (clause) {
    return clause.elements
      .filter((el) => !el.isTypeOnly)
      .map((el): [string, string] => [el.name.text, (el.propertyName ?? el.name).text]);
  }
  const names = RAW_OUTBOUND_MODULES.has(target)
    ? declaredExports(parseFile(root, target))
    : [...r.passed(target).keys()];
  return names.filter((n) => n !== 'default').map((n): [string, string] => [n, n]);
}

/** What one `export … from` statement passes on from raw outbound modules. */
function rawNamesOf(
  root: string,
  file: string,
  st: ts.ExportDeclaration,
  r: Reacher
): Array<[string, Reached]> {
  const spec = st.moduleSpecifier;
  const target =
    spec && ts.isStringLiteral(spec) ? resolveRelativeFile(root, file, spec.text) : null;
  if (target === null || st.isTypeOnly) return [];
  return exportPairs(root, target, st.exportClause, r).flatMap(
    ([exported, name]): Array<[string, Reached]> => {
      const reached = r.reach(target, name);
      return reached.mods.length > 0 ? [[exported, reached]] : [];
    }
  );
}

/** A file's imported bindings: local name → [specifier, imported name, or `*` for a namespace]. */
function importedBindings(sf: ts.SourceFile): Map<string, readonly [string, string]> {
  const out = new Map<string, readonly [string, string]>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    const clause = st.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const spec = st.moduleSpecifier.text;
    if (clause.name) out.set(clause.name.text, [spec, 'default']);
    const b = clause.namedBindings;
    if (b && ts.isNamespaceImport(b)) out.set(b.name.text, [spec, '*']);
    for (const el of b && ts.isNamedImports(b) ? b.elements : []) {
      if (!el.isTypeOnly) out.set(el.name.text, [spec, (el.propertyName ?? el.name).text]);
    }
  }
  return out;
}

/** `[exported, local]` pairs of `export { a, a as b }` and `export default a`. */
function localExportPairs(st: ts.Statement): Array<[string, string]> {
  if (ts.isExportAssignment(st)) {
    const e = st.expression;
    return st.isExportEquals !== true && ts.isIdentifier(e) ? [['default', e.text]] : [];
  }
  if (!ts.isExportDeclaration(st) || st.moduleSpecifier || st.isTypeOnly) return [];
  const clause = st.exportClause;
  if (!clause || !ts.isNamedExports(clause)) return [];
  return clause.elements
    .filter((el) => !el.isTypeOnly)
    .map((el): [string, string] => [el.name.text, (el.propertyName ?? el.name).text]);
}

/** Names a file re-exports from raw outbound modules, through up to BARREL_HOPS barrels. */
function rawReexports(root: string, file: string, seen: ReadonlySet<string> = new Set()): RawNames {
  const out: RawNames = new Map();
  if (seen.size >= BARREL_HOPS || seen.has(file) || !existsSync(join(root, file))) return out;
  const r = reacher(root, new Set(seen).add(file));
  const sf = parseFile(root, file);
  const imports = importedBindings(sf);
  const local = (exported: string, name: string): Array<[string, Reached]> => {
    const bound = imports.get(name);
    const target = bound ? resolveRelativeFile(root, file, bound[0]) : null;
    const reached = bound && target !== null ? r.reach(target, bound[1]) : NONE;
    return reached.mods.length > 0 ? [[exported, reached]] : [];
  };
  for (const st of sf.statements) {
    const found =
      ts.isExportDeclaration(st) && st.moduleSpecifier
        ? rawNamesOf(root, file, st, r)
        : localExportPairs(st).flatMap(([exported, name]) => local(exported, name));
    for (const [name, reached] of found) {
      if (!out.has(name)) out.set(name, reached);
    }
  }
  return out;
}

/** Each module's re-exported raw names, computed once per module per run. */
const moduleReexports = new Map<string, RawNames>();

/** Names `target` re-exports from raw outbound modules (cached). */
export function reexportsOf(root: string, target: string): RawNames {
  const key = join(root, target);
  const names = moduleReexports.get(key) ?? rawReexports(root, target);
  moduleReexports.set(key, names);
  return names;
}
