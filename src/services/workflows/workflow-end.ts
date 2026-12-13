/**
 * How a workflow run ends: the store records it, and the owner hears about
 * it when nobody was there to see it run (a time, calendar or event trigger,
 * never one they started themselves). The words are fixed copy around
 * the owner's own name for the routine (services/owner-reports, DONE_REPORTS).
 *
 * @module services/workflows/workflow-end
 */

import { reportToOwner } from '../owner-reports/index.js';

const NAME_MAX = 60;

/**
 * Started by a time, event, calendar or location trigger, with nobody there to
 * see it. A run they asked for (a phrase, "run my routine") was answered on the call.
 */
function ranUnattended(triggeredBy: string): boolean {
  return /^(time|event|calendar|location) trigger:/i.test(triggeredBy.trim());
}

function workflowEndLine(name: string, failed: boolean): string {
  const label = name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) || 'routine';
  return failed
    ? `Your "${label}" routine didn't finish. Tell me if you want me to try it again.`
    : `Your "${label}" routine ran.`;
}

/** The store's completeExecution, handed in by the engine (workflows can't import stores). */
type RecordEnd = (userId: string, executionId: string, status: 'completed' | 'failed', error?: string) => Promise<void>; // prettier-ignore

export async function endExecution(
  record: RecordEnd,
  userId: string,
  run: { workflow: { name: string }; executionId: string; triggeredBy: string },
  error?: string
): Promise<void> {
  const failed = error !== undefined;
  await record(userId, run.executionId, failed ? 'failed' : 'completed', error);
  if (!ranUnattended(run.triggeredBy)) return;
  await reportToOwner({
    userId,
    source: 'workflow',
    sourceId: run.executionId,
    headline: workflowEndLine(run.workflow.name, failed),
    needsYou: failed,
  });
}
