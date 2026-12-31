/**
 * Registers the theory-of-mind update (intelligence/theory-of-mind/after-call.ts)
 * as an after-call task, with the Firestore store, so endSession starts it once
 * the summary is saved and the job process waits for it before exiting
 * (services/session/after-call-tasks.ts). THEORY_OF_MIND=on turns it on, for
 * the agent or per caller (cohort or override, read again with envForCaller).
 *
 * @module agents/theory-of-mind-register
 */
import { registerAfterCallTask } from '../services/session/after-call-tasks.js';
import { updateTheoryOfMindAfterCall } from '../intelligence/theory-of-mind/after-call.js';
import type { CallSummaryView } from '../intelligence/theory-of-mind/extract.js';
import { firestoreMindStore } from '../memory/storage/mind-store.js';
import { envForCaller, resolveCallerFlags } from '../services/platform/cohort-flags.js';
import { createLogger } from '../utils/safe-logger.js';
import { syntheticOwnerPrefix } from '../utils/synthetic-user.js';
import { forgottenFilter } from './multi-agent/forgotten-filter.js';

export const THEORY_OF_MIND_TASK = 'theory-of-mind';

const log = createLogger({ module: 'TheoryOfMind' });

/** A synthetic (eval or test) caller is read only when its own override arms THEORY_OF_MIND (the nightly arm). */
async function evalArmed(userId: string): Promise<boolean> {
  if (syntheticOwnerPrefix(userId) === null) return false;
  try {
    return (await resolveCallerFlags(userId)).THEORY_OF_MIND === 'on';
  } catch (error) {
    log.warn({ error: String(error) }, 'Eval caller arm not read; not armed');
    return false;
  }
}

registerAfterCallTask(
  THEORY_OF_MIND_TASK,
  async (ctx) => {
    // As this caller's call had it: the next call may already have its own flags applied.
    const [env, armed] = await Promise.all([envForCaller(ctx.userId), evalArmed(ctx.userId)]);
    await updateTheoryOfMindAfterCall(
      {
        userId: ctx.userId,
        sessionId: ctx.sessionId,
        turns: [...ctx.turns],
        summary: (ctx.summary ?? null) as CallSummaryView | null,
      },
      {
        store: firestoreMindStore,
        forgotten: () => forgottenFilter(ctx.userId),
        env,
        evalArmed: armed,
      }
    );
  },
  // Headroom over the update's own 15 s limit (after-call.ts), so its log line wins.
  { timeoutMs: 20_000 }
);
