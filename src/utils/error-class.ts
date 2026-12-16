/**
 * An error as a log may carry it: its class, never its message. A JSON parse
 * error quotes the input it choked on, which on call start is the caller's
 * dispatch (names, reasons, scripts). Its stack frames are code locations and
 * may go with it (errorFrames); its stack's first line is the message and may not.
 *
 * @module utils/error-class
 */
export function errorClass(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** The numeric HTTP `status` an error carries, if any: safe to log, unlike its message. */
export function errorStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** `errorClass`, plus ` <status>` when the error carries one: for a message that must not quote the error. */
export function errorSummary(error: unknown): string {
  const status = errorStatus(error);
  return status === undefined ? errorClass(error) : `${errorClass(error)} ${status}`;
}

/** What a log line may carry of an error: its class and numeric status, never its message. */
export function errorFields(error: unknown): { error: string; status: number | undefined } {
  return { error: errorClass(error), status: errorStatus(error) };
}

/** A code safe to log: a finite number, or an upper-case identifier of at most 40 characters. */
export function isCodeShaped(code: unknown): boolean {
  if (typeof code === 'number') return Number.isFinite(code);
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,39}$/.test(code);
}

/** Longest message an error keeps in a log. */
export const ERROR_TEXT_MAX = 120;
/** Most stack frames, and characters, an error keeps in a log. */
export const STACK_FRAMES_MAX = 12;
export const STACK_MAX = 2_000;

const QUOTE = /["'`“”‘’«»]/;
export const REDACTED = '…[redacted]';

/** The text up to its first quote character, capped; the rest never logged. */
export function cutAtQuote(text: string, max = ERROR_TEXT_MAX): string {
  const at = text.search(QUOTE);
  const kept = at < 0 ? text : `${text.slice(0, at)}${REDACTED}`;
  return kept.length > max ? `${kept.slice(0, max)}…` : kept;
}

/** A stack's frames (`at ...`), each cut: code locations, never its message line. */
export function stackFrames(stack: string): string[] {
  return stack
    .split('\n')
    .filter((l) => /^\s+at\s/.test(l))
    .slice(0, STACK_FRAMES_MAX)
    .map((l) => cutAtQuote(l, 300));
}

/** An error's stack frames only, for a log line that carries its class (errorFields), not its message. */
export function errorFrames(error: unknown): string | undefined {
  const stack = error instanceof Error ? error.stack : undefined;
  return stack ? stackFrames(stack).join('\n').slice(0, STACK_MAX) : undefined;
}
