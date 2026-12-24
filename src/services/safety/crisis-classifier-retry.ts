/**
 * CRISIS_TIMEOUT_HOLD_RELEASE: a classifier read that timed out is asked once more, with the same
 * budget, before it counts as a read with no verdict. Only a timeout: classifyCrisis aborts the
 * signal it gives `generate` on its timeout and nowhere else, so an error or an unusable reply is
 * never retried. A second miss stays a read with no verdict (its hold stays on, provisional).
 * Flag off: the one read, as on main. Logs a count only.
 *
 * @module CrisisClassifierRetry
 */
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CrisisGenerateFn, CrisisVerdict } from './crisis-classifier.js';

const log = createLogger({ module: 'CrisisClassifierRetry' });

/** `classify` with `generate`, once more when its read timed out (flag on). Never throws more. */
export async function readRetryingTimeout(
  classify: (generate: CrisisGenerateFn) => Promise<CrisisVerdict | null>,
  generate: CrisisGenerateFn,
  env: Readonly<Record<string, string | undefined>> = process.env
): Promise<CrisisVerdict | null> {
  if (!flagOn('CRISIS_TIMEOUT_HOLD_RELEASE', env)) return classify(generate);
  let timedOut = false;
  const watched: CrisisGenerateFn = async (systemPrompt, userContent, signal) => {
    signal.addEventListener('abort', () => (timedOut = true), { once: true });
    return generate(systemPrompt, userContent, signal);
  };
  const first = await classify(watched);
  if (first !== null || !timedOut) return first;
  log.info({ retries: 1 }, 'CRISIS_CLASSIFIER_RETRY');
  return classify(generate);
}
