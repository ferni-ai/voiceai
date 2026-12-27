/**
 * The check on strip-router-store-words.ts's printed output, shared by its emulator test and
 * its unit test: the output never carries the caller's words, a user id or a seeded document
 * id (routing_events/r1, corrections/k1).
 *
 * The output's first line prints the project id, and the emulator test's project id ends in a
 * base-36 timestamp, which itself contains "r1" or "k1" about 1% of the time (#4817). So the
 * project id is taken out before the check, and the check stays on everything else.
 */
const LEAK = /priya|migraine|u-1|u-2|r1|k1/i;

/** The first word, user id or document id in `out` once `project` is taken out, or null. */
export function leakIn(out: string, project: string): string | null {
  return out.split(project).join('<project>').match(LEAK)?.[0] ?? null;
}
