/**
 * Registers fact supersession (memory/dynamic/fact-supersession.ts) as an
 * after-call task, with the summarizer's model. FACT_SUPERSESSION=on turns
 * it on; off, the task returns at once, whatever MEMORY_VALIDITY says: closing
 * a replaced fact (invalidAt) needs both on.
 *
 * @module agents/fact-supersession-register
 */
import { registerAfterCallTask } from '../services/session/after-call-tasks.js';
import { callLLM } from '../services/llm-utils.js';
import { factSupersessionEnabled, supersedeNewFacts } from '../memory/dynamic/fact-supersession.js';
import { memoryValidityOn } from '../memory/dynamic/index.js';
import { firestoreSupersessionStore } from '../memory/storage/supersession-store.js';
import { envForCaller } from '../services/platform/cohort-flags.js';

registerAfterCallTask(
  'fact-supersession',
  async (ctx) => {
    // As this caller's call had it: process.env may hold the next caller's (cohort-flags.ts).
    const env = await envForCaller(ctx.userId);
    if (!factSupersessionEnabled(env)) return;
    await supersedeNewFacts(ctx.userId, {
      store: firestoreSupersessionStore,
      llm: (prompt) => callLLM(prompt, { temperature: 0, maxTokens: 600 }),
      since: ctx.startedAt,
      validity: memoryValidityOn(env),
    });
  },
  // One model call; facts whose extraction ends after the call are read on the next run.
  { timeoutMs: 45_000 }
);
