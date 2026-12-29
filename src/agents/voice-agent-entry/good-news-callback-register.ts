/**
 * Registers the good-news callback (agents/good-news-callback.ts) as an
 * after-call task, with this layer's owner check. GOOD_NEWS_CALLBACK=on turns
 * it on; off, the task returns before any store read. Imported for its side
 * effect by gce/job-executor.ts.
 *
 * @module agents/voice-agent-entry/good-news-callback-register
 */
import { registerAfterCallTask } from '../../services/session/after-call-tasks.js';
import { GOOD_NEWS_CALLBACK_TASK, keepWinAfterCall } from '../good-news-callback.js';
import { ownerOnTheLine } from './follow-through-import-register.js';

// One forgotten-topics read and one transaction, only on a call with good news.
registerAfterCallTask(
  GOOD_NEWS_CALLBACK_TASK,
  async (ctx) => {
    await keepWinAfterCall(ctx, { verifiedOwner: ownerOnTheLine });
  },
  { timeoutMs: 10_000 }
);
