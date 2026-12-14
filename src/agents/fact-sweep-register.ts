/**
 * Registers the after-call fact sweep (memory/dynamic/fact-sweep.ts) as an
 * after-call task, with the summarizer's model. FACT_SWEEP=on turns it on;
 * off, the task returns before any model call.
 *
 * @module agents/fact-sweep-register
 */
import { callLLM } from '../services/llm-utils.js';
import {
  registerAfterCallTask,
  type AfterCallContext,
} from '../services/session/after-call-tasks.js';
import { factSweepEnabled, sweepCall, type SweepCallDeps } from '../memory/dynamic/fact-sweep.js';
import { factSubjectGuardOn, type CallLine } from '../memory/dynamic/index.js';
import { firestoreSweepStore } from '../memory/storage/sweep-store.js';
import { forgottenFilter } from './multi-agent/forgotten-filter.js';

export const FACT_SWEEP_TASK = 'fact-sweep';

/** The task body; exported so tests can run it with a fake model and store. */
export async function sweepAfterCall(
  ctx: AfterCallContext,
  deps: Partial<Omit<SweepCallDeps, 'bothSides' | 'now'>> = {}
): Promise<number> {
  if (!factSweepEnabled(deps.env)) return 0;
  const lines = ctx.turns.filter((t) => t.role === 'user').map((t) => t.content);
  // FACT_SUBJECT_GUARD: the model reads the AI friend's lines too, so it can tell who owns what.
  const bothSides = (await factSubjectGuardOn(ctx.userId, deps.env))
    ? ctx.turns.flatMap((t): CallLine[] => {
        if (t.role === 'user') return [{ speaker: 'caller', text: t.content }];
        return t.role === 'assistant' ? [{ speaker: 'persona', text: t.content }] : [];
      })
    : undefined;
  return sweepCall(
    {
      userId: ctx.userId,
      sessionId: ctx.sessionId,
      startedAt: ctx.startedAt,
      lines,
      timeZone: ctx.timezone,
    },
    {
      llm: deps.llm ?? (async (prompt) => callLLM(prompt, { temperature: 0, maxTokens: 2000 })),
      store: deps.store ?? firestoreSweepStore,
      bothSides,
      forgotten: deps.forgotten ?? (async () => forgottenFilter(ctx.userId)),
      ...(deps.validity !== undefined ? { validity: deps.validity } : {}),
      ...(deps.env !== undefined ? { env: deps.env } : {}),
      ...(deps.dualWrite !== undefined ? { dualWrite: deps.dualWrite } : {}),
      ...(deps.getDb !== undefined ? { getDb: deps.getDb } : {}),
      ...(deps.propose !== undefined ? { propose: deps.propose } : {}),
    }
  );
}

registerAfterCallTask(
  FACT_SWEEP_TASK,
  async (ctx) => {
    await sweepAfterCall(ctx);
  },
  // A few model calls, one after another (at most six windows).
  { timeoutMs: 60_000 }
);
