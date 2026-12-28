/**
 * A crisis or human-transfer tool that throws, or comes back empty, still gives the crisis line
 * (CRISIS_TOOL_THROW_KEEPS_988, #4806, off by default).
 *
 * Seth's rule (2026-12-03): an empty or failed crisis tool result is not done, and the reply
 * always keeps the 988 line. provideCrisisResources catches its own error and returns the
 * fallback, but createSafetyPlan, findSafeResources, deEscalateAnxiety and quickCrisisResources
 * have no catch: a throw reaches the SDK, which hands the model a generic internal error with
 * no 988 line. With the flag on, a throw or an empty result (nothing, or only spaces) from a
 * tool of those two domains comes back as the shared crisis fallback words
 * (getCrisisFallbackResponse: 988 and the Crisis Text Line), typed as a failure when
 * CRISIS_TOOL_TYPED_FAILURE is on (safetyFallback). A result with words is never changed.
 * Off: the tool runs exactly as on main, a throw included.
 *
 * @module tools/registry/safety-tool-throw
 */
import { flagOn } from '../../config/env-flag.js';
import { safetyFallback } from '../../services/safety/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getCrisisFallbackResponse } from '../semantic-router/domain-bridge/fallbacks.js';
import type { Tool, ToolContext, ToolDefinition } from './types.js';

const log = createLogger({ module: 'safety-tool-throw' });

/** The domains whose tools speak to a caller at risk. */
const CRISIS_DOMAINS: ReadonlySet<string> = new Set(['crisis', 'human-transfer']);

const inCrisisDomain = (def: ToolDefinition): boolean =>
  CRISIS_DOMAINS.has(def.domain) ||
  (def.additionalDomains ?? []).some((d) => CRISIS_DOMAINS.has(d));

const isEmpty = (result: unknown): boolean =>
  result === undefined || result === null || (typeof result === 'string' && result.trim() === '');

type Execute = (args: unknown, opts?: unknown) => Promise<unknown>;

/** The definition with its tools' execute kept to the crisis line on a throw or an empty result. */
export function keepCrisisLineOnThrow(def: ToolDefinition): ToolDefinition {
  if (!inCrisisDomain(def)) return def;
  return {
    ...def,
    create: (ctx: ToolContext): Tool => {
      const tool: Tool = def.create(ctx);
      if (typeof tool !== 'object' || tool === null) return tool;
      if (typeof (tool as { execute?: unknown }).execute !== 'function') return tool;
      const execute = (tool as { execute: Execute }).execute.bind(tool);
      const run = async (args: unknown, opts?: unknown): Promise<unknown> => {
        if (!flagOn('CRISIS_TOOL_THROW_KEEPS_988')) return execute(args, opts);
        try {
          const result = await execute(args, opts);
          if (!isEmpty(result)) return result;
          log.warn({ toolId: def.id }, 'Safety tool returned nothing; giving its fallback words');
        } catch (error) {
          log.error(
            { toolId: def.id, error: error instanceof Error ? error.message : String(error) },
            'Safety tool threw; giving its fallback words'
          );
        }
        return safetyFallback(getCrisisFallbackResponse());
      };
      return { ...tool, execute: run } as Tool;
    },
  };
}
