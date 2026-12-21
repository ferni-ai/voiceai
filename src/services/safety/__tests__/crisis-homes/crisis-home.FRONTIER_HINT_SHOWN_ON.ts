import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that append an optional cognitive-loop coaching hint inside `styleFor`
 * when per-user cognitive state is preloaded for the call. The six safety readers never run
 * `styleFor`, and the reply never-lower grid runs without preloaded Firestore cognitive state
 * so the hint stays empty on `ordinary`. This home is open only to a flag whose named rows run
 * the real `styleFor` and `frontierTurnHint` paths with flag off (byte-identical) and flag on
 * (hint emitted on ordinary turns and dropped fail-closed on crisisRisk, heavy moment, support
 * hold, careful turn, and minor-care hold, including `minorHeld: true` and `false`). Because the
 * grid cannot see this flag, one row runs the real `gatedReply` with state preloaded on an earlier
 * turn: a crisis-guided request carries no directive and still ends on the guidance with its 988
 * line, also on a call with no session id, where only the unshaped guide request keeps it out. A
 * user with no stored state gets no directive at all.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks that each named file exists and
 * holds each title as an it() or test() call, as for MEMORY_ONLY. What a row asserts is a
 * reviewer's check.
 */
export const FRONTIER_HINT_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  FRONTIER_COGNITIVE_LOOP: [
    {
      file: 'src/api/scheduled-jobs/__tests__/frontier-runtime-wiring.test.ts',
      rows: [
        'returns empty string when FRONTIER_COGNITIVE_LOOP is off, careful, or minor-held',
        'preloads cognitive state non-blockingly on turn 1, emits on turn 2, and caches preload failure',
        'emits no directive for a user with no stored cognitive state, on any turn',
        'a crisis-guided reply through the real gate carries no directive; the guidance with 988 stays last',
        'wires frontierTurnHint through styleFor with byte-identical off parity and drops on crisis, support, heavy, and minor holds',
      ],
    },
  ],
};

export default FRONTIER_HINT_SHOWN_ON;
