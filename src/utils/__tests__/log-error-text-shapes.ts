/**
 * Which logger calls log error text under a key other than err/error: the shape the error-text
 * ratchet (log-error-text-ratchet.test.ts) fails on. Split out, like log-name-shapes.ts, so the
 * shape can be read without vitest.
 *
 * The safe logger's serializer cuts quoted spans out of error text only in err/error fields
 * (utils/error-class.ts, utils/error-text.ts, #4949). Under any other key the text goes out whole,
 * and an error message can quote a caller's words, a model's output, an email or a phone number.
 * Log the error as `err: e` instead, or its class or length.
 *
 * The rule, over the TypeScript AST: a call `<logger>.<level>({ ... }, ...)` whose first argument
 * is an object literal, and a property of it keyed other than err/error whose value reads error
 * text:
 * - `<x>.message` or `<x>.stack`, not followed by a member (`.length` passes);
 * - `String(<x>)`, not followed by a member;
 * - a template that interpolates `${<x>}`;
 * where `<x>` names an error: `e`, `ex`, `exc`, `cause`, `reason`, `warning`, any name holding
 * "err" (`err`, `geoErr`, `parseError`, `errorObj`), as a member chain (`crashEvent.error`) or a
 * cast (`(geoErr as Error)`).
 * A logger is a receiver named log, logger, *Log, *Logger or getLogger(...); console is not.
 *
 * A lower bound: fields built in a variable first, spreads, shorthand `{ message }`, other
 * receivers and console are not read.
 */
import ts from 'typescript';

const LEVELS = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal']);
const ERROR_KEYS = new Set(['err', 'error']);

const NAME = String.raw`(?:[\w$]*(?:[eE]rr|ERR)[\w$]*|e|ex|exc|cause|reason|warning)`;
const CHAIN = String.raw`(?:[\w$]+\??\.)*${NAME}`;
const NOT_A_MEMBER = String.raw`(?!\s*\??\.[\w$])`;
/** The value of a property that reads error text. */
export const ERROR_TEXT = new RegExp(
  [
    String.raw`(?:^|[^\w$.])${CHAIN}\??\.(?:message|stack)\b${NOT_A_MEMBER}`,
    String.raw`\(\s*${CHAIN}\s+as\s+[\w$.]+\s*\)\??\.(?:message|stack)\b${NOT_A_MEMBER}`,
    String.raw`\bString\(\s*${CHAIN}\s*(?:\?\?[^()]*)?\)${NOT_A_MEMBER}`,
    String.raw`\$\{\s*${CHAIN}\s*\}`,
  ].join('|')
);

/**
 * A level name after a dot anywhere in a file: `.warn`, `. warn`, `?.warn`, also split over
 * lines. No paren is required, so type arguments (`.warn<Ctx>(`) and a comment before the paren
 * still count. With ERROR_TEXT over the whole source, it decides which files are worth parsing:
 * a file with no level name or no error-text shape cannot have a site, and most files skip the
 * parse. Neither regex has the g flag, so `.test` keeps no state between files.
 */
const LEVEL_CALL = /\.\s*(?:trace|debug|info|warn|error|fatal)\b/;

/** A receiver that is a logger: `log`, `this.logger`, `childLog`, `getLogger()`. */
function isLogger(receiver: string): boolean {
  if (/^console\b/.test(receiver)) return false;
  return (
    /getLogger\(/.test(receiver) ||
    /(?:^|\.)(?:log|logger|[A-Za-z]*Logger|[A-Za-z]*Log)$/.test(receiver)
  );
}

export interface ErrorTextLog {
  /** 1-based line of the property. */
  line: number;
  /** What the property logs, as written: `errorMessage: error.message`. A stable key. */
  what: string;
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The properties in `source` that log error text under a key other than err/error. */
export function errorTextLogsIn(source: string, fileName = 'x.ts'): ErrorTextLog[] {
  if (!LEVEL_CALL.test(source) || !ERROR_TEXT.test(source)) return [];
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false);
  const found: ErrorTextLog[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      LEVELS.has(node.expression.name.text) &&
      isLogger(node.expression.expression.getText(sf))
    ) {
      const first = node.arguments[0];
      if (first !== undefined && ts.isObjectLiteralExpression(first)) {
        for (const p of first.properties) {
          if (!ts.isPropertyAssignment(p)) continue;
          const key = p.name.getText(sf).replace(/['"]/g, '');
          const value = p.initializer.getText(sf);
          if (ERROR_KEYS.has(key) || !ERROR_TEXT.test(value)) continue;
          const line = sf.getLineAndCharacterOfPosition(p.getStart(sf)).line + 1;
          found.push({ line, what: squash(`${key}: ${value}`) });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}
