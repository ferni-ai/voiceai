/**
 * GOAL_TOOL_ACTIONS: which one goal a progress, milestone or reflect action writes to.
 *
 * The handlers write to the first goal whose title contains goalTitle. A lane review (#6333,
 * 2026-12-26) found that, with goals "Brunch club" then "Run a marathon", progress "run" with
 * status abandoned gave up on "Brunch club", an empty goalTitle gave up on the first goal, and
 * reflect "run" saved its note on "Brunch club". Here an action reaches its handler only with
 * the full title of exactly one goal, and the handler can only find that goal by it:
 * - an empty title, no match, or more than one match: ask which goal, write nothing;
 * - abandoning a goal needs its full title, so a partial match asks to confirm;
 * - a title another goal's title contains ("Run" beside "Run a marathon" listed first) would send
 *   the handler to the other goal: ask instead.
 *
 * @module tools/domains/life-planning/goals/goal-match
 */

interface Titled {
  readonly title: string;
}

/** The full title to pass the handler, or the reply that asks which goal. */
export type GoalPick = { readonly title: string } | { readonly ask: string };

const norm = (text: string): string => text.trim().toLowerCase();

function theirGoals(goals: readonly Titled[]): string {
  return goals.length === 0
    ? 'They have no goals yet.'
    : `Their goals: ${goals.map((g) => g.title).join('; ')}.`;
}

/** The one goal `said` names among `goals`, in the handlers' order. */
export function pickGoal(
  goals: readonly Titled[],
  said: string,
  options: { readonly confirmFull?: boolean } = {}
): GoalPick {
  const wanted = norm(said);
  if (!wanted) return { ask: `Not done: which goal? ${theirGoals(goals)}` };
  const exact = goals.filter((g) => norm(g.title) === wanted);
  const partial = goals.filter((g) => norm(g.title).includes(wanted));
  const goal = exact.length === 1 ? exact[0] : partial.length === 1 ? partial[0] : undefined;
  if (!goal && partial.length === 0) {
    return { ask: `Not done: no goal matches "${said}". ${theirGoals(goals)}` };
  }
  if (!goal) {
    const which = partial.map((g) => g.title).join('; ');
    return {
      ask: `Not done: "${said}" matches more than one goal (${which}). Ask them which, then call again with its full title.`,
    };
  }
  if (options.confirmFull && exact.length !== 1) {
    return {
      ask: `Not done: that would abandon "${goal.title}". Check with them that it's the one, then call again with its full title.`,
    };
  }
  const found = goals.find((g) => norm(g.title).includes(norm(goal.title)));
  if (found !== goal) {
    return {
      ask: `Not done: "${goal.title}" can't be told apart from "${found?.title ?? ''}" by name, so I changed nothing.`,
    };
  }
  return { title: goal.title };
}
