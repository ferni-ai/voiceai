/**
 * Pure opener follow-up selector shared by the voice agent opener (`opener-pick.ts`)
 * and `GET /api/home` (`follow-through/index.ts`) without pulling memory I/O into the barrel.
 *
 * @module services/follow-through/pick-opener
 */
import { byOpenerOrder, isCallersOwn } from './askable.js';
import type { FollowUp } from './follow-up.js';
import { rightMoment } from './right-moment.js';

/** Raised once: at or after its due time (undated: ever) by an opener. */
function raisedByOpener(f: FollowUp): boolean {
  const since = f.dueAt ? Date.parse(f.dueAt) : 0;
  return f.surfaced.some((s) => s.via === 'opener' && Date.parse(s.at) >= since);
}

/** The one follow-up to ask about now: due ones first (latest due first), then undated, newest first. */
export function pickOpenerFollowUp(live: readonly FollowUp[], now: Date): FollowUp | null {
  const askable = live.filter((f) => {
    if (!isCallersOwn(f) || raisedByOpener(f)) return false;
    const moment = rightMoment(f, now);
    return moment === 'next-call' || moment === 'text-now';
  });
  return askable.sort(byOpenerOrder)[0] ?? null;
}
