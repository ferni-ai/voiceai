/**
 * One current recall note instead of one per recall (RECALL_NOTE_REPLACE, #6349).
 *
 * Off (today): every memory recall adds its general note to the chat context
 * (recall-note.ts addRecallNotes) and none is ever taken out, so the prompt grows
 * with each recall for the rest of the call.
 *
 * On: the general note goes in under GENERAL_NOTE_ID_PREFIX, and a new one takes
 * the earlier ones out. Recall never picks a fact twice in a call, so what the
 * earlier notes said would be gone; the new note carries their recalled lines
 * forward instead, deduped against it: the lines recent turns touched first, then
 * the newest, up to MAX_CARRIED_CHARS. The note goes in last, so everything
 * before the old note's place in the context stays the same cached prefix.
 *
 * @module agents/multi-agent/recall-note-replace
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { RECALL_RULE } from '../../memory/recall/session-recall.js';
import {
  memoryFreeText,
  WITHOUT_RECALLED_MEMORY,
} from '../processors/turn-processor/crisis-memory-recall.js';
import { RECALL_NOTE_ID_PREFIX } from './turn-context-header.js';

export const recallNoteReplaceOn = (env: Env = process.env): boolean =>
  flagOn('RECALL_NOTE_REPLACE', env);

/** The id prefix of recall's general note when it replaces the one before it. */
export const GENERAL_NOTE_ID_PREFIX = `${RECALL_NOTE_ID_PREFIX}general_`;

/** At most this much of the earlier notes rides along (about 300 tokens). */
export const MAX_CARRIED_CHARS = 1200;
/** The caller and Ferni turns read for "still being talked about". */
const RECENT_TURNS = 6;

export const CARRIED_HEADER = 'Still on the table from earlier in this call:';

/** A chat item as far as this module reads it. */
export interface ReplaceItem {
  id?: string;
  type?: string;
  role?: string;
  textContent?: string;
  extra?: Record<string, unknown>;
}

/** A recall note as recall-note.ts adds it. */
export interface GeneralNote {
  note: string;
  id: string;
  extra?: Record<string, unknown>;
}

const isGeneral = (item: ReplaceItem): boolean => !!item.id?.startsWith(GENERAL_NOTE_ID_PREFIX);
const isTurn = (item: ReplaceItem): boolean => item.role === 'user' || item.role === 'assistant';

const norm = (line: string): string => line.trim().replace(/\s+/g, ' ').toLowerCase();
const words = (text: string): Set<string> => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? []);

interface Carried {
  line: string;
  marked: boolean;
}

/** The earlier notes' recalled lines ("- ..."), newest first, without what `fresh` already says. */
function candidates(old: readonly ReplaceItem[], fresh: string): Carried[] {
  const seen = new Set(fresh.split('\n').map(norm));
  const out: Carried[] = [];
  for (const item of [...old].reverse()) {
    const marked = memoryFreeText(item) !== undefined;
    for (const line of (item.textContent ?? '').split('\n')) {
      const key = norm(line);
      if (!key.startsWith('- ') || seen.has(key)) continue;
      seen.add(key);
      out.push({ line: line.trim(), marked });
    }
  }
  return out;
}

/** Lines recent turns touched first, then the newest, within `budget` characters. */
function pick(lines: Carried[], recent: Set<string>, budget: number): Carried[] {
  const touched = (c: Carried): boolean => [...words(c.line)].some((w) => recent.has(w));
  const ordered = [...lines.filter(touched), ...lines.filter((c) => !touched(c))];
  const kept: Carried[] = [];
  let used = 0;
  for (const c of ordered) {
    if (used + c.line.length + 1 > budget) continue;
    kept.push(c);
    used += c.line.length + 1;
  }
  return lines.filter((c) => kept.includes(c)); // newest first, as recall wrote them
}

/** The fresh note with the carried lines in, ahead of the closing rule so it covers them. */
function withCarried(note: string, lines: readonly string[]): string {
  if (lines.length === 0) return note;
  const block = [CARRIED_HEADER, ...lines].join('\n');
  const rule = `\n${RECALL_RULE}`;
  return note.endsWith(rule)
    ? `${note.slice(0, -rule.length)}\n${block}${rule}`
    : `${note}\n${block}`;
}

/**
 * The crisis marker (CRISIS_NO_MEMORY_RECALL) of the merged note. Lines carried
 * from a note marked as recalled memory never reach a crisis-guided reply: the
 * merged note's memory-free text is the fresh note's own (or none at all).
 */
function mergedExtra(
  fresh: GeneralNote,
  carried: readonly Carried[]
): Record<string, unknown> | undefined {
  const free = memoryFreeText(fresh);
  if (free === undefined && !carried.some((c) => c.marked)) return fresh.extra;
  return { ...fresh.extra, [WITHOUT_RECALLED_MEMORY]: free ?? fresh.note };
}

export interface Replaced<I> {
  /** The context without the earlier general notes. */
  items: I[];
  /** The note to add last. */
  note: GeneralNote;
  /** How many earlier general notes it replaced. */
  replaced: number;
}

/** Replace the earlier general notes in `items` with `fresh`, carrying forward what they still hold. */
export function replaceGeneralNote<I extends ReplaceItem>(
  items: readonly I[],
  fresh: GeneralNote,
  budget = MAX_CARRIED_CHARS
): Replaced<I> {
  const old = items.filter(isGeneral);
  const kept = items.filter((i) => !isGeneral(i));
  if (old.length === 0) return { items: kept, note: fresh, replaced: 0 };
  const recent = words(
    kept
      .filter(isTurn)
      .slice(-RECENT_TURNS)
      .map((i) => i.textContent ?? '')
      .join(' ')
  );
  const carried = pick(candidates(old, fresh.note), recent, budget);
  const extra = mergedExtra(fresh, carried);
  const note = withCarried(
    fresh.note,
    carried.map((c) => c.line)
  );
  return { items: kept, note: { ...fresh, note, ...(extra && { extra }) }, replaced: old.length };
}
