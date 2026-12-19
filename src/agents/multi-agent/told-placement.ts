/**
 * Where recall puts what Ferni told (the ledger note with its since-note, and later told facts).
 *
 * LEDGER_RECALL_BY_PERSONA on: in the self note, not the general one, so it is held exactly where
 * the self note is (recall-note.ts). It is not built on a crisis signal on these words or this
 * call, and every crisis-guided or risk-noted request leaves self notes out
 * (withoutCrisisHeldNotes), whatever CRISIS_NO_MEMORY_RECALL says. The flag changes which of
 * Ferni's facts recall reads, so a crisis turn never carries the ledger note with it on.
 * Off: in the general note, in its place, as on main.
 */
import { flagOn } from '../../config/env-flag.js';
import { formatLedger, type LedgerFact } from '../personas/life-ledger.js';
import { quietLedger } from '../personas/quiet-ledger.js';

type Env = Record<string, string | undefined>;

/** Whether what Ferni told goes in the crisis-held self note (LEDGER_RECALL_BY_PERSONA). */
export function toldApart(env: Env = process.env): boolean {
  return flagOn('LEDGER_RECALL_BY_PERSONA', env);
}

/** One turn's notes about what Ferni told, before they are placed. */
export interface ToldThisTurn {
  /** FERNI_SELF_RECALL's note for this turn, if any. */
  self: string | null;
  /** The ledger note with its since-note, when it comes this turn. */
  told: string | null;
  /** Later told facts this turn brought back. */
  extraTold: readonly LedgerFact[];
  /** The caller's words, for quietLedger. */
  text: string;
  bridge: boolean;
  userName?: string;
}

/** One turn's told notes, placed. */
export interface PlacedTold {
  /** The ledger note for the general note: null when it goes apart or is held. */
  told: string | null;
  /** Later told facts for the general note: null when they go apart or are held. */
  later: string | null;
  /** The self note with what Ferni told added (apart and not held). */
  self: string | null;
  /** Held on a crisis signal: none of it this turn, and the ledger stays unoffered. */
  held: boolean;
}

const joined = (notes: Array<string | null>): string | null =>
  notes.filter(Boolean).join('\n\n') || null;

/**
 * Place this turn's told notes. `apart` is toldApart(), read once a call; `crisis` is the self
 * note slot's hold for this turn (a crisis signal, or a check that failed).
 */
export function placeTold(apart: boolean, crisis: boolean, turn: ToldThisTurn): PlacedTold {
  const { self, told, extraTold, text, bridge, userName } = turn;
  const later =
    extraTold.length > 0
      ? quietLedger(formatLedger([...extraTold], userName, Date.now(), { bridge }), text)
      : null;
  if (!apart) return { told, later, self, held: false };
  if (crisis) return { told: null, later: null, self, held: true };
  return { told: null, later: null, self: joined([self, told, later]), held: false };
}
