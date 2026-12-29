/**
 * Whether each worker process serves one call at a time, so state the process holds (process.env
 * as cohort-flags.ts applies it, the history checkpoints in history-checkpoint.ts) is the call's
 * alone: a process per job, or at most one job per worker (AGENT_MAX_JOBS_PER_WORKER, default 1).
 *
 * @module config/one-call-per-process
 */
export function oneCallPerProcess(env: Record<string, string | undefined> = process.env): boolean {
  if (env.AGENT_JOB_EXECUTOR === 'process') return true;
  const raw = env.AGENT_MAX_JOBS_PER_WORKER;
  return raw === undefined || raw.trim() === '' || Number(raw) === 1;
}
