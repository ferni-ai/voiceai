/**
 * The task tools' hold check: no task write lands on a call that keeps nothing personal (a care
 * or crisis hold on the call, crisis risk on the call, or a held caller; toolWriteHeld). The task
 * tools are built with no session, so the session is the live call's, read from the run context
 * LiveKit hands each tool call. FERNI_ASSISTANT_CORE puts these writers on Ferni's head.
 *
 * @module tools/domains/productivity/task-write-hold
 */
import { toolWriteHeld } from '../../registry/held-write.js';

/** Said instead of a task write on a held call. No crisis word, and no claim it was kept. */
export const TASK_NOT_KEPT =
  "Not saved: nothing personal is kept from this call. Don't say it was saved.";

/** The caller's id the run context carries, if any (undefined for an anonymous call). */
export function taskCallerId(ctx: unknown): string | undefined {
  return (ctx as { userData?: { userId?: string } } | undefined)?.userData?.userId;
}

/** Whether a task write must not land on the call this run context belongs to. */
export function taskWriteHeld(ctx: unknown): boolean {
  return toolWriteHeld({ ctx }, undefined, taskCallerId(ctx));
}
