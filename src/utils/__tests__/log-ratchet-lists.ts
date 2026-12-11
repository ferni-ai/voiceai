/**
 * The file walk and list check a log ratchet needs, shared so each ratchet keeps only its shapes
 * and its lists. A ratchet reads every production file, finds the calls of its shape, and fails
 * on a call no list covers and on a listed call that is gone, so its lists only shrink.
 *
 * The text, name-key and tool-arg ratchets still carry their own copies; moving them here is
 * #5099.
 */
import { readdirSync } from 'fs';
import { join } from 'path';

const SKIP_DIR = /^(__tests__|__mocks__|node_modules|tests|cli)$/;
const SKIP_FILE = /\.(test|spec)\.ts$|\.d\.ts$/;

/** File -> what each of its listed calls logs, as written (`email: body.email`). */
export type Calls = Record<string, string[]>;

/** A call a ratchet found: its 1-based line and what it logs, as written (a stable key). */
export interface Found {
  line: number;
  what: string;
}

/** Every production `.ts` file under `dir`: no tests, mocks, declarations or CLI code. */
export function productionFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIR.test(entry.name)) productionFiles(join(dir, entry.name), out);
    } else if (entry.name.endsWith('.ts') && !SKIP_FILE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** The lists as one: every call that may still be logged, per file. */
export function listed(lists: Calls[]): Calls {
  const all: Calls = {};
  for (const list of lists) {
    for (const [file, whats] of Object.entries(list)) all[file] = [...(all[file] ?? []), ...whats];
  }
  return all;
}

/**
 * What a ratchet reports for `found` (every call of its shape, per file): a call no list covers,
 * and a listed call that is no longer there.
 */
export function unreviewed(found: Record<string, Found[]>, allowed: Calls): string[] {
  const out: string[] = [];
  for (const [file, calls] of Object.entries(found)) {
    const waiting = [...(allowed[file] ?? [])];
    for (const call of calls) {
      const at = waiting.indexOf(call.what);
      if (at === -1) out.push(`${file}:${call.line} ${call.what}`);
      else waiting.splice(at, 1);
    }
    out.push(...waiting.map((what) => `${file}: '${what}' is gone, remove it from the list`));
  }
  for (const [file, whats] of Object.entries(allowed)) {
    if (!(file in found)) out.push(...whats.map((what) => `${file}: '${what}' is gone, remove it`));
  }
  return out;
}

/** How many calls the lists hold, for a pin that keeps a list from growing. */
export const countOf = (calls: Calls): number =>
  Object.values(calls).reduce((n, whats) => n + whats.length, 0);
