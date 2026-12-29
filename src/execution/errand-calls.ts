/**
 * Errand calls (`ERRANDS`, docs/plans/2026-12-28-errands-end-to-end.md, PR 4).
 * A `call` effect becomes one business call through the concierge call path
 * (placeConciergeBusinessCall: its flag, holds, number and consent checks),
 * and the call id is kept on the effect as its provider ref. Each tick then
 * reads the stored result of every call in flight and gives the errand its
 * `call_outcome`. A call that never reports is left to the errand's own call
 * deadline (step-v1 onWake: a no_outcome notice, never a second dial).
 *
 * Nothing here keeps what anyone on the call said: only the status and the
 * booking fields the call process saved.
 *
 * @module execution/errand-calls
 */

import {
  signalErrand,
  type CallsInFlight,
  type Effect,
  type Errand,
  type ErrandKind,
  type ErrandStore,
  type Signal,
} from '../services/errands/index.js';
import { createLogger } from '../utils/safe-logger.js';

const log = createLogger({ module: 'errand-calls' });

type CallEffect = Extract<Effect, { kind: 'call' }>;
type CallOutcomeSignal = Extract<Signal, { type: 'call_outcome' }>;

/** The business call the errand asks for, in the concierge call path's shape. */
export interface ErrandCallRequest {
  readonly userId: string;
  readonly userTimezone: string;
  readonly businessName: string;
  readonly phoneNumber: string;
  readonly domain: 'restaurant' | 'healthcare' | 'local_service';
  readonly purpose: string;
  readonly details?: string;
}

/** What placing it said: the concierge path's outcome. */
export interface PlacedCall {
  readonly ok: boolean;
  readonly callId?: string;
  readonly status?: string;
  readonly reason?: string;
}

/** The stored result of a finished call, as much of it as an errand reads. */
interface CallReport {
  readonly status: string;
  readonly objectiveAchieved: boolean;
  readonly notPlaced?: string;
  readonly booking?: {
    readonly when?: string;
    readonly confirmation?: string;
    readonly contactName?: string;
    readonly readBack?: boolean;
    readonly requiresPayment?: boolean;
  };
}

const DOMAIN_FOR: Record<ErrandKind, ErrandCallRequest['domain']> = {
  reservation: 'restaurant',
  appointment: 'healthcare',
  inquiry: 'local_service',
  'purchase-research': 'local_service',
  custom: 'local_service',
};

/** "Tue, Oct 20, 7:30 PM" in the owner's zone. */
function wallTime(iso: string, zone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

function windowWords(e: Errand): string {
  const { from, to } = e.constraints.window ?? {};
  if (from && to) return ` between ${wallTime(from, e.zone)} and ${wallTime(to, e.zone)}`;
  if (from) return ` after ${wallTime(from, e.zone)}`;
  if (to) return ` before ${wallTime(to, e.zone)}`;
  return '';
}

/** What the calling agent is asked to do. An ask call books nothing; an accept call books the offer. */
/** Said on every errand call: Ferni shares only what this errand needs. */
const SHARE_ONLY =
  " Share only the owner's name and the details given here. Never give any other " +
  'personal detail, and never a card, bank or payment detail.';

function purposeOf(e: Errand, f: CallEffect): string {
  return askOrBook(e, f) + SHARE_ONLY;
}

function askOrBook(e: Errand, f: CallEffect): string {
  const offer = e.outcome?.placeId === f.placeId ? e.outcome.when : undefined;
  if (f.purpose === 'accept' && offer) {
    return (
      `Book ${wallTime(offer, e.zone)} for: ${e.goal}. Read the booking back to them ` +
      'and ask for a confirmation number. If they want a card or a deposit, say the ' +
      'owner will call back to give it, and book nothing.'
    );
  }
  return (
    `Ask whether they can do this${windowWords(e)}: ${e.goal}. Find out the times they ` +
    "have and book nothing yet: say you'll call back to confirm."
  );
}

function detailsOf(e: Errand): string | undefined {
  const { partySize, insurance, prefs } = e.constraints;
  const parts = [
    partySize !== undefined && partySize > 0 ? `Party of ${partySize}.` : '',
    insurance ? `Insurance: ${insurance}.` : '',
    prefs.length ? `Preferences: ${prefs.join(', ')}.` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : undefined;
}

/** The call request for a `call` effect, or null when the place is gone from the errand. */
function errandCallRequest(e: Errand, f: CallEffect): ErrandCallRequest | null {
  const c = e.candidates.find((x) => x.placeId === f.placeId);
  if (!c) return null;
  const details = detailsOf(e);
  return {
    userId: e.userId,
    userTimezone: e.zone,
    businessName: c.name,
    phoneNumber: c.phone,
    domain: DOMAIN_FOR[e.kind],
    purpose: purposeOf(e, f),
    ...(details ? { details } : {}),
  };
}

/** Never sent: errand-effects.ts fails it with no retry that could reach anyone. */
const neverSent = (why: string): Error =>
  Object.assign(new Error(`errand_call_${why}`), { neverSent: true });

/** Places the call; its id becomes the effect's provider ref. Throws when nothing was dialled. */
export async function placeErrandCall(
  place: (req: ErrandCallRequest) => Promise<PlacedCall>,
  e: Errand,
  f: CallEffect
): Promise<{ readonly providerRef: string }> {
  const req = errandCallRequest(e, f);
  if (!req) throw neverSent('no_candidate');
  const placed = await place(req);
  if (!placed.ok || !placed.callId) throw neverSent(placed.reason ?? 'not_placed');
  log.info(
    { errandId: e.id, placeId: f.placeId, purpose: f.purpose, status: placed.status },
    'ERRAND_CALL_PLACED'
  );
  return { providerRef: placed.callId };
}

/** The errand's reading of a finished call, or null while it can't tell (left to the deadline). */
function callOutcomeSignal(
  placeId: string,
  callId: string,
  r: CallReport
): CallOutcomeSignal | null {
  const base = { type: 'call_outcome', placeId, callId } as const;
  if (r.notPlaced) return { ...base, status: 'no_answer' };
  switch (r.status) {
    case 'voicemail':
      return { ...base, status: 'voicemail' };
    case 'no_answer':
    case 'busy':
    case 'failed':
      return { ...base, status: 'no_answer' };
    case 'completed':
      break;
    default:
      return null;
  }
  if (!r.objectiveAchieved) return { ...base, status: 'declined' };
  const b = r.booking ?? {};
  // step-v1 counts it booked only with a time in the window and a confirmation or a read-back.
  return {
    ...base,
    status: b.when ? 'booked' : 'offered',
    ...(b.when ? { when: b.when } : {}),
    ...(b.confirmation ? { confirmation: b.confirmation } : {}),
    ...(b.contactName ? { contactName: b.contactName } : {}),
    ...(b.readBack !== undefined ? { readBack: b.readBack } : {}),
    ...(b.requiresPayment ? { requiresPayment: true } : {}),
  };
}

export interface CallWatchDeps {
  readonly store: ErrandStore & CallsInFlight;
  /** The stored result of a call (call-result-capture getCallResult), or null until it reports. */
  readonly readResult: (callId: string, userId: string) => Promise<CallReport | null>;
  readonly now?: () => Date;
  readonly limit?: number;
}

const WATCH_LIMIT = 25;

async function watchOne(deps: CallWatchDeps, e: Errand): Promise<number> {
  const calls = e.candidates.filter((c) => c.status === 'calling' && c.callKey !== undefined);
  const reads = await Promise.all(
    calls.map(async (c) => {
      const callId = await deps.store.providerRef(e.userId, e.id, c.callKey ?? '');
      const report = callId ? await deps.readResult(callId, e.userId) : null;
      return callId && report ? callOutcomeSignal(c.placeId, callId, report) : null;
    })
  );
  const signals = reads.filter((s): s is CallOutcomeSignal => s !== null);
  // One at a time: each signal steps the errand the last one saved.
  const results = await signals.reduce<Promise<string[]>>(async (prev, s) => {
    const done = await prev;
    const out = await signalErrand(deps, e.userId, e.id, s);
    log.info({ errandId: e.id, status: s.status, outcome: out.type }, 'ERRAND_CALL_OUTCOME');
    return [...done, out.type];
  }, Promise.resolve([]));
  return results.filter((t) => t === 'saved').length;
}

/** Gives every errand with a call in flight the outcome of the calls that have reported. */
export async function watchErrandCalls(
  deps: CallWatchDeps
): Promise<{ readonly watched: number; readonly settled: number }> {
  const now = (deps.now ?? (() => new Date()))();
  const open = await deps.store.calling(now, deps.limit ?? WATCH_LIMIT);
  const settled = await Promise.all(
    open.map(async (e) =>
      watchOne(deps, e).catch((error: unknown) => {
        log.warn({ errandId: e.id, error: String(error) }, 'ERRAND_CALL_WATCH_FAILED');
        return 0;
      })
    )
  );
  return { watched: open.length, settled: settled.reduce((a, b) => a + b, 0) };
}
