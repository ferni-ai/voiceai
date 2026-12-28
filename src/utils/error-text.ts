/**
 * An error as a log may carry it without the input it choked on. A JSON parse
 * error quotes its input; code that throws on caller text often quotes it too.
 * No quote pairing (unbalanced, mixed or multi-line quotes defeat it): a
 * message is cut at its FIRST quote character of any kind, and a stack keeps
 * only that cut message and its frames.
 *
 * - errorText: for raw stderr writes and message strings.
 * - redactErrorValue: what the safe logger writes for every err/error field
 *   (safe-logger.ts processBindings and its pino serializers): only name,
 *   message, code, stack and cause, each cut and capped; nothing else an
 *   error object carries.
 * - With LOG_ERROR_CLASS_ONLY=true it writes redactErrorField instead: no text
 *   from the error at all, since a message with no quote in it still passes the
 *   cut whole ("no contact named <a person>"). Text comes back only on a local
 *   run that opts in (errorTextAllowed).
 * - Either way, a thrown value that is neither an object nor a string logs as
 *   its type only: a thrown number can be a phone number.
 *
 * @module utils/error-text
 */
import {
  STACK_MAX,
  cutAtQuote,
  errorClass,
  errorStatus,
  isCodeShaped,
  stackFrames,
} from './error-class.js';
// The two flags are read through the import-free env-flag-value.ts with each flag file's own
// default, not through flagOn: flagOn loads the flag manifest and with it every flag file, and
// the safe logger is imported by modules whose import graph is checked (follow-through plan.test).
import { type Env, flagValueOn } from '../config/env-flag-value.js';

// Each flag file's default, written in (utils may not import a flag file); a test pins them.
const FLAG_DEFAULT = { LOG_ERROR_CLASS_ONLY: 'off', LOG_ERROR_TEXT_LOCAL: 'off' } as const;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Whether a log may keep an error's cut message. Yes while LOG_ERROR_CLASS_ONLY is off
 * (today's logs). Once it is on, only on a local run that asks: LOG_ERROR_TEXT_LOCAL on and
 * LIVEKIT_URL naming a local host. Fails closed: an unset, empty or unreadable URL counts as a
 * deployed agent, and so does an env that throws when read.
 */
function errorTextAllowed(env: Env = process.env): boolean {
  try {
    if (!flagValueOn(env.LOG_ERROR_CLASS_ONLY, FLAG_DEFAULT.LOG_ERROR_CLASS_ONLY)) return true;
    if (!flagValueOn(env.LOG_ERROR_TEXT_LOCAL, FLAG_DEFAULT.LOG_ERROR_TEXT_LOCAL)) return false;
    const url = env.LIVEKIT_URL;
    return typeof url === 'string' && url !== '' && LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * What a log call's first argument binds. log.error(err, 'msg') hands the safe logger an Error as
 * its bindings, which processBindings spreads, own fields and all, past the err/error redaction.
 * While errors are class only it binds { err } instead, and an array binds its indexed fields,
 * so each element reaches processBindings too; otherwise it is unchanged.
 */
export function asLogBindings(first: unknown): unknown {
  if (errorTextAllowed()) return first;
  if (first instanceof Error) return { err: first };
  return Array.isArray(first) ? { ...first } : first;
}

/** An error's class and cut message: never the input it choked on. */
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${errorClass(error)}: ${cutAtQuote(message)}`;
}

/** A stack as its cut first line and its frames, each frame cut too. */
function cutStack(stack: string, name: string, message: string): string {
  return [`${name}: ${message}`, ...stackFrames(stack)].join('\n').slice(0, STACK_MAX);
}

/** A thrown value that is neither an object nor a string: its type, never the value. */
function thrownType(value: unknown): unknown {
  return value === null || value === undefined ? value : typeof value;
}

/** An err/error log field: its name, cut message, code, frames and cause; nothing else. */
export function redactErrorValue(value: unknown, depth = 0): unknown {
  if (!errorTextAllowed()) return redactErrorField(value, depth);
  if (typeof value === 'string') return cutAtQuote(value);
  if (value === null || typeof value !== 'object') return thrownType(value);
  const source = value as Record<string, unknown>;
  const name = typeof source.name === 'string' ? source.name : errorClass(value);
  const message = cutAtQuote(typeof source.message === 'string' ? source.message : '');
  const out: Record<string, unknown> = { name, message };
  if (typeof source.code === 'string' || typeof source.code === 'number') {
    out.code = typeof source.code === 'string' ? cutAtQuote(source.code, 60) : source.code;
  }
  if (typeof source.stack === 'string') out.stack = cutStack(source.stack, name, message);
  if (source.cause !== undefined && depth < 3)
    out.cause = redactErrorValue(source.cause, depth + 1);
  return out;
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$.]{0,59}$/;
const TYPEOF_NAMES = new Set([
  'undefined',
  'object',
  'boolean',
  'number',
  'bigint',
  'string',
  'symbol',
  'function',
]);
const CUT = /^\[\d+ chars\]$/; // what classOnlyString leaves: kept as is on a second pass

/** A string under an error key: a class name (errorFields) or a code as is, else its length. */
function classOnlyString(text: string): string {
  if (CUT.test(text)) return text;
  const isClass =
    IDENTIFIER.test(text) && (/(Error|Exception)$/.test(text) || TYPEOF_NAMES.has(text));
  return isClass || isCodeShaped(text) ? text : `[${text.length} chars]`;
}

/** An error's name when it is identifier-shaped, else 'Error'. */
function safeName(value: unknown, source: Record<string, unknown>): string {
  const rawName = typeof source.name === 'string' ? source.name : errorClass(value);
  return IDENTIFIER.test(rawName) ? rawName : 'Error';
}

/**
 * A stack's frames only. The header is skipped with every line of the message, since one
 * can look like a frame.
 */
function framesOnly(stack: string, message: string | undefined): string {
  const body = stack.split('\n').slice(message === undefined ? 0 : message.split('\n').length);
  return stackFrames(body.join('\n')).join('\n').slice(0, STACK_MAX);
}

/** An error's own fields with no text from it: name, message length, code, status, frames. */
function errorShape(value: unknown, source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { name: safeName(value, source) };
  const message = typeof source.message === 'string' ? source.message : undefined;
  const msgLen = message?.length ?? source.msgLen;
  if (typeof msgLen === 'number') out.msgLen = msgLen;
  if (isCodeShaped(source.code)) out.code = source.code;
  const status = errorStatus(value);
  if (status !== undefined) out.status = status;
  if (typeof source.stack === 'string') out.stack = framesOnly(source.stack, message);
  return out;
}

/** Its cause and first 5 AggregateError errors, each redacted the same way, 3 levels deep. */
function nestedErrors(source: Record<string, unknown>, depth: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (depth >= 3) return out;
  if (source.cause !== undefined) out.cause = redactErrorField(source.cause, depth + 1);
  if (Array.isArray(source.errors))
    out.errors = source.errors.slice(0, 5).map((e: unknown) => redactErrorField(e, depth + 1));
  return out;
}

/**
 * An err/error log field with no text from the error: an identifier-shaped name (else
 * 'Error'), a code-shaped code, a numeric status, stack frames, the message's length, and
 * its cause and AggregateError errors the same way. Safe to apply twice.
 */
function redactErrorField(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return classOnlyString(value);
  if (value === null || typeof value !== 'object') return thrownType(value);
  const source = value as Record<string, unknown>;
  return { ...errorShape(value, source), ...nestedErrors(source, depth) };
}
