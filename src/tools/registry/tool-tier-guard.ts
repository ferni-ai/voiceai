/**
 * ToolRegistry T0-T3 side-effect tier guard (`AGENCY_TOOL_TIER_POLICY=off`).
 *
 * Wraps registered tools at `registeredCreate()` to enforce the pure hexagonal
 * `evaluateToolTierPolicy()` rules against live session safety and speaker verification
 * state. Crisis-support domains (`isResultExempt`) always bypass blocking so help and
 * human-transfer tools remain available during crisis turns.
 *
 * @module tools/registry/tool-tier-guard
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { evaluateToolTierPolicy, type ToolTierPolicyContext } from '../domain/tool-grant-policy.js';
import { classifyToolAutonomy, type ToolAutonomyProfile } from './autonomy-metadata.js';
import { isResultExempt } from './result-errors.js';
import type { Tool, ToolContext, ToolDefinition } from './types.js';

const log = createLogger({ module: 'tool-registry' });
const REGISTERED = Symbol.for('ferni.tools.userIdGuardApplied');

interface Runnable {
  execute: (...args: unknown[]) => Promise<unknown>;
}

const isRunnable = (t: unknown): t is Runnable =>
  typeof t === 'object' && t !== null && typeof (t as Partial<Runnable>).execute === 'function';

function extractPolicyContext(opts: unknown, supportExempt: boolean): ToolTierPolicyContext {
  const userData = (
    opts as
      | {
          ctx?: {
            userData?: {
              crisisRiskThisCall?: unknown;
              crisisActive?: unknown;
              speakerRole?: unknown;
              ownerVerified?: unknown;
              callerIsMinor?: unknown;
            };
          };
        }
      | undefined
  )?.ctx?.userData;

  const speakerRole =
    userData?.speakerRole === 'owner' || userData?.speakerRole === 'guest'
      ? userData.speakerRole
      : 'unknown';

  return {
    crisisActive: userData?.crisisRiskThisCall === true || userData?.crisisActive === true,
    speakerRole,
    verifiedOwner:
      typeof userData?.ownerVerified === 'boolean' ? userData.ownerVerified : undefined,
    callerIsMinor: userData?.callerIsMinor === true,
    supportExempt,
  };
}

function wrapWithTierGuard(
  tool: unknown,
  profile: ToolAutonomyProfile,
  supportExempt: boolean
): unknown {
  if (!isRunnable(tool)) return tool;
  const execute = tool.execute.bind(tool);
  const guarded = async (...args: unknown[]): Promise<unknown> => {
    const policyCtx = extractPolicyContext(args[1], supportExempt);
    const decision = evaluateToolTierPolicy(profile, policyCtx);
    if (!decision.allowed) {
      log.warn(
        {
          toolId: profile.toolId,
          tier: decision.tier,
          reason: decision.reason,
        },
        'AGENCY_TOOL_TIER_POLICY blocked tool execution'
      );
      return {
        success: false,
        blocked: true,
        code: decision.reason,
        tier: decision.tier,
        message: decision.refusalMessage ?? 'Action blocked by tool tier policy.',
      };
    }
    return execute(...args);
  };
  return { ...tool, execute: guarded };
}

/**
 * Wrap a `ToolDefinition` with T0-T3 tier policy enforcement when `AGENCY_TOOL_TIER_POLICY=on`.
 * Off (default) or crisis-support exempt: returns the original tool unchanged.
 */
export function withToolTierPolicy(definition: ToolDefinition, env?: Env): ToolDefinition {
  const supportExempt = isResultExempt(definition);
  if (supportExempt || Reflect.get(definition.create, REGISTERED) === true) {
    return definition;
  }
  const profile = classifyToolAutonomy(definition);
  const build = definition.create;
  const create = (ctx: ToolContext): Tool => {
    const tool: unknown = build(ctx);
    return flagOn('AGENCY_TOOL_TIER_POLICY', env)
      ? wrapWithTierGuard(tool, profile, supportExempt)
      : tool;
  };
  return { ...definition, create };
}
