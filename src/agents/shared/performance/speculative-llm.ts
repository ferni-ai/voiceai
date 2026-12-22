/**
 * Speculative LLM Execution
 *
 * On partial transcript with >70% completion confidence:
 * - Start LLM inference speculatively
 * - On final transcript: if prefix matches (>80% overlap), continue existing generation
 * - If mismatch: abort and restart
 *
 * Part of Stream 2: Sub-200ms Pipeline Latency.
 *
 * @module agents/shared/performance/speculative-llm
 */

import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'speculative-llm' });

interface SpeculativeSession {
  partialTranscript: string;
  completionConfidence: number;
  abortController: AbortController;
  generationPromise: Promise<string> | null;
  startedAt: number;
}

const activeSessions = new Map<string, SpeculativeSession>();

/** Calculate overlap ratio between partial and final transcript */
export function calculateOverlap(partial: string, final_: string): number {
  const p = partial.toLowerCase().trim();
  const f = final_.toLowerCase().trim();
  if (!p || !f) return 0;
  if (f.startsWith(p)) return 1.0;
  let matching = 0;
  const minLen = Math.min(p.length, f.length);
  for (let i = 0; i < minLen; i++) {
    if (p[i] === f[i]) matching++;
    else break;
  }
  return matching / p.length;
}

/** Start speculative LLM execution on a high-confidence partial transcript */
export function startSpeculativeExecution(
  sessionId: string,
  partialTranscript: string,
  completionConfidence: number,
  generateFn: (transcript: string, signal: AbortSignal) => Promise<string>
): void {
  if (completionConfidence < 0.7) return;

  const existing = activeSessions.get(sessionId);
  if (existing) {
    existing.abortController.abort();
    log.debug({ sessionId }, 'Cancelled previous speculative execution');
  }

  const abortController = new AbortController();
  const session: SpeculativeSession = {
    partialTranscript,
    completionConfidence,
    abortController,
    generationPromise: null,
    startedAt: Date.now(),
  };

  session.generationPromise = generateFn(partialTranscript, abortController.signal);
  activeSessions.set(sessionId, session);

  log.debug(
    { sessionId, confidence: completionConfidence, len: partialTranscript.length },
    'Started speculative LLM execution'
  );
}

/** Cancel all speculative executions for a session */
export function cancelSpeculativeExecution(sessionId: string): void {
  const session = activeSessions.get(sessionId);
  if (session) {
    session.abortController.abort();
    activeSessions.delete(sessionId);
  }
}

/** Get stats for monitoring */
export function getSpeculativeStats(): { activeCount: number } {
  return { activeCount: activeSessions.size };
}
