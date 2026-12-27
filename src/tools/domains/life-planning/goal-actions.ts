/**
 * GOAL_TOOL_ACTIONS (off by default): the three registered goal tools do every action their
 * descriptions promise.
 *
 * manageGoal says create, progress, milestone and reflect; goalsSummary says list, ideas and
 * review; lifePortfolio says view and update. With the flag off each is wired to one handler
 * only (createGoal, getGoalsSummary, getLifePortfolio), so "I'm 40% through my painting goal"
 * created a second goal and "rate my health a 6" changed nothing. With it on, each takes an
 * `action` and runs the handler goal-management.ts already has for it, with that handler's own
 * argument checks and its caller guard (goal-caller.ts).
 *
 * @module tools/domains/life-planning/goal-actions
 */
import { z } from 'zod';
import { flagOn, type Env } from '../../../config/env-flag.js';
import { defineTool } from '../../ports/tool-factory.js';
import type { Tool, ToolContext } from '../../registry/types.js';
import { toolWriteHeld } from '../../registry/held-write.js';
import { trustedUserId } from '../../registry/user-id-guard.js';
import { namesNoAccount } from '../../../utils/synthetic-user.js';
import { createGoalManagementTools, hydrateUserGoals } from './goal-management.js';
import { pickGoal } from './goals/goal-match.js';
import {
  addGoalMilestoneParameters,
  addGoalReflectionParameters,
  createGoalParameters,
  getGoalIdeasParameters,
  getGoalsSummaryParameters,
  getLifePortfolioParameters,
  runQuarterlyReviewParameters,
  updateGoalProgressParameters,
  updatePortfolioSatisfactionParameters,
} from './goals/goal-schemas.js';

function goalToolActionsOn(env: Env = process.env): boolean {
  return flagOn('GOAL_TOOL_ACTIONS', env);
}

type GoalHandler = keyof ReturnType<typeof createGoalManagementTools>;

interface GoalAction {
  readonly handler: GoalHandler;
  readonly schema: z.ZodObject;
}

/** Each registered goal tool's actions, the first being the one it runs with the flag off. */
const GOAL_TOOL_ACTIONS = {
  manageGoal: {
    create: { handler: 'createGoal', schema: createGoalParameters },
    progress: { handler: 'updateGoalProgress', schema: updateGoalProgressParameters },
    milestone: { handler: 'addGoalMilestone', schema: addGoalMilestoneParameters },
    reflect: { handler: 'addGoalReflection', schema: addGoalReflectionParameters },
  },
  goalsSummary: {
    list: { handler: 'getGoalsSummary', schema: getGoalsSummaryParameters },
    ideas: { handler: 'getGoalIdeas', schema: getGoalIdeasParameters },
    review: { handler: 'runQuarterlyReview', schema: runQuarterlyReviewParameters },
  },
  lifePortfolio: {
    view: { handler: 'getLifePortfolio', schema: getLifePortfolioParameters },
    update: {
      handler: 'updatePortfolioSatisfaction',
      schema: updatePortfolioSatisfactionParameters,
    },
  },
} as const satisfies Record<string, Record<string, GoalAction>>;

export type GoalActionTool = keyof typeof GOAL_TOOL_ACTIONS;

/**
 * `action`, then every argument any of the tool's actions takes, all optional: each action
 * checks its own with its handler's schema. A name two actions share keeps the first's type
 * (goalsSummary's category allows "all" for list; ideas then refuses it).
 */
function actionParameters(actions: Readonly<Record<string, GoalAction>>): z.ZodObject {
  const shape: Record<string, z.ZodType> = {};
  for (const { schema } of Object.values(actions)) {
    for (const [name, type] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
      if (!(name in shape)) shape[name] = type.optional();
    }
  }
  const names = Object.keys(actions) as [string, ...string[]];
  return z.object({
    action: z.enum(names).describe(`What to do: ${names.join(', ')}`),
    ...shape,
  });
}

/** The actions that store something about the caller. */
const WRITES: ReadonlySet<string> = new Set([
  'create',
  'progress',
  'milestone',
  'reflect',
  'update',
]);
/** The actions that write to one existing goal, named by goalTitle. */
const PICKS_A_GOAL: ReadonlySet<string> = new Set(['progress', 'milestone', 'reflect']);

/** Said instead of a write on a call that keeps nothing personal. */
const NOT_KEPT = "Not saved: nothing personal is kept from this call. Don't say it was saved.";

/** The arguments the model filled; a strict schema sends the rest as null. */
function filled(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null && v !== undefined));
}

/** The registered tool `id` with an `action` that picks its handler. */
function goalActionTool(
  id: GoalActionTool,
  description: string,
  ctx: Pick<ToolContext, 'userId' | 'sessionId'>
): Tool {
  const actions: Readonly<Record<string, GoalAction>> = GOAL_TOOL_ACTIONS[id];
  const handlers = createGoalManagementTools(ctx);
  return defineTool({
    description,
    parameters: actionParameters(actions),
    execute: async (args: Record<string, unknown>, opts) => {
      const { action, ...rest } = args;
      const picked: GoalAction | undefined = actions[String(action)];
      if (picked === undefined) return `Pick one of: ${Object.keys(actions).join(', ')}.`;
      const parsed = picked.schema.safeParse(filled(rest));
      if (!parsed.success) {
        const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? '')))];
        return `Not done: to ${String(action)} I need ${fields.filter(Boolean).join(', ')}.`;
      }
      const userId = trustedUserId(ctx, opts);
      // No account: the handler's caller guard gives its own reply.
      if (namesNoAccount(userId))
        return handlers[picked.handler].execute(parsed.data as never, opts as never);
      if (WRITES.has(String(action)) && toolWriteHeld(opts, ctx.sessionId, userId)) return NOT_KEPT;
      const { data }: { data: Record<string, unknown> } = parsed;
      if (PICKS_A_GOAL.has(String(action))) {
        const { goalTitle, status } = data;
        const pick = pickGoal(await hydrateUserGoals(userId), String(goalTitle ?? ''), {
          confirmFull: status === 'abandoned',
        });
        if ('ask' in pick) return pick.ask;
        data.goalTitle = pick.title;
      }
      return handlers[picked.handler].execute(data as never, opts as never);
    },
  });
}

/**
 * The registered goal tool `id` for this session: with GOAL_TOOL_ACTIONS on, the one that takes an
 * `action`; off, its one handler `pick`, as before. Typed unknown, not Tool (an alias of any),
 * so the registry's create returns no unchecked any.
 */
export function goalToolFor(
  id: GoalActionTool,
  description: string,
  pick: GoalHandler,
  ctx: Pick<ToolContext, 'userId' | 'sessionId'>
): unknown {
  if (goalToolActionsOn()) return goalActionTool(id, description, ctx);
  const handlers = createGoalManagementTools(ctx);
  return pick === 'createGoal' ? heldCreateGoal(handlers.createGoal, ctx) : handlers[pick];
}

/**
 * The flag-off manageGoal (createGoal alone) with the same hold check the action tool makes: a
 * call that keeps nothing personal creates no goal. FERNI_ASSISTANT_CORE puts manageGoal on
 * Ferni's head whether or not GOAL_TOOL_ACTIONS is on. Description and parameters are createGoal's.
 */
function heldCreateGoal(
  handler: ReturnType<typeof createGoalManagementTools>['createGoal'],
  ctx: Pick<ToolContext, 'userId' | 'sessionId'>
): Tool {
  const { description } = handler;
  return defineTool({
    description,
    parameters: createGoalParameters,
    execute: async (args, opts) => {
      const userId = trustedUserId(ctx, opts);
      if (!namesNoAccount(userId) && toolWriteHeld(opts, ctx.sessionId, userId)) return NOT_KEPT;
      return handler.execute(args as never, opts as never);
    },
  });
}
