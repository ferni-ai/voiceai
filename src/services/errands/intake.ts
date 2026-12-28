/**
 * The one way into an errand from outside its rules: start one from what a
 * search found, answer its open question, and say that question in words Ferni
 * can say. Each puts one signal in (read, step, save, one retry when another
 * writer saved first). Voice tools, the worker's line lookups, and next call
 * results, come through here
 * (docs/plans/2026-12-28-errands-end-to-end.md). Storage comes in as a port.
 *
 * @module services/errands/intake
 */

import {
  isClosed,
  type Effect,
  type Errand,
  type ErrandEvent,
  type NewCandidate,
  type Question,
  type Signal,
} from './errand.js';
import { DEFAULT_POLICY, type ErrandPolicy, type ErrandPrefs } from './policy.js';
import type { ErrandStore, NewErrand } from './ports.js';
import { CURRENT_STEP_VERSION, step } from './step.js';

export interface IntakeDeps {
  readonly store: ErrandStore;
  readonly now?: () => Date;
  readonly policy?: ErrandPolicy;
  readonly prefs?: ErrandPrefs;
}

export type SignalOutcome =
  /** The step changed the errand and the change is saved, with its effects queued. */
  | { readonly type: 'saved'; readonly errand: Errand; readonly effects: readonly Effect[] }
  /** The rules heard it and changed nothing; `why` says why. Nothing was written. */
  | { readonly type: 'ignored'; readonly errand: Errand; readonly why: string }
  | { readonly type: 'missing' }
  /** Another writer won both tries. Nothing was written. */
  | { readonly type: 'conflict' };

const TRIES = 2;

/** Why the rules ignored a signal, from the decision they logged. */
function ignoredWhy(events: readonly ErrandEvent[]): string {
  const decision = events.find((e) => e.type === 'decision');
  const note = decision?.type === 'decision' ? decision.note : 'ignored';
  return note.replace(/^ignored: /, '');
}

async function attempt(
  deps: IntakeDeps,
  userId: string,
  errandId: string,
  signal: Signal,
  triesLeft: number
): Promise<SignalOutcome> {
  const errand = await deps.store.get(userId, errandId);
  if (!errand) return { type: 'missing' };
  const now = (deps.now ?? (() => new Date()))();
  const ctx = { now, policy: deps.policy ?? DEFAULT_POLICY, prefs: deps.prefs ?? {} };
  const planned = step(errand, signal, ctx);
  if (planned.next === errand) return { type: 'ignored', errand, why: ignoredWhy(planned.events) };
  const saved = await deps.store.save(
    planned.next,
    errand.revision,
    planned.events,
    planned.effects
  );
  if (saved) return { type: 'saved', errand: planned.next, effects: planned.effects };
  // Another writer saved first: read again and decide on what it saved.
  return triesLeft > 1
    ? attempt(deps, userId, errandId, signal, triesLeft - 1)
    : { type: 'conflict' };
}

/** Puts `signal` into errand `errandId` and saves what the rules decide. */
export async function signalErrand(
  deps: IntakeDeps,
  userId: string,
  errandId: string,
  signal: Signal
): Promise<SignalOutcome> {
  return attempt(deps, userId, errandId, signal, TRIES);
}

/**
 * Creates the errand and gives it the places a search found. The errand is
 * kept even when the search found nothing: the rules then close it as failed
 * and tell the owner, so it never sits open with nothing to do.
 */
export async function startErrand(
  deps: IntakeDeps,
  input: NewErrand,
  found: readonly NewCandidate[]
): Promise<SignalOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const created = await deps.store.create(input, now, CURRENT_STEP_VERSION);
  return signalErrand(deps, input.userId, created.id, {
    type: 'candidates_found',
    candidates: found,
  });
}

export interface OpenQuestion {
  readonly errand: Errand;
  readonly question: Question;
  /** The question as Ferni says it: "call Bright Smiles and Main Street Dental". */
  readonly words: string;
}

const VERB_WORDS: Readonly<Record<Question['action']['verb'], string>> = {
  call: 'call',
  book: 'book it with',
  text: 'text',
  schedule: 'add the booking to your calendar for',
  next: 'move on from',
  release: 'ask to release the booking at',
};

/** "A", "A and B", "A, B and C". */
function listed(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? 'that place';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What `q` asks, in words, with each place by its name. */
export function questionWords(e: Errand, q: Question): string {
  const names = q.action.placeIds.map(
    (id) => e.candidates.find((c) => c.placeId === id)?.name ?? 'that place'
  );
  const said = `${VERB_WORDS[q.action.verb]} ${listed(names)}`;
  return q.reason ? `${said}, because ${q.reason}` : said;
}

/**
 * The owner's open question: on `errandId` when given, else on their most
 * recently updated open errand that has one. Null when nothing is waiting on them.
 */
export async function openQuestion(
  store: ErrandStore,
  userId: string,
  errandId?: string
): Promise<OpenQuestion | null> {
  const open = (await store.open(userId)).filter((e) => e.pending && !isClosed(e));
  const pick = errandId
    ? open.find((e) => e.id === errandId)
    : [...open].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!pick?.pending) return null;
  return { errand: pick, question: pick.pending, words: questionWords(pick, pick.pending) };
}

export type OwnerAnswer = 'yes' | 'no';

/**
 * The owner's answer to the open question. A yes counts as their spoken yes
 * only when `speakerVerified`: otherwise it is recorded without one, and the
 * worker refuses every outward effect it would allow.
 */
export async function answerErrand(
  deps: IntakeDeps,
  open: OpenQuestion,
  answer: OwnerAnswer,
  speakerVerified: boolean
): Promise<SignalOutcome> {
  const { errand, question } = open;
  const signal: Signal =
    answer === 'no'
      ? { type: 'owner_declined', questionId: question.id }
      : { type: 'owner_confirmed', questionId: question.id, method: 'spoken_yes', speakerVerified };
  return signalErrand(deps, errand.userId, errand.id, signal);
}

/**
 * Stops errand `errandId`, or the owner's most recently updated open errand,
 * whether or not it is waiting on them. Null when they have none open.
 */
export async function cancelErrand(
  deps: IntakeDeps,
  userId: string,
  errandId?: string
): Promise<SignalOutcome | null> {
  const open = (await deps.store.open(userId)).filter((e) => !isClosed(e));
  const pick = errandId
    ? open.find((e) => e.id === errandId)
    : [...open].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!pick) return null;
  return signalErrand(deps, userId, pick.id, { type: 'owner_cancelled' });
}
