/**
 * The homes of the crisis-lane flags no never-lower reader drives: one file per home, named
 * crisis-home.<HOME>.ts, exporting the home as <HOME> and as its default. Each file's comment says
 * what admits a flag there. crisis-all-flags-never-lower.test.ts gathers every file in this folder
 * and requires each crisis-lane flag to have exactly one home.
 *
 * One file per home so that two PRs each adding a home never touch the same lines: with every
 * home in one file and named one by one in the census, each new home edited the same five places,
 * and open PRs adding homes in parallel all conflicted there (2026-12-10).
 *
 * A new home is a new file here, with its admission rule as its comment, and nothing else.
 */

/** A test that drives a memory-only flag on a crisis turn: its file, and each of its titles. */
export interface MemoryOnlyRow {
  /** Path from the repo root. */
  readonly file: string;
  /** Titles of it() or test() calls in that file, exactly as written. */
  readonly rows: readonly string[];
}
