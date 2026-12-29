/**
 * The instructions the agent itself carries.
 *
 * Prompts come in two levels: a model-level block (honesty, human speech
 * patterns, safety boundaries, voice output rules, today's date, who the user
 * is) and the agent-level persona prompt. Realtime models take the first as
 * session instructions. A plain text LLM such as the cascade's Gemini has no
 * such field, so the block was silently dropped there; it has to travel in the
 * agent prompt instead.
 *
 * Gemini caches a request's prefix. The model-level block ends with this
 * call's date, time and caller (agent-setup.ts), so placed first it made two
 * calls' instructions differ about 1.7k characters in, ahead of the whole
 * persona prompt. PROMPT_STABLE_PREFIX=on puts that call-specific tail after
 * the persona prompt, so every call of a persona starts with the same text.
 *
 * @module agents/multi-agent/agent-instructions
 */

import { llmContextCacheEnabled } from '../../config/llm-context-cache-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  assembleCacheStablePrompt,
  cacheWarmPrimaryEnabled,
} from '../model-provider/prefix-cache.js';
import type { PromptModuleConfig } from '../model-provider/types.js';
import { prescriberRule } from './prescriber-rule.js';
import {
  assertPrefixInvariance,
  compilePrefixStableContext,
  computeStablePrefixHash,
  SENTIENT_SUFFIX_MARKER,
  type CompiledTurnPrefix,
  type PrefixInvarianceCheck,
} from './turn-context-header.js';

const log = createLogger({ module: 'AgentInstructions' });

type Env = Record<string, string | undefined>;

export function stablePrefixEnabled(env: Env = process.env): boolean {
  return (
    env.PROMPT_STABLE_PREFIX === 'on' || llmContextCacheEnabled(env) || cacheWarmPrimaryEnabled(env)
  );
}

/**
 * @param stableBase - The part of `modelBaseInstructions` that is the same on
 *   every call (the shared base file, before date/time and user awareness).
 */
export function composeAgentInstructions(
  personaPrompt: string,
  modelBaseInstructions: string,
  modules: Pick<PromptModuleConfig, 'modelInstructionsInAgentPrompt'>,
  options: { stableBase?: string; env?: Env } = {}
): string {
  const composed = composeLevels(personaPrompt, modelBaseInstructions, modules, options);
  return `${composed}${prescriberRule(options.env ?? process.env)}`; // MEDS_STAY_WITH_PRESCRIBER
}

function composeLevels(
  personaPrompt: string,
  modelBaseInstructions: string,
  modules: Pick<PromptModuleConfig, 'modelInstructionsInAgentPrompt'>,
  options: { stableBase?: string; env?: Env }
): string {
  if (!modules.modelInstructionsInAgentPrompt) return personaPrompt;
  const base = modelBaseInstructions.trim();
  // The prompt-load fallback sets both levels to the same text.
  if (!base || base === personaPrompt.trim()) return personaPrompt;
  const { stableBase, env = process.env } = options;
  if (cacheWarmPrimaryEnabled(env)) {
    return assembleCacheStablePrompt(personaPrompt, modelBaseInstructions, stableBase).prompt;
  }
  if (stableBase && stablePrefixEnabled(env) && modelBaseInstructions.startsWith(stableBase)) {
    const callSpecific = modelBaseInstructions.slice(stableBase.length).trim();
    const rawHead = `${stableBase.trim()}\n\n---\n\n${personaPrompt}`;
    const compiledHead: CompiledTurnPrefix = compilePrefixStableContext(rawHead);
    const dynamicParts = [compiledHead.dynamicSuffix, callSpecific].filter(Boolean);
    const assembled =
      dynamicParts.length > 0
        ? `${compiledHead.staticPrefix}\n\n${dynamicParts.join('\n\n')}`
        : compiledHead.staticPrefix;
    const expectedHash = computeStablePrefixHash(compiledHead.staticPrefix);
    const check: PrefixInvarianceCheck = assertPrefixInvariance(expectedHash, compiledHead.prompt, {
      strict: false,
      turnLabel: personaPrompt.includes(SENTIENT_SUFFIX_MARKER)
        ? 'composeAgentInstructions:sentient'
        : 'composeAgentInstructions',
    });
    if (!check.invariant) {
      log.warn(
        {
          turnLabel: check.turnLabel,
          expectedPrefixHash: check.expectedHash.slice(0, 12),
          actualPrefixHash: check.actualHash.slice(0, 12),
        },
        'Prefix invariance check detected static prefix drift during instruction composition'
      );
    }
    return assembled;
  }
  return `${base}\n\n---\n\n${personaPrompt}`;
}
