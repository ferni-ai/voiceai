/**
 * The people a caller's memory ties to a loss or hardship, per call, so the
 * connection nudge (connection-nudge.ts, CONNECTION_NUDGE) never suggests
 * reaching someone who died or who the caller is grieving: "Dad passed away"
 * saved on an earlier call, then "had coffee with my dad today" on this one
 * (a visit to his grave, a memory) must not end with "reach your dad soon".
 *
 * The recall hook (multi-agent/memory-recall-hook.ts) notes them once the
 * call's recall snapshot loads, from person-valence.ts rememberedPeople: every
 * person whose remembered facts read `comfort`, under their name and under the role a
 * relationship fact gives them ("Linda", relationship mother: "linda", "mom", "mother"). The nudge reads them by call id
 * and fails closed: a call with no loaded snapshot never nudges.
 *
 * @module agents/personas/remembered-losses
 */
import { rememberedPeople, type RecallSnapshot } from '../../memory/index.js';

/** Calls kept: one entry per live call, oldest dropped first. */
const KEPT = 500;
const losses = new Map<string, ReadonlySet<string>>();

/** Role words that name the same person ("Mom" saved, "my mother" said). */
const SAME = [
  ['mom', 'mum', 'mother', 'mama', 'mommy'],
  ['dad', 'father', 'papa', 'daddy'],
  ['grandma', 'grandmother', 'granny', 'nana'],
  ['grandpa', 'grandfather', 'granddad', 'grandad'],
  ['stepmother', 'stepmom'],
  ['stepfather', 'stepdad'],
  ['wife', 'spouse'],
  ['husband', 'spouse'],
];

function withSame(name: string): string[] {
  const n = name.toLowerCase();
  return [n, ...SAME.filter((group) => group.includes(n)).flat()];
}

/** Role words a relationship fact may give a named person ("Linda | relationship = mother"). */
const ROLES = new Set([
  ...SAME.flat(),
  ...['sister', 'brother', 'son', 'daughter', 'aunt', 'uncle', 'cousin', 'partner'],
]);
const ROLE_KEY = /relation|role/i;

/**
 * The role words a relationship fact gives this person, found anywhere in its value:
 * "late mother", "mother (deceased)" and "mother-in-law" all give "mother". A step role
 * gives its base role too ("stepmother": "stepmother" and "mother"), since the nudge reads
 * "my step mom" as "mom". Over-blocking a living relative only costs one nudge.
 */
function rolesOf(snapshot: RecallSnapshot, names: readonly string[]): string[] {
  const own = new Set(names.map((n) => n.toLowerCase()));
  return snapshot.facts
    .filter((f) => own.has(f.entity.trim().toLowerCase()) && ROLE_KEY.test(f.key))
    .flatMap((f) => f.value.toLowerCase().split(/[^a-z]+/))
    .flatMap((word) => {
      const base = word.startsWith('step') ? word.slice(4) : '';
      return [word, base].filter((w) => ROLES.has(w));
    });
}

/** Note the call's remembered losses, lower-case, with each role's other words. */
export function noteRememberedLosses(
  sessionId: string | undefined,
  snapshot: RecallSnapshot
): void {
  if (!sessionId) return;
  const names = rememberedPeople(snapshot)
    .filter((p) => p.effect === 'comfort')
    .flatMap((p) => [...p.names, ...rolesOf(snapshot, p.names)].flatMap(withSame));
  losses.delete(sessionId);
  losses.set(sessionId, new Set(names));
  if (losses.size > KEPT) {
    const oldest = losses.keys().next().value;
    if (oldest !== undefined) losses.delete(oldest);
  }
}

/** The call's remembered losses, or undefined before its snapshot loaded (never nudge then). */
export function rememberedLossesOf(sessionId: string | undefined): ReadonlySet<string> | undefined {
  return sessionId ? losses.get(sessionId) : undefined;
}
