/**
 * CALLER_SELF_REPAIR=on: the caller corrects themselves ("ten, no wait, fifteen minutes"), and
 * Ferni acts on the corrected version.
 *
 * Full-Duplex-Bench v3 (Dec 2026) found the best realtime model still fails over 40% of
 * mid-sentence corrections. On our cascade it happens two ways:
 *
 *   in one turn    "Set a timer for ten, no wait, fifteen minutes." Nothing told the model which
 *                  value counts, so it could set ten.
 *   across turns   "Set a timer for ten minutes." End of turn fires and the tool runs; then
 *                  "No wait, fifteen." arrives as its own turn. Nothing told the model the tool
 *                  it already ran used the old detail.
 *
 * Precision comes first, because "I mean" and "no, no" are everyday words. Only these count, as
 * whole words: "no wait", "wait no", "oh wait", "scratch that", "or rather", "I meant" (not "meant
 * to"), and "I mean" or "make it/that" only right after "no", "sorry", "oops", "actually" or
 * "wait". Inside a turn the marker needs words on both sides, so "No, no, it's fine." is not a
 * repair. Across turns the new turn must open with the marker, right after a turn where a tool ran.
 *
 * This is a note on the turn reminder only (correction-repair.ts carries it, never with crisis
 * guidance); it changes no tool and holds no turn, so it adds no latency.
 *
 * @module agents/personas/caller-self-repair
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { TURN_CONTEXT_HEADER } from '../multi-agent/turn-context-header.js';

const log = createLogger({ module: 'CallerSelfRepair' });

function callerSelfRepairEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return flagOn('CALLER_SELF_REPAIR', env);
}

/**
 * The repair markers. Precision comes first, so each needs a shape that is a correction:
 * - "no wait" / "wait no", unless it is what someone is told ("tell him to wait, no rush",
 *   "going to say no, wait for me") or a phrase that goes on ("wait for", "no rush").
 * - "I mean" / "I meant" and "make it/that" only after no, sorry, oops, actually or wait
 *   ("I meant every word" is not a repair); "I meant to" never (intent).
 */
const LEADER = String.raw`(?:no|sorry|oops|actually|wait),?\s+`;
const TOLD = String.raw`(?<!\b(?:to|say|said|says|tell|told)\s)`;
const GOES_ON = String.raw`(?!,?\s+(?:for|rush|hurry|problem|worries|up)\b)`;
const MARKER = new RegExp(
  String.raw`\b(?:${TOLD}(?:no,?\s+wait|wait,?\s+no)${GOES_ON}|oh,?\s+wait|scratch\s+that|or\s+rather|${LEADER}i\s+mean(?:t(?!\s+to\b))?|${LEADER}make\s+(?:it|that))\b`,
  'i'
);

/** Edges a clause carries that aren't the content: punctuation and fillers. */
const EDGE = /^[\s,.;:!?-]+|[\s,.;:!?-]+$/g;
const FILLER = /^(?:(?:um+|uh+|er+|like|so|oh)\b[\s,]*)+/i;

const wordsIn = (text: string): number => text.match(/[a-z0-9']+/gi)?.length ?? 0;
const tidy = (text: string): string => text.replace(EDGE, '').replace(FILLER, '').trim();

interface SelfRepair {
  /** What they said before the marker (the part they took back). */
  before: string;
  /** What they said after it (the version that counts). */
  after: string;
  /** The marker itself, as said. */
  marker: string;
}

/**
 * The last self-repair inside one turn's words, or null. Both sides need words, so a marker that
 * opens or ends the turn is not one (see opensWithRepair for a turn that opens with it).
 */
function selfRepairIn(said: string): SelfRepair | null {
  let found: SelfRepair | null = null;
  let rest = said;
  let offset = 0;
  for (;;) {
    const m = MARKER.exec(rest);
    if (!m) break;
    const at = offset + m.index;
    const before = tidy(said.slice(0, at));
    const after = tidy(said.slice(at + m[0].length));
    if (wordsIn(before) >= 2 && wordsIn(after) >= 1) found = { before, after, marker: m[0] };
    offset = at + m[0].length;
    rest = said.slice(offset);
  }
  return found;
}

/** True when the turn opens with a marker and has words after it ("No wait, fifteen."). */
function opensWithRepair(said: string): boolean {
  const m = MARKER.exec(tidy(said));
  if (!m || m.index !== 0) return false;
  return wordsIn(tidy(said).slice(m[0].length)) >= 1;
}

const MAX_CHARS = 120;
const clip = (text: string): string =>
  text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS - 3)}...` : text;

function inTurnNote(repair: SelfRepair): string {
  return `They changed what they said partway through ("${clip(repair.before)}", then "${clip(repair.after)}"). Go by the second version for anything you do or say, and use its details exactly. No need to point out the change.`;
}

function afterToolNote(said: string, tools: string[]): string {
  const ran = tools.length ? ` (${tools.slice(0, 3).join(', ')})` : '';
  return `They just corrected what they asked for a moment ago ("${clip(said)}"). If what you already did${ran} used the old detail, do it again now with the corrected one, or undo it if they no longer want it, then say it's fixed in one short line. Never say it's done unless the tool ran again.`;
}

interface ItemView {
  type?: string;
  role?: string;
  name?: string;
  textContent?: string;
}

/**
 * This turn's caller words, the tools that ran after the caller's turn before it (the turn this
 * one may correct), and the tools already run on this turn. Turn notes aside.
 */
function turnView(items: readonly ItemView[]): {
  said: string;
  toolsSince: string[];
  toolsNow: string[];
} {
  let said: string[] = [];
  let tools: string[] = [];
  let toolsBefore: string[] = [];
  let sawReply = false;
  for (const item of items) {
    if (item.type === 'function_call') {
      tools.push(item.name ?? 'a tool');
      continue;
    }
    const text = item.type === 'message' ? (item.textContent?.trim() ?? '') : '';
    if (!text || text.startsWith(TURN_CONTEXT_HEADER)) continue;
    if (item.role === 'user') {
      if (sawReply || tools.length) {
        // A new caller turn: what ran after the last one is what this one may correct.
        toolsBefore = tools;
        tools = [];
        said = [];
        sawReply = false;
      }
      said.push(text);
    } else if (item.role === 'assistant') sawReply = true;
  }
  return { said: said.join(' '), toolsSince: toolsBefore, toolsNow: tools };
}

/** The self-repair note for this request, or '' (flag off, or no repair). */
export function selfRepairNoteFor(
  items: readonly ItemView[],
  env: Record<string, string | undefined> = process.env
): string {
  if (!callerSelfRepairEnabled(env)) return '';
  const { said, toolsSince, toolsNow } = turnView(items);
  if (!said) return '';
  // Once a tool has run on this turn, the redo has happened: no second "do it again".
  if (toolsSince.length && !toolsNow.length && opensWithRepair(said)) {
    log.info({ kind: 'after-tool', tools: toolsSince.length }, 'CALLER_SELF_REPAIR');
    return afterToolNote(said, toolsSince);
  }
  const repair = selfRepairIn(said);
  if (!repair) return '';
  log.info({ kind: 'in-turn' }, 'CALLER_SELF_REPAIR');
  return inTurnNote(repair);
}
