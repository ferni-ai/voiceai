/**
 * ActionGate send-bypass AST ratchet for `pnpm quality:arch`.
 *
 * Scans every production file under `src/` with the TypeScript AST for direct
 * raw outbound send/write imports or calls outside APPROVED_GATEWAY_FILES.
 *
 * Grandfathered call sites on main are locked in `action-gate-bypass-baseline.json`.
 * Any new un-gated bypass fails CI. `--update` only lowers the baseline.
 *
 * @module quality/action-gate-bypass
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import ts from 'typescript';
import { fileURLToPath } from 'url';
import {
  APPROVED_GATEWAY_FILES,
  RAW_OUTBOUND_MODULES,
  RAW_OUTBOUND_PACKAGES,
  RAW_WRITE_SYMBOLS,
  TWILIO_MESSAGES_URL,
} from './action-gate-bypass-rules.js';
import { reexportsOf, resolveRelativeFile } from './action-gate-bypass-reexports.js';

const ACTION_GATE_BYPASS_BASELINE = join(
  dirname(fileURLToPath(import.meta.url)),
  'action-gate-bypass-baseline.json'
);

export interface ActionGateBypassFinding {
  readonly file: string;
  readonly line: number;
  readonly primitive: string;
  /** For a key reached through a re-export: how the imported names were found. */
  readonly via?: TakenHow;
}

export interface ActionGateBypassBaseline {
  readonly totalBypasses: number;
  readonly files: Record<string, string[]>;
}

function isTypeOnlyClause(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  const allTypes = (els?: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>): boolean =>
    !!els && els.length > 0 && els.every((e) => e.isTypeOnly);
  if (ts.isExportDeclaration(node)) {
    const clause = node.exportClause;
    return node.isTypeOnly || (!!clause && ts.isNamedExports(clause) && allTypes(clause.elements));
  }
  const clause = node.importClause;
  const named = clause?.namedBindings;
  return (
    !!clause &&
    (clause.isTypeOnly ||
      (!clause.name && !!named && ts.isNamedImports(named) && allTypes(named.elements)))
  );
}

function rawPackageOf(spec: string): string | null {
  for (const pkg of RAW_OUTBOUND_PACKAGES) {
    if (spec === pkg || spec.startsWith(`${pkg}/`)) return pkg;
  }
  return null;
}

function namedRuntimeImports(node: ts.ImportDeclaration): string[] {
  const bindings = node.importClause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return [];
  return bindings.elements
    .filter((el) => !el.isTypeOnly)
    .map((el) => (el.propertyName ?? el.name).text);
}

/**
 * How an import's names were found: listed in the import, read from its uses (`ns.x`,
 * `const { x } = await import(...)`), or not resolvable, in which case every name counts.
 */
type TakenHow = 'named' | 'resolved' | 'fallback';
type Taken = { readonly how: TakenHow; readonly names: readonly string[] };
const FALLBACK: Taken = { how: 'fallback', names: [] };

/** True when `n` is only a property or member name, not a use of a variable called that. */
function isMemberName(n: ts.Identifier): boolean {
  const p = n.parent;
  if (ts.isPropertyAccessExpression(p)) return p.name === n;
  if (ts.isQualifiedName(p)) return p.right === n;
  if (ts.isBindingElement(p)) return p.propertyName === n;
  const named =
    ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isMethodDeclaration(p);
  return (named || ts.isPropertySignature(p) || ts.isEnumMember(p)) && p.name === n;
}

/** Properties read off the variable `id` in its file; null when it is used any other way. */
function propertiesRead(id: ts.Identifier): string[] | null {
  const names: string[] = [];
  let escapes = false;
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n !== id && n.text === id.text && !isMemberName(n)) {
      const p = n.parent;
      if (ts.isPropertyAccessExpression(p) && p.expression === n) names.push(p.name.text);
      else if (ts.isElementAccessExpression(p) && ts.isStringLiteralLike(p.argumentExpression)) {
        names.push(p.argumentExpression.text);
      } else if (!ts.isTypeQueryNode(p) && !ts.isQualifiedName(p)) escapes = true;
    }
    ts.forEachChild(n, visit);
  };
  visit(id.getSourceFile());
  return escapes ? null : names;
}

/** Names taken by binding a module to `name`: a destructuring pattern or a variable. */
function boundNames(name: ts.BindingName): Taken {
  if (ts.isIdentifier(name)) {
    const read = propertiesRead(name);
    return read ? { how: 'resolved', names: read } : FALLBACK;
  }
  if (!ts.isObjectBindingPattern(name)) return FALLBACK;
  const keys = name.elements.map((el) =>
    el.dotDotDotToken ? undefined : (el.propertyName ?? el.name)
  );
  if (!keys.every((k) => k !== undefined && ts.isIdentifier(k))) return FALLBACK;
  return { how: 'resolved', names: keys.map((k) => (k as ts.Identifier).text) };
}

/** Names a dynamic `import()` or `require()` takes, from how its result is used. */
function dynamicNames(call: ts.CallExpression): Taken {
  let e: ts.Node = call;
  while (ts.isAwaitExpression(e.parent) || ts.isParenthesizedExpression(e.parent)) e = e.parent;
  const p = e.parent;
  if (ts.isPropertyAccessExpression(p) && p.name.text === 'then' && ts.isCallExpression(p.parent)) {
    const fn = p.parent.arguments[0];
    const param =
      fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? fn.parameters[0] : undefined;
    return param ? boundNames(param.name) : FALLBACK;
  }
  if (ts.isPropertyAccessExpression(p)) return { how: 'resolved', names: [p.name.text] };
  return ts.isVariableDeclaration(p) && p.initializer === e ? boundNames(p.name) : FALLBACK;
}

/** Names an import, `export … from`, `import()` or `require()` takes from its module. */
function takenNames(node: ts.Node): Taken {
  if (ts.isCallExpression(node)) return dynamicNames(node);
  if (ts.isExportDeclaration(node)) {
    const c = node.exportClause;
    if (!c || !ts.isNamedExports(c)) return FALLBACK;
    const names = c.elements
      .filter((e) => !e.isTypeOnly)
      .map((e) => (e.propertyName ?? e.name).text);
    return { how: 'named', names };
  }
  if (!ts.isImportDeclaration(node)) return FALLBACK;
  const clause = node.importClause;
  const named = [...namedRuntimeImports(node), ...(clause?.name ? ['default'] : [])];
  const ns =
    clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)
      ? clause.namedBindings.name
      : undefined;
  const vars = [clause?.name, ns].flatMap((v) => (v ? [boundNames(v)] : []));
  if (vars.length === 0) return { how: 'named', names: named };
  if (vars.some((v) => v.how === 'fallback')) return FALLBACK;
  return { how: 'resolved', names: [...named, ...vars.flatMap((v) => v.names)] };
}

/** Raw modules an import reaches through the re-exported names it takes. */
function sendsThroughReexports(
  root: string,
  target: string,
  node: ts.Node
): Array<[string, TakenHow]> {
  const names = reexportsOf(root, target);
  if (names.size === 0) return [];
  const taken = takenNames(node);
  return [...names]
    .filter(([name]) => taken.how === 'fallback' || taken.names.includes(name))
    .flatMap(([, { mods, whole }]) =>
      mods.map((mod): [string, TakenHow] => [mod, whole ? 'fallback' : taken.how])
    );
}

export function scanFileForActionGateBypasses(
  root: string,
  file: string,
  text: string
): ActionGateBypassFinding[] {
  if (APPROVED_GATEWAY_FILES.has(file)) return [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const findings: ActionGateBypassFinding[] = [];
  const seen = new Set<string>();
  const add = (node: ts.Node, primitive: string, via?: TakenHow): void => {
    if (seen.has(primitive)) return;
    seen.add(primitive);
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    findings.push(via ? { file, line, primitive, via } : { file, line, primitive });
  };

  const inspectSpec = (spec: string, node: ts.Node, names?: string[]): void => {
    const pkg = rawPackageOf(spec);
    if (pkg) {
      add(node, `pkg:${pkg}`);
      return;
    }
    const target = resolveRelativeFile(root, file, spec);
    if (!target) return;
    if (RAW_OUTBOUND_MODULES.has(target)) {
      add(node, `mod:${target}`);
      return;
    }
    for (const [mod, via] of sendsThroughReexports(root, target, node)) {
      add(node, `mod:${mod}`, via);
    }
    const watched = RAW_WRITE_SYMBOLS[target];
    if (!watched) return;
    if (!names || names.length === 0) {
      add(node, `mod:${target}`);
      return;
    }
    for (const sym of names) {
      if (watched.has(sym)) add(node, `sym:${target}#${sym}`);
    }
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !isTypeOnlyClause(node)
    ) {
      inspectSpec(node.moduleSpecifier.text, node, namedRuntimeImports(node));
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !isTypeOnlyClause(node)
    ) {
      inspectSpec(node.moduleSpecifier.text, node);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const arg0 = node.arguments[0];
      if (arg0 && ts.isStringLiteralLike(arg0)) {
        if (
          callee.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(callee) && callee.text === 'require')
        ) {
          inspectSpec(arg0.text, node);
        }
      }
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createSipParticipant') {
        add(node, 'call:createSipParticipant');
      }
    } else if (ts.isStringLiteralLike(node) && TWILIO_MESSAGES_URL.test(node.text)) {
      add(node, 'url:twilio-messages');
    } else if (ts.isTemplateExpression(node)) {
      const raw = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join('*');
      if (TWILIO_MESSAGES_URL.test(raw)) add(node, 'url:twilio-messages');
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return findings;
}

function scanActionGateBypasses(root: string, files: readonly string[]): ActionGateBypassFinding[] {
  const out: ActionGateBypassFinding[] = [];
  for (const file of files) {
    if (APPROVED_GATEWAY_FILES.has(file)) continue;
    out.push(...scanFileForActionGateBypasses(root, file, readFileSync(join(root, file), 'utf8')));
  }
  return out;
}

export function toActionGateBypassBaseline(
  findings: readonly ActionGateBypassFinding[]
): ActionGateBypassBaseline {
  const grouped = new Map<string, Set<string>>();
  for (const f of findings) {
    const set = grouped.get(f.file) ?? new Set<string>();
    set.add(f.primitive);
    grouped.set(f.file, set);
  }
  const files: Record<string, string[]> = {};
  let totalBypasses = 0;
  for (const file of [...grouped.keys()].sort()) {
    const prims = [...(grouped.get(file) ?? [])].sort();
    files[file] = prims;
    totalBypasses += prims.length;
  }
  return { totalBypasses, files };
}

export function newActionGateBypasses(
  base: ActionGateBypassBaseline,
  now: readonly ActionGateBypassFinding[]
): ActionGateBypassFinding[] {
  return now.filter((f) => !(base.files[f.file] ?? []).includes(f.primitive));
}

export function lowerActionGateBypassBaseline(
  base: ActionGateBypassBaseline,
  now: readonly ActionGateBypassFinding[]
): ActionGateBypassBaseline {
  const current = toActionGateBypassBaseline(now);
  const files: Record<string, string[]> = {};
  let totalBypasses = 0;
  for (const file of Object.keys(base.files).sort()) {
    const remaining = (base.files[file] ?? []).filter((p) =>
      (current.files[file] ?? []).includes(p)
    );
    if (remaining.length > 0) {
      files[file] = remaining;
      totalBypasses += remaining.length;
    }
  }
  return { totalBypasses, files };
}

export function actionGateBypassGate(
  root: string,
  files: readonly string[],
  args: readonly string[],
  say: (text: string) => unknown
): boolean {
  const now = scanActionGateBypasses(root, files);
  const current = toActionGateBypassBaseline(now);
  say(
    `\nActionGate send-bypass ratchet: ${current.totalBypasses} raw outbound send/write bypass(es) across ${Object.keys(current.files).length} file(s).`
  );
  const unresolved = now.filter((f) => f.via === 'fallback').length;
  if (unresolved > 0) {
    say(
      `  ${unresolved} of them through barrel imports whose used names could not be read: every sending re-exported raw module counted.`
    );
  }
  const write = (b: ActionGateBypassBaseline): void =>
    writeFileSync(ACTION_GATE_BYPASS_BASELINE, `${JSON.stringify(b, null, 2)}\n`);

  if (args.includes('--init-action-gate-bypass')) {
    write(current);
    return false;
  }
  if (!existsSync(ACTION_GATE_BYPASS_BASELINE)) {
    throw new Error(
      `No baseline at ${ACTION_GATE_BYPASS_BASELINE}: run with --init-action-gate-bypass`
    );
  }
  const base = JSON.parse(
    readFileSync(ACTION_GATE_BYPASS_BASELINE, 'utf8')
  ) as ActionGateBypassBaseline;
  if (args.includes('--update')) write(lowerActionGateBypassBaseline(base, now));
  const added = newActionGateBypasses(base, now);
  if (added.length === 0) return false;
  say(`\n❌ ${added.length} new raw outbound send/write bypass(es) outside UnifiedActionGate:`);
  for (const f of added) {
    say(
      `  action-gate-bypass  ${f.file}:${f.line} uses ${f.primitive}${f.via === 'fallback' ? ' (used names not resolvable)' : ''}\n` +
        '      fix: route outbound sends/writes through UnifiedActionGate (src/services/actions/index.ts)'
    );
  }
  return true;
}
