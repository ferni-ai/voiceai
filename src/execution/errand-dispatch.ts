/**
 * What the errand worker does with each effect it drains (`ERRANDS`,
 * docs/plans/2026-12-28-errands-end-to-end.md). A line lookup asks the lookup
 * port and puts the answer back into the errand. A question or a notice for
 * the owner goes out once as an owner report (services/owner-reports). A
 * question the owner already answered on a call is not sent. A call goes out
 * through the concierge call path (errand-calls.ts) when the job gives a
 * `placeCall`, and the booking goes on the owner's calendar
 * (errand-calendar.ts) with `addEvent`, each only once errand-effects.ts's
 * gates passed. Texts and reminders are still refused as never sent (the
 * calendar event carries the reminders).
 *
 * @module execution/errand-dispatch
 */

import {
  isClosed,
  questionWords,
  signalErrand,
  type Effect,
  type Errand,
  type ErrandStore,
  type LineType,
} from '../services/errands/index.js';
import type { OwnerReport } from '../services/owner-reports/index.js';
import { createLogger } from '../utils/safe-logger.js';
import { putBookingOnCalendar, type BookingEvent } from './errand-calendar.js';
import { placeErrandCall, type ErrandCallRequest, type PlacedCall } from './errand-calls.js';

const log = createLogger({ module: 'errand-dispatch' });

export interface ErrandDispatchDeps {
  readonly store: ErrandStore;
  readonly lookupLine: (phone: string) => Promise<LineType>;
  /** Tells the owner once per effect; false when no channel took it. */
  readonly report: (report: OwnerReport) => Promise<boolean>;
  /** The business call path; without it a call is refused as never sent. */
  readonly placeCall?: (req: ErrandCallRequest) => Promise<PlacedCall>;
  /** Adds an event to the owner's calendar; without it a calendar effect is refused. */
  readonly addEvent?: (
    userId: string,
    event: BookingEvent
  ) => Promise<{ readonly id: string } | null>;
  readonly now?: () => Date;
}

type Notice = Extract<Effect, { kind: 'notify_owner' }>;

const placeName = (e: Errand, placeId?: string): string =>
  e.candidates.find((c) => c.placeId === placeId)?.name ?? 'The place';

/** The notice in Ferni's words: the goal and the place's name; a number only to cancel. */
function noticeLine(
  e: Errand,
  f: Notice
): { readonly headline: string; readonly needsYou: boolean } {
  const goal = `"${e.goal}"`;
  const place = placeName(e, f.placeId);
  const why = f.reason ? `: ${f.reason}` : '';
  switch (f.about) {
    case 'failed':
      return { headline: `I couldn't get ${goal} done${why}.`, needsYou: true };
    case 'needs_owner':
      return { headline: `${place} needs you to finish ${goal}${why}.`, needsYou: true };
    case 'booking_stands': {
      const code = f.confirmation ? `, confirmation ${f.confirmation}` : '';
      const call = f.phone ? ` Call them at ${f.phone}${code} to cancel it.` : '';
      return {
        headline: `${place} still has ${goal} booked; I can't cancel it for you yet.${call}`,
        needsYou: true,
      };
    }
    case 'late_booking':
      return { headline: `${place} booked ${goal} after all. Want to keep it?`, needsYou: true };
    case 'text_reply':
      return { headline: `${place} replied about ${goal}. It's in the app.`, needsYou: true };
    case 'no_outcome':
      return {
        headline: `I didn't hear how the call to ${place} went for ${goal}.`,
        needsYou: true,
      };
    case 'cancelled':
      return { headline: `I stopped ${goal}. I won't call anyone about it.`, needsYou: false };
    case 'follow_up':
      return { headline: `How did ${goal} go?`, needsYou: false };
  }
}

/** Refused as never sent: errand-effects.ts fails it without a retry that could reach anyone. */
function notYet(kind: string): never {
  throw Object.assign(new Error(`errand_${kind}_not_wired`), { neverSent: true });
}

async function tell(
  deps: ErrandDispatchDeps,
  e: Errand,
  f: Effect,
  line: OwnerReport['headline'],
  needsYou: boolean
): Promise<void> {
  const told = await deps.report({
    userId: e.userId,
    source: 'errand',
    sourceId: f.idemKey,
    headline: line,
    needsYou,
  });
  log.info({ errandId: e.id, kind: f.kind, told }, 'ERRAND_OWNER_TOLD');
}

/** The worker's dispatch for runDurableErrandTick (errand-effects.ts). */
export function errandDispatcher(
  deps: ErrandDispatchDeps
): (errand: Errand, effect: Effect) => Promise<{ readonly providerRef: string } | void> {
  return async (e, f) => {
    switch (f.kind) {
      case 'lookup_line_type': {
        const c = e.candidates.find((x) => x.placeId === f.placeId);
        // Looked up already (on the call that started it) or no longer wanted.
        if (!c || c.status !== 'lookup' || isClosed(e)) return;
        const lineType = await deps.lookupLine(c.phone);
        const out = await signalErrand(deps, e.userId, e.id, {
          type: 'line_type_found',
          placeId: f.placeId,
          lineType,
        });
        log.info({ errandId: e.id, lineType, outcome: out.type }, 'ERRAND_LINE_LOOKED_UP');
        return;
      }
      case 'ask_owner':
      case 'offer_text_instead': {
        const q = e.pending;
        // Answered on the call that asked it, or replaced: nothing to send.
        if (!q || q.id !== f.idemKey) return;
        const ask = `For "${e.goal}": want me to ${questionWords(e, q)}? Tell me next time we talk.`;
        return tell(deps, e, f, ask, true);
      }
      case 'notify_owner': {
        const { headline, needsYou } = noticeLine(e, f);
        return tell(deps, e, f, headline, needsYou);
      }
      case 'call':
        return deps.placeCall ? placeErrandCall(deps.placeCall, e, f) : notYet(f.kind);
      case 'calendar':
        return deps.addEvent ? putBookingOnCalendar(deps.addEvent, e, f) : notYet(f.kind);
      default:
        return notYet(f.kind);
    }
  };
}
