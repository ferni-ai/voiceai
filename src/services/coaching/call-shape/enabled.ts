/**
 * COACH_REFLECT_FIRST (off by default): Ferni's coaching turns go through the
 * call-shape owner instead of the legacy coaching injections.
 * Plan: docs/plans/2026-12-12-coach-call-shape-plan.md (#5567).
 */
import { flagOn, type Env } from '../../../config/env-flag.js';

export function coachReflectFirstEnabled(env: Env = process.env): boolean {
  return flagOn('COACH_REFLECT_FIRST', env);
}
