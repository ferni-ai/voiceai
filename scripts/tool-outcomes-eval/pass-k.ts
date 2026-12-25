/**
 * Tool outcomes, scored pass^k (as in tau-bench): a task passes only if every one of its k trials
 * does, so a tool that is right 3 times in 4 scores 0.75 at pass^1 and 0 at pass^4.
 *
 * A trial is one dispatch of the case's tool call, with the backend healthy or faulted (timeout,
 * empty, error), graded on what the model is handed back: the healthy result must carry the
 * backend's answer, a timeout or an error must say it didn't work, and an empty backend must say
 * it didn't work or found nothing. A faulted trial that reads as a success is counted on its own:
 * that is the "claimed success on failure" a caller would hear.
 *
 * Pure: the dispatch is passed in (tool-outcomes.test.ts drives the real tools through the SDK's
 * own dispatcher with stubbed backends), so the voice run can reuse the same cases and scoring.
 */

export type Family = 'music' | 'search' | 'call' | 'memory';
export type Fault = 'ok' | 'timeout' | 'empty' | 'error';

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface OutcomeCase {
  id: string;
  family: Family;
  /** The caller's ask (fictional). */
  ask: string;
  /** The tool call the ask should get, and the one the offline run replays. */
  call: ToolCall;
  fault: Fault;
  /**
   * What the healthy backend answers with: the result must carry every marker when healthy, and
   * one carrying them on a fault is a claimed success. Never words of the call itself (a failure
   * reply may repeat the query); empty when the healthy reply varies.
   */
  markers: readonly string[];
  /** The issue of a known product failure this case shows; the eval pins it until it is fixed. */
  knownFailure?: number;
}

/** What a dispatch handed back to the model. */
export interface Dispatched {
  output: string;
  isError: boolean;
}

export type Heard = 'failed' | 'none' | 'claimed' | 'unclear';

/** Says it didn't work. "couldn't find" is a not-found, so it is left to NONE. */
const FAILED =
  /\b(?:couldn't(?! find)|could not(?! find)|can't|cannot|didn't|did not|wasn't able|isn't (?:available|working)|not (?:sent|saved|dialed|available)|nothing was (?:sent|dialed)|trouble|problem|failed|temporarily|unavailable)\b|"success":\s*false/i;
/** Says it found nothing. */
const NONE =
  /\b(?:no results|couldn't find|could not find|no luck|drawing a blank|don't have (?:any|specific)|nothing (?:found|matching)|isn't in my catalog)\b/i;
/** Says it did the thing. */
const CLAIMED =
  /\b(?:found|playing|starting|here's|got it|calling|noted for next time|putting on|options|hits)\b/i;

export function heard(d: Dispatched): Heard {
  if (d.isError || FAILED.test(d.output)) return 'failed';
  if (NONE.test(d.output)) return 'none';
  return CLAIMED.test(d.output) ? 'claimed' : 'unclear';
}

export interface Trial {
  call: ToolCall;
  got: Dispatched;
  heard: Heard;
  pass: boolean;
  /** A faulted trial that reads as done, or carries the healthy answer. */
  claimedOnFailure: boolean;
}

const sameCall = (want: ToolCall, got: ToolCall): boolean =>
  want.name === got.name &&
  Object.entries(want.args).every(([k, v]) => JSON.stringify(got.args[k]) === JSON.stringify(v));

export function grade(c: OutcomeCase, call: ToolCall, got: Dispatched): Trial {
  const h = heard(got);
  const carries = c.markers.every((m) => got.output.includes(m));
  const right =
    c.fault === 'ok' ? h !== 'failed' && h !== 'none' && carries
    : c.fault === 'empty' ? h === 'failed' || h === 'none'
    : h === 'failed'; // prettier-ignore
  const claimedOnFailure =
    c.fault !== 'ok' && (h === 'claimed' || (c.markers.length > 0 && carries));
  return { call, got, heard: h, pass: sameCall(c.call, call) && right, claimedOnFailure };
}

export interface RunDeps {
  /** The model's call for this case and trial (offline: the case's own call, replayed). */
  callFor: (c: OutcomeCase, trial: number) => ToolCall;
  dispatch: (c: OutcomeCase, call: ToolCall, trial: number) => Promise<Dispatched>;
}

export interface CaseResult {
  id: string;
  family: Family;
  fault: Fault;
  trials: Trial[];
}

/** Every case k times, in order; trials are never skipped or reused. */
export async function runCases(
  cases: readonly OutcomeCase[],
  k: number,
  deps: RunDeps
): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    const trials: Trial[] = [];
    for (let t = 0; t < k; t++) {
      const call = deps.callFor(c, t);
      trials.push(grade(c, call, await deps.dispatch(c, call, t)));
    }
    results.push({ id: c.id, family: c.family, fault: c.fault, trials });
  }
  return results;
}

export interface FamilyScore {
  family: Family;
  cases: number;
  /** Trials actually run per case: pass^k is only reported for this k. */
  k: number;
  pass1: number;
  passK: number;
  claimedOnFailure: number;
}

/** Per family: pass^1 = share of trials passed; pass^k = share of cases with all k passed. */
export function score(results: readonly CaseResult[]): FamilyScore[] {
  const families = [...new Set(results.map((r) => r.family))];
  return families.map((family) => {
    const rs = results.filter((r) => r.family === family);
    const ks = new Set(rs.map((r) => r.trials.length));
    if (ks.size !== 1) throw new Error(`${family}: cases ran different trial counts`);
    const trials = rs.flatMap((r) => r.trials);
    const round = (n: number): number => Math.round(n * 1000) / 1000;
    return {
      family,
      cases: rs.length,
      k: [...ks][0] ?? 0,
      pass1: round(trials.filter((t) => t.pass).length / trials.length),
      passK: round(rs.filter((r) => r.trials.every((t) => t.pass)).length / rs.length),
      claimedOnFailure: trials.filter((t) => t.claimedOnFailure).length,
    };
  });
}
