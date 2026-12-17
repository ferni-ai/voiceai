/**
 * LLM hint generation and missed-tool detection for the voice semantic router.
 *
 * @module tools/semantic-router/voice-llm-hints
 */

import { getUnavailabilityReason, isToolAvailable } from './capability-checker.js';
import type { SemanticRouter } from './router.js';
import type { RouterAction } from './types.js';
import type { VoiceRouterContext } from './voice-router-types.js';

const ANTI_HALLUCINATION_WARNING =
  ' CRITICAL: Do NOT pretend to execute this tool or make up outcomes. If you cannot actually call the tool, ask for information or explain what you need.';

const MISSED_TOOL_PATTERNS = [
  /i (?:can't|cannot|am unable to) (?:play|call|search|set)/i,
  /i don't have (?:access|the ability) to/i,
  /unfortunately.*(?:can't|unable)/i,
  /i would need to.*but/i,
];

function isTelephonyTool(toolId?: string): boolean {
  return toolId
    ? toolId.includes('telephony') ||
        toolId.includes('call') ||
        toolId.includes('phone') ||
        toolId.includes('sms') ||
        toolId.includes('message')
    : false;
}

export function getTimeOfDay(): string {
  const hour = new Date().getHours();
  if (hour < 6) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/**
 * Generate a hint for the LLM based on routing result.
 * Explicitly tells the LLM NOT to pretend to execute tools or fabricate outcomes,
 * and checks runtime capability availability before hinting.
 */
export function generateLLMHint(type: string, action: RouterAction): string {
  const toolId = action.type === 'confirm' || action.type === 'hint' ? action.toolId : undefined;

  if (toolId && !isToolAvailable(toolId)) {
    const reason = getUnavailabilityReason(toolId);
    return `[CAPABILITY UNAVAILABLE] The user wants to use ${toolId}, but ${reason}. Tell the user honestly that this capability is not available yet. Do NOT pretend to perform the action or fabricate results.`;
  }

  switch (type) {
    case 'confirm':
      if (action.type === 'confirm') {
        const hint = `[TOOL HINT] User likely wants: ${action.toolId}. Args: ${JSON.stringify(action.args)}. Confirm naturally before executing.`;
        return isTelephonyTool(action.toolId) ? hint + ANTI_HALLUCINATION_WARNING : hint;
      }
      break;

    case 'hint':
      if (action.type === 'hint') {
        const hint = `[TOOL HINT] Consider using: ${action.toolId} (confidence: ${(action.confidence * 100).toFixed(0)}%)`;
        if (isTelephonyTool(action.toolId)) {
          return (
            hint +
            ' NOTE: Only proceed if you have the required contact info. Do NOT pretend to make calls or fabricate conversations.'
          );
        }
        return hint;
      }
      break;

    case 'disambiguate':
      if (action.type === 'disambiguate') {
        const options = action.options.map((o) => o.description).join(', ');
        return `[TOOL HINT] Multiple tools might apply: ${options}. Ask user to clarify.`;
      }
      break;

    case 'clarify':
      if (action.type === 'clarify') {
        const hint = `[TOOL HINT] To use a tool, need: ${action.missingInfo.join(', ')}. Ask naturally.`;
        return (
          hint + ' Do NOT pretend the action happened if you do not have the required information.'
        );
      }
      break;
  }

  return '';
}

/**
 * Post-LLM fallback: check if the LLM response indicates a tool intent it failed to execute.
 */
export async function detectMissedToolIntent(
  activeRouter: SemanticRouter | null,
  userInput: string,
  llmResponse: string,
  context: VoiceRouterContext
): Promise<{
  missedTool: boolean;
  suggestedTool?: string;
  suggestedArgs?: Record<string, unknown>;
}> {
  if (!activeRouter) {
    return { missedTool: false };
  }

  const llmTriedButFailed = MISSED_TOOL_PATTERNS.some((p) => p.test(llmResponse));
  if (llmTriedButFailed) {
    const routingResult = await activeRouter.route(userInput, context);
    if (routingResult.matches.length > 0 && routingResult.matches[0].confidence > 0.5) {
      return {
        missedTool: true,
        suggestedTool: routingResult.matches[0].toolId,
        suggestedArgs: routingResult.matches[0].extractedArgs,
      };
    }
  }

  return { missedTool: false };
}
