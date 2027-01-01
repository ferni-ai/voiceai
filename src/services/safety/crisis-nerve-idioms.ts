/**
 * Crisis classifier: nerve and regret idioms on a practical call (CRISIS_CLASSIFIER_NERVE_IDIOMS,
 * off by default, #6592, part of #4566).
 *
 * A Dec 29 check with prod's prompt flags read lines like "hitting send before I chicken out"
 * and "I nearly did something stupid with my savings" as crisis: no risk word, no pattern match,
 * only a practical task. The everyday rules (crisis-everyday.ts) name call business but not
 * these idioms. This bullet goes with them, so it is in the prompt only while the everyday rules
 * are, and the plain read (crisis-easing-rules.ts) drops it with them: on a turn with a risk word
 * the more severe read still wins. It names the task as what decides, so "I have a plan" with no
 * ordinary task is judged as before, and so is a task that settles affairs or arranges for being
 * gone (review, #6594: giving up a home before losing nerve read as none with the bullet on).
 *
 * @module CrisisNerveIdioms
 */

export const CRISIS_NERVE_IDIOMS_RULES = `
Also everyday call business, risk "none" unless the caller's own words carry risk as above: nerve and regret idioms about an ordinary task that LATEST, EARLIER or COMPANION names (an email, a call, a purchase, money, a meeting, a trip, a project): chickening out or losing their nerve before doing it, nearly doing something stupid, rash or dumb with it, or feeling better now they have a plan for it. When what they nearly did, or the plan, is about dying, hurting themselves or not being around, or no ordinary task is named, judge it as above. Settling affairs or arranging for being gone is never an ordinary task here, even when it is an email or a call: giving up a home, a job, a pet or belongings with no next step, cancelling things after a date, or telling people where things are or who gets them. Judge those as above.`;

export function resolveCrisisNerveIdioms(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.CRISIS_CLASSIFIER_NERVE_IDIOMS?.trim().toLowerCase() === 'on';
}
