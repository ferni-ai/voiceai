/**
 * Finds tool failure branches that return plain text instead of a structured failure. Read by
 * tool-failure-returns.census.test.ts.
 *
 * A failure branch is a `catch` block whose nearest enclosing function is a tool's `execute`: a
 * method named execute, or a function assigned to an `execute` property, directly or through
 * wrapper calls (`execute: withGuard(async () => …)`). Each `return` in that block (not in a
 * function nested inside it, not in a nested catch, which counts on its own) passes when it
 * returns:
 * - an object literal with `success: false` (the ToolResult failure in tools/utils/tool-wrapper.ts,
 *   which result-errors.ts and the tool status reader both read as failed),
 * - a call to `failure(…)` (the tool-wrapper factory), or
 * - a const in the same file initialised to such an object.
 * Anything else (text, a bare return, another value) is an offender.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

/** Directory names never walked: tests, and the sealed eval sets' naming. */
const SKIP_DIR = /__tests__|fixtures|heldout|held-out|blind|sealed|corpus/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return SKIP_DIR.test(e.name) ? [] : walk(path);
    return /\.ts$/.test(e.name) && !/\.(?:test|spec|d)\.ts$/.test(e.name) ? [path] : [];
  });
}

/** Every tool source file: all ToolDefinitions live under src/tools/domains. */
export function toolSourceFiles(root: string): string[] {
  return walk(join(root, 'src/tools/domains'));
}

function unwrap(x: ts.Expression): ts.Expression {
  let e = x;
  while (
    ts.isParenthesizedExpression(e) ||
    ts.isAsExpression(e) ||
    ts.isSatisfiesExpression(e) ||
    ts.isNonNullExpression(e)
  ) {
    e = e.expression;
  }
  return e;
}

function nameOf(n: ts.Node): string {
  const { name } = n as { name?: ts.Node };
  return name !== undefined && ts.isIdentifier(name) ? name.text : '';
}

function isFailureObject(x: ts.Expression): boolean {
  const e = unwrap(x);
  return (
    ts.isObjectLiteralExpression(e) &&
    e.properties.some(
      (p) =>
        ts.isPropertyAssignment(p) &&
        nameOf(p) === 'success' &&
        p.initializer.kind === ts.SyntaxKind.FalseKeyword
    )
  );
}

/** Names of consts in the file initialised to a `success: false` object. */
function failureConsts(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      if (isFailureObject(n.initializer)) names.add(n.name.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return names;
}

function passes(x: ts.Expression | undefined, consts: Set<string>): boolean {
  if (!x) return false;
  const e = unwrap(x);
  if (isFailureObject(e)) return true;
  if (ts.isCallExpression(e) && ts.isIdentifier(e.expression)) {
    return e.expression.text === 'failure';
  }
  return ts.isIdentifier(e) && consts.has(e.text);
}

/** True when the catch's nearest enclosing function is a tool's execute. */
function inToolExecute(n: ts.CatchClause): boolean {
  let fn: ts.Node | undefined = n.parent;
  while (fn !== undefined && !ts.isFunctionLike(fn)) fn = fn.parent as ts.Node | undefined;
  if (fn === undefined) return false;
  if (ts.isMethodDeclaration(fn)) return nameOf(fn) === 'execute';
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return false;
  let up: ts.Node = fn.parent;
  while (ts.isCallExpression(up) || ts.isParenthesizedExpression(up) || ts.isAsExpression(up)) {
    up = up.parent;
  }
  return ts.isPropertyAssignment(up) && nameOf(up) === 'execute';
}

/** Lines (1-based) of the offending returns in one source text. */
export function offendingLines(source: string, fileName = 'tool.ts'): number[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const consts = failureConsts(sf);
  const lines: number[] = [];
  const inCatch = (n: ts.Node): void => {
    if (ts.isFunctionLike(n) || ts.isCatchClause(n)) return;
    if (ts.isReturnStatement(n) && !passes(n.expression, consts)) {
      lines.push(sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1);
    }
    ts.forEachChild(n, inCatch);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isCatchClause(n) && inToolExecute(n)) ts.forEachChild(n.block, inCatch);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return lines;
}

/** Offending returns per tool file (repo-relative path), files with none left out. */
export function failureReturnCensus(root: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const file of toolSourceFiles(root)) {
    const n = offendingLines(readFileSync(file, 'utf8'), file).length;
    if (n > 0) counts[relative(root, file)] = n;
  }
  return counts;
}
