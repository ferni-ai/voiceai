/**
 * Shared AgentSession turn-handling builder for single-agent & multi-agent paths.
 *
 * @module agents/shared/session-turn-handling
 */

import { baseTurnHandling } from './base-turn-handling.js';
import { interruptionOverrides } from '../multi-agent/interruption-config.js';
import { preemptiveGenerationOverrides } from '../multi-agent/preemptive-tts.js';

export function buildAgentSessionTurnHandling(
  phone: boolean,
  base: ReturnType<typeof baseTurnHandling> = baseTurnHandling()
) {
  return {
    ...base,
    interruption: { ...base.interruption, ...interruptionOverrides(process.env, { phone }) },
    preemptiveGeneration: {
      ...base.preemptiveGeneration,
      ...preemptiveGenerationOverrides().preemptiveGeneration,
    },
  };
}
