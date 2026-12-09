/**
 * Zero-PII log guard for the architecture gate: rejects raw PII field keys passed
 * directly into structured logger calls inside ontology, dreaming, and reasoning code.
 *
 * Logs in these layers must emit opaque IDs, counts, hashes, latencies, or enum reasons
 * only — never raw quotes, fact values, transcripts, display names, phone numbers,
 * emails, or raw message bodies.
 *
 * @module quality/zero-pii-log-guard
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';

export const ZERO_PII_LOG_ROOTS = [
  'src/memory/ontology',
  'src/intelligence/dreaming',
  'src/intelligence/reasoning',
] as const;

export const FORBIDDEN_PII_LOG_KEYS = [
  'quote',
  'rawQuote',
  'factValue',
  'transcript',
  'displayName',
  'phoneNumber',
  'email',
  'rawBody',
] as const;

export type ForbiddenPiiLogKey = (typeof FORBIDDEN_PII_LOG_KEYS)[number];

const FORBIDDEN_KEY_SET = new Set<string>(FORBIDDEN_PII_LOG_KEYS);
const LOG_METHODS = new Set(['info', 'warn', 'error', 'debug', 'trace', 'fatal']);
const LOGGER_NAME = /^(?:log|logger)$|(?:Log|Logger)$/;

export interface ZeroPiiLogViolation {
  file: string;
  line: number;
  method: string;
  key: ForbiddenPiiLogKey;
}

export function isZeroPiiLogPath(file: string): boolean {
  return ZERO_PII_LOG_ROOTS.some((root) => file === root || file.startsWith(`${root}/`));
}

function isLoggerReceiver(expr: ts.Expression): boolean {
  if (ts.isIdentifier(expr)) return LOGGER_NAME.test(expr.text);
  if (ts.isPropertyAccessExpression(expr)) return LOGGER_NAME.test(expr.name.text);
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
    return expr.expression.text === 'createLogger' || expr.expression.text === 'getLogger';
  }
  return false;
}

function propertyKeyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name)) return name.text;
  if (ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
  return null;
}

function inspectLogArg(
  arg: ts.Node,
  sf: ts.SourceFile,
  file: string,
  method: string,
  out: ZeroPiiLogViolation[]
): void {
  if (ts.isFunctionLike(arg)) return;
  if (ts.isObjectLiteralExpression(arg)) {
    for (const prop of arg.properties) {
      if (ts.isShorthandPropertyAssignment(prop)) {
        const key = prop.name.text;
        if (FORBIDDEN_KEY_SET.has(key)) {
          out.push({
            file,
            line: sf.getLineAndCharacterOfPosition(prop.getStart()).line + 1,
            method,
            key: key as ForbiddenPiiLogKey,
          });
        }
      } else if (ts.isPropertyAssignment(prop)) {
        const key = propertyKeyName(prop.name);
        if (key && FORBIDDEN_KEY_SET.has(key)) {
          out.push({
            file,
            line: sf.getLineAndCharacterOfPosition(prop.getStart()).line + 1,
            method,
            key: key as ForbiddenPiiLogKey,
          });
        }
        inspectLogArg(prop.initializer, sf, file, method, out);
      } else if (ts.isSpreadAssignment(prop)) {
        inspectLogArg(prop.expression, sf, file, method, out);
      }
    }
    return;
  }
  ts.forEachChild(arg, (child) => inspectLogArg(child, sf, file, method, out));
}

function scanFile(root: string, file: string): ZeroPiiLogViolation[] {
  const text = readFileSync(join(root, file), 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: ZeroPiiLogViolation[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if (LOG_METHODS.has(method) && isLoggerReceiver(node.expression.expression)) {
        for (const arg of node.arguments) inspectLogArg(arg, sf, file, method, out);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Scan all production files under ZERO_PII_LOG_ROOTS for raw PII keys in logger calls. */
export function scanZeroPiiLogs(root: string, files: readonly string[]): ZeroPiiLogViolation[] {
  return files.filter(isZeroPiiLogPath).flatMap((file) => scanFile(root, file));
}

/**
 * Gate step wired into architecture-gate.ts. Returns true when any forbidden PII field
 * key is passed into a logger object literal so the caller can fail the run.
 */
export function zeroPiiLogGate(
  root: string,
  files: readonly string[],
  say: (t: string) => unknown
): boolean {
  const violations = scanZeroPiiLogs(root, files);
  say(`Zero-PII log guard (zero-pii-log-guard rule): ${violations.length} violation(s).`);
  if (violations.length === 0) return false;
  say(`\n❌ ${violations.length} zero-pii-log-guard violation(s):`);
  for (const v of violations) {
    say(
      `  zero-pii-log-guard  ${v.file}:${v.line} log.${v.method}({ ${v.key} })\n      fix: never log raw PII keys (${FORBIDDEN_PII_LOG_KEYS.join(', ')}); emit opaque IDs, hashes, counts, or enum reasons instead`
    );
  }
  return true;
}
