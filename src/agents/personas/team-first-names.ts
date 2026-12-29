/**
 * The built-in teammates' first names, lower-cased. A reader of Ferni's words that
 * looks for the caller's names and places (move-log.ts, memory-claims.ts) skips these:
 * "Maya can help with that" names a teammate, not someone from the caller's life.
 *
 * @module agents/personas/team-first-names
 */
export const TEAM_FIRST_NAMES: ReadonlySet<string> = new Set([
  'ferni',
  'maya',
  'jordan',
  'alex',
  'peter',
  'nayan',
  'joel',
]);
