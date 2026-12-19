import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that append an optional cognitive-loop coaching hint inside `styleFor`
 * when per-user cognitive state is preloaded for the call. The six safety readers never run
 * `styleFor`, and the reply never-lower grid runs without preloaded Firestore cognitive state
 * so the hint stays empty on `ordinary`. This home is open only to a flag whose named rows run
 * the real `styleFor` and `frontierTurnHint` paths with flag off (byte-identical) and flag on
 * (hint emitted on ordinary turns and dropped fail-closed on crisisRisk, heavy moment, support
 * hold, careful turn, and minor-care hold, including `minorHeld: true` and `false`).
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
        'wires frontierTurnHint through styleFor with byte-identical off parity and drops on crisis, support, heavy, and minor holds',
      ],
    },
  ],
};

export default FRONTIER_HINT_SHOWN_ON;
