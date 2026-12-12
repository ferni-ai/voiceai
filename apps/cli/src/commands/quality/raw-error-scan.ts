/**
 * The parser behind quality:raw-error-logs: which log calls pass error text instead of
 * errorFields / errorSummary / errorClass / errorStatus / errorFrames (src/utils/error-class.ts).
 *
 * An argument is raw when it reads error text: a catch clause variable, a .catch((x) => ...)
 * parameter, any .message / .stack, a callee's returned .error (a { success, error } result), or,
 * followed to a fixed point, a variable whose initialiser or later assignment reads one of those
 * (an object or a message template built first and logged later). Variables are matched by
 * symbol, so an unrelated variable with the same name in another function is not followed.
 * x.length and a numeric field such as previousErrorCount are not error text.
 *
 * @module quality/raw-error-scan
 */
import ts from 'typescript';

/** Calls that turn an error into safe fields; nothing inside them counts. */
const SAFE = new Set(['errorFields', 'errorSummary', 'errorClass', 'errorStatus', 'errorFrames']);
/** Calls whose result is the text of their argument. */
const KEEPS_TEXT = new Set([
  'String',
  'JSON.stringify',
  'inspect',
  'util.inspect',
  'format',
  'util.format',
]);
/** Operators whose result is a boolean, whatever the operands hold. */
const TESTS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.InstanceOfKeyword,
  ts.SyntaxKind.InKeyword,
]);
const LEVELS = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal']);
/** Any logger-shaped receiver: log, logger, diag, and names ending in Log / Logger (turnLog, this.logger). */
const LOGGER = /(^|\.)(log|logger|diag|[A-Za-z_$][\w$]*(Log|Logger))$/;

/** Reviewed log calls that keep a raw read, by file and message, each with its reason. */
export const ALLOW: ReadonlyArray<{ file: string; message: string; reason: string }> = [
  {
    file: 'src/agents/multi-agent/live-call-behaviors.ts',
    message: 'SESSION_INTERRUPT',
    reason:
      "one frame of a freshly built new Error()'s stack: the caller's code location, no error text",
  },
];

export interface LogSite {
  line: number;
  text: string;
  reason?: string;
}
export interface LogScan {
  calls: number;
  raw: LogSite[];
  allowed: LogSite[];
}

const isCatchCallback = (n: ts.Node): n is ts.ArrowFunction | ts.FunctionExpression =>
  (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) &&
  ts.isCallExpression(n.parent) &&
  ts.isPropertyAccessExpression(n.parent.expression) &&
  n.parent.expression.name.text === 'catch';

/** The variable a write lands in: x = ..., x.a.b = ..., x[k] = .... */
function rootIdent(e: ts.Expression): ts.Identifier | undefined {
  while (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) e = e.expression;
  return ts.isIdentifier(e) ? e : undefined;
}

function unwrap(e: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e))
    e = e.expression;
  return e;
}

/** The log calls of one parsed file, split into raw and allowlisted sites. */
export function scanFile(file: string, src: ts.SourceFile, checker: ts.TypeChecker): LogScan {
  const symbolOf = (id: ts.Identifier): ts.Symbol | undefined =>
    ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id
      ? checker.getShorthandAssignmentValueSymbol(id.parent)
      : checker.getSymbolAtLocation(id);
  const errs = new Set<ts.Symbol>();
  // Objects that got error text in a property (data.error = err.message): raw when passed whole
  // (log.warn(data)), not when another field is read (job.type).
  const holders = new Set<ts.Symbol>();
  const addSym = (id: ts.Identifier): void => {
    const s = symbolOf(id);
    if (s) errs.add(s);
  };
  (function collect(n: ts.Node): void {
    if (ts.isCatchClause(n) && n.variableDeclaration && ts.isIdentifier(n.variableDeclaration.name))
      addSym(n.variableDeclaration.name);
    if (isCatchCallback(n))
      for (const p of n.parameters) if (ts.isIdentifier(p.name)) addSym(p.name);
    ts.forEachChild(n, collect);
  })(src);

  // `stored` = the value goes into a variable. A call's result there is followed only through
  // calls that keep the text (String(err), JSON.stringify(x)) and through its receiver
  // (err.message.slice(0, 80)): fetch(url, { body: message }) returns a response, not the text.
  const mentionsRaw = (n: ts.Node, stored = false): boolean => {
    let hit = false;
    const walk = (m: ts.Node): void => {
      if (hit) return;
      if (ts.isCallExpression(m) && ts.isIdentifier(m.expression) && SAFE.has(m.expression.text))
        return;
      if (stored && ts.isCallExpression(m) && !KEEPS_TEXT.has(m.expression.getText(src))) {
        walk(m.expression);
        return;
      }
      // A number, a boolean or a type name, whatever x holds: x.length, x.name (an error's class),
      // !x, typeof x, x instanceof Y, x === y.
      if (ts.isPropertyAccessExpression(m) && (m.name.text === 'length' || m.name.text === 'name'))
        return;
      if (ts.isPrefixUnaryExpression(m) && m.operator === ts.SyntaxKind.ExclamationToken) return;
      if (ts.isTypeOfExpression(m)) return;
      if (ts.isBinaryExpression(m) && TESTS.has(m.operatorToken.kind)) return;
      // A function's value is what it returns: a .catch((err) => { log(...); return null; })
      // yields null. Block bodies count only their own return statements.
      if (
        (ts.isArrowFunction(m) || ts.isFunctionExpression(m) || ts.isFunctionDeclaration(m)) &&
        m.body &&
        ts.isBlock(m.body)
      ) {
        const returns = (s: ts.Node): void => {
          if (hit || ts.isFunctionLike(s)) return;
          if (ts.isReturnStatement(s) && s.expression) walk(s.expression);
          else ts.forEachChild(s, returns);
        };
        returns(m.body);
        return;
      }
      // A name being declared (the err in .catch((err) => ...)) is not a read of the error.
      const p = m.parent;
      const declared =
        (ts.isParameter(p) || ts.isVariableDeclaration(p) || ts.isBindingElement(p)) &&
        p.name === m;
      if (ts.isIdentifier(m) && !declared) {
        const s = symbolOf(m);
        const field =
          (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) &&
          p.expression === m;
        if (s && (errs.has(s) || (holders.has(s) && !field))) hit = true;
      }
      // .message / .stack of anything, and .error of a value, but not a call to a method named error.
      const callee = ts.isCallExpression(p) && p.expression === m;
      if (
        ts.isPropertyAccessExpression(m) &&
        !callee &&
        ['message', 'stack', 'error'].includes(m.name.text)
      )
        hit = true;
      ts.forEachChild(m, walk);
    };
    walk(n);
    return hit;
  };

  for (let grew = true; grew;) {
    grew = false;
    (function derive(n: ts.Node): void {
      let target: ts.Identifier | undefined;
      let value: ts.Expression | undefined;
      let into = errs; // x = ... taints x; x.a = ... makes x a holder
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        target = n.name;
        value = n.initializer;
      } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        target = rootIdent(n.left);
        value = n.right;
        if (!ts.isIdentifier(n.left)) into = holders;
      }
      if (target && value) {
        const v = unwrap(value);
        // A function stored in a variable or property is code, not error text: its body is
        // scanned at its own log calls.
        const s =
          ts.isArrowFunction(v) || ts.isFunctionExpression(v) ? undefined : symbolOf(target);
        if (s && !errs.has(s) && !into.has(s) && mentionsRaw(v, true)) {
          into.add(s);
          grew = true;
        }
      }
      ts.forEachChild(n, derive);
    })(src);
  }

  const scan: LogScan = { calls: 0, raw: [], allowed: [] };
  (function visit(n: ts.Node): void {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      LEVELS.has(n.expression.name.text) &&
      LOGGER.test(n.expression.expression.getText(src))
    ) {
      scan.calls++;
      if (n.arguments.some((a) => mentionsRaw(a))) {
        const strings = n.arguments.filter(ts.isStringLiteralLike);
        const message = strings.length ? strings[strings.length - 1]!.text : '';
        const allow = ALLOW.find((a) => file.endsWith(a.file) && a.message === message);
        const site: LogSite = {
          line: src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1,
          text: n.getText(src).replace(/\s+/g, ' ').slice(0, 140),
        };
        if (allow) scan.allowed.push({ ...site, reason: allow.reason });
        else scan.raw.push(site);
      }
    }
    ts.forEachChild(n, visit);
  })(src);
  return scan;
}

/**
 * Scans files given as path → text. One program holds them all, with no lib and no module
 * resolution: every symbol the check follows is local to its own file.
 */
export function scanSources(sources: Record<string, string>): Record<string, LogScan> {
  const key = (f: string): string => `/${f}`;
  const files = new Map(
    Object.entries(sources).map(([f, text]) => [
      key(f),
      ts.createSourceFile(key(f), text, ts.ScriptTarget.Latest, true),
    ])
  );
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (f) => files.get(f);
  host.fileExists = (f) => files.has(f);
  host.readFile = (f) => files.get(f)?.text;
  const checker = ts.createProgram([...files.keys()], options, host).getTypeChecker();
  const out: Record<string, LogScan> = {};
  for (const f of Object.keys(sources)) out[f] = scanFile(f, files.get(key(f))!, checker);
  return out;
}
