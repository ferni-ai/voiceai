/**
 * Executable-Contract Read-After-Write Verification.
 *
 * Verifies actual world state after mutating external writes so silent "ok"
 * no-ops (where a provider API returns HTTP 200 / "ok" without mutating state)
 * are caught immediately and escalated to compensating rollback.
 *
 * @module execution/contract-verifier
 */

import { createLogger } from '../utils/safe-logger.js';
import type {
  PostConditionProbeResult,
  PostConditionVerificationResult,
  StepExecutionInput,
  StepExecutionOutput,
} from './types.js';

const log = createLogger({ module: 'execution-contract-verifier' });

export interface VerifyPostConditionOptions {
  readonly maxAttempts?: number;
  readonly retryDelayMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_RETRY_DELAY_MS = 25;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Execute read-after-write post-condition verification for a mutating step.
 * Fails closed when the verifier is absent on a mutating step (if required),
 * throws, or reports `stateMatches === false` despite an `"ok"` write response.
 */
export async function verifyPostCondition(
  input: StepExecutionInput,
  output: StepExecutionOutput,
  probe:
    | ((
        input: StepExecutionInput,
        output: StepExecutionOutput
      ) => Promise<PostConditionProbeResult>)
    | undefined,
  options: VerifyPostConditionOptions = {}
): Promise<PostConditionVerificationResult> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
  const sleep = options.sleep ?? defaultSleep;

  if (!probe) {
    log.warn(
      {
        runId: input.run.runId,
        traceId: input.run.traceId,
        stepId: input.step.id,
        reasonCode: 'VERIFIER_MISSING',
      },
      'Mutating step missing post-condition verifier'
    );
    return { verified: false, reasonCode: 'VERIFIER_MISSING', attempts: 0 };
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await probe(input, output);
      if (result.stateMatches) {
        log.info(
          {
            runId: input.run.runId,
            traceId: input.run.traceId,
            stepId: input.step.id,
            attempts: attempt,
            reasonCode: 'POST_CONDITION_VERIFIED',
          },
          'Post-condition verified'
        );
        return {
          verified: true,
          reasonCode: 'POST_CONDITION_VERIFIED',
          attempts: attempt,
          observedStateHash: result.observedStateHash,
        };
      }

      if (attempt < maxAttempts && retryDelayMs > 0) {
        await sleep(retryDelayMs);
      }
    } catch {
      log.error(
        {
          runId: input.run.runId,
          traceId: input.run.traceId,
          stepId: input.step.id,
          attempt,
          reasonCode: 'POST_CONDITION_ERROR',
        },
        'Post-condition probe threw an error'
      );
      if (attempt === maxAttempts) {
        return { verified: false, reasonCode: 'POST_CONDITION_ERROR', attempts: attempt };
      }
      if (retryDelayMs > 0) await sleep(retryDelayMs);
    }
  }

  log.warn(
    {
      runId: input.run.runId,
      traceId: input.run.traceId,
      stepId: input.step.id,
      attempts: maxAttempts,
      reasonCode: 'SILENT_NOOP_DETECTED',
    },
    'Silent no-op detected: write reported ok but world state did not match post-condition'
  );
  return {
    verified: false,
    reasonCode: 'SILENT_NOOP_DETECTED',
    attempts: maxAttempts,
  };
}
