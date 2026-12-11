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
import { existsSync, readFileSync, statSync, writeFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import ts from 'typescript';
import { fileURLToPath } from 'url';
import {
  APPROVED_GATEWAY_FILES,
  RAW_OUTBOUND_MODULES,
  RAW_OUTBOUND_PACKAGES,
  RAW_WRITE_SYMBOLS,
  TWILIO_MESSAGES_URL,
} from './action-gate-bypass-rules.js';

const ACTION_GATE_BYPASS_BASELINE = join(
  dirname(fileURLToPath(import.meta.url)),
  'action-gate-bypass-baseline.json'
);

export interface ActionGateBypassFinding {
  readonly file: string;
  readonly line: number;
  readonly primitive: string;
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

function resolveRelativeFile(root: string, from: string, spec: string): string | null {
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

export function scanFileForActionGateBypasses(
  root: string,
  file: string,
  text: string
): ActionGateBypassFinding[] {
  if (APPROVED_GATEWAY_FILES.has(file)) return [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const findings: ActionGateBypassFinding[] = [];
  const seen = new Set<string>();
  const add = (node: ts.Node, primitive: string): void => {
    if (seen.has(primitive)) return;
    seen.add(primitive);
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    findings.push({ file, line, primitive });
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
      `  action-gate-bypass  ${f.file}:${f.line} uses ${f.primitive}\n` +
        '      fix: route outbound sends/writes through UnifiedActionGate (src/services/actions/index.ts)'
    );
  }
  return true;
}
