/**
 * Healthy reliance (RELIANCE_GUARD=on, off by default; award move 14,
 * bigger-lives moves 3 and 64, issue #6476): read from the nightly person
 * model whether a caller leans on Ferni heavily while naming few people in
 * their life, so the call sheet can ask him to turn, gently, toward their world.
 *
 * In a 2026 study of 1,131 companion-app users (Stanford, Nature Human
 * Behaviour), heavy use together with a small offline network went with lower
 * wellbeing. Heavy use alone did not.
 *
 * Both halves come from fresh sections only (types.ts freshness):
 * - heavy: HEAVY_CALLS calls in the last 30 days, or HEAVY_MINUTES of talk
 *   (calls times the median call length);
 * - few people: at most FEW_PEOPLE people named in the last 30 days.
 *
 * Pure: the clock comes in as an argument. It never labels the person, and the
 * line it leads to never tells them to call less.
 *
 * @module intelligence/person-model/reliance
 */
import { freshness, type PersonModel } from './types.js';
import { DAY, ms } from './util.js';

/** Most days of the month. */
const HEAVY_CALLS = 20;
/** About 10 hours a month. */
const HEAVY_MINUTES = 600;
/** Named in the last 30 days: none, or one. */
const FEW_PEOPLE = 1;
const RECENT_DAYS = 30;

/** True when the caller calls a lot and names few people lately. Unknown is false. */
export function leansOnFerni(model: PersonModel, now: Date): boolean {
  const { lastCallAt } = model.rhythms.value;
  const fresh = (p: PersonModel['rhythms']['prov']): boolean =>
    freshness(p, now, lastCallAt) === 'fresh';
  if (!fresh(model.rhythms.prov) || !fresh(model.people.prov)) return false;
  const { callsLast30d, medianMinutes } = model.rhythms.value;
  const minutes = callsLast30d * (medianMinutes ?? 0);
  if (callsLast30d < HEAVY_CALLS && minutes < HEAVY_MINUTES) return false;
  const recent = model.people.value.filter((p) => {
    const t = ms(p.lastMentioned);
    return t !== null && now.getTime() - t <= RECENT_DAYS * DAY;
  });
  return recent.length <= FEW_PEOPLE;
}

/** The call-sheet Tone line: interest in their world, never "call less". */
export const RELIANCE_LINE =
  '- They have talked with you most days this month and named few people in their life lately. ' +
  'Once this call, only when the moment is light, show real interest in the people, places and plans beyond these calls. ' +
  'Never on a hard, heavy or crisis moment: then stay with them. ' +
  'Never suggest they call you less, never say they rely on you or talk to you too much, ' +
  'and never say you are worried about how often they call.';
