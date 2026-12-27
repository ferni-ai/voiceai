/**
 * How the call summary writes its follow-ups (summarizer.ts `followUps`).
 *
 * Follow-ups are shown to the caller as they were written: Your Day's Promises lists them
 * as what Ferni is keeping an eye on. A line like "ask Sam whether he watered the plants"
 * is a note about the caller, shown to the caller. With FOLLOW_UP_WORDING on, the summary is asked for the thing itself, with
 * no name and no he, she, they, user or caller, so the same words read right in the app
 * and in a prompt. Off: the line is as before.
 *
 * @module memory/operations/follow-up-wording
 */
import { flagOn, type Env } from '../../config/env-flag.js';

const BEFORE =
  'followUps: only what a close friend would ask about next time (a plan, an event, a worry, a person). Never routine daily life (sleep, meals, chores, a run). Use [] when nothing qualifies.';

const WORDING =
  ' Write each as the thing itself, a short phrase the caller could read about their own life: no names for the caller, and never "he", "she", "they", "the user" or "the caller" for them. Write "finishing the to-do list", "the job interview on Friday", "how the talk with Dana went"; never "ask Sam whether he watered the plants".';

/** The summary prompt's followUps line. */
export function followUpsRule(env: Env = process.env): string {
  return flagOn('FOLLOW_UP_WORDING', env) ? BEFORE + WORDING : BEFORE;
}
