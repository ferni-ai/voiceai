import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags in delight, prosody, opening-sound timing, and closed-loop coaching modules
 * that consult the crisis kernel solely to fail closed (suppress levity, micro-disfluency, or
 * coaching directives on a crisis turn) without altering any crisis detector or crisis script.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call.
 */
const DELIGHT_ROW: MemoryOnlyRow = {
  file: 'src/services/safety/__tests__/crisis-delight-and-loop-fail-closed.test.ts',
  rows: [
    'suppresses delight and micro-prosody cues on a crisis line with all four delight/sonic flags on',
  ],
};

export const FAIL_CLOSED_DELIGHT_AND_LOOP: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  HUMAN_DELIGHT_PRESENCE: [DELIGHT_ROW],
  HUMAN_MICRO_SPEECH_PROSODY: [DELIGHT_ROW],
  LIVING_SONIC_TEXTURE: [DELIGHT_ROW],
  SONIC_MICRO_DISFLUENCY: [DELIGHT_ROW],
  SENTIENT_CLOSED_LOOP_ENGINE: [
    {
      file: 'src/services/safety/__tests__/crisis-delight-and-loop-fail-closed.test.ts',
      rows: [
        'holds sentient closed-loop directives when safetyHold is active with SENTIENT_CLOSED_LOOP_ENGINE on',
      ],
    },
  ],
  PREEMPTIVE_SUBSECOND_BRIDGE: [
    {
      file: 'src/services/safety/__tests__/crisis-delight-and-loop-fail-closed.test.ts',
      rows: [
        'keeps crisis detection unchanged and bounds early opening wait with PREEMPTIVE_SUBSECOND_BRIDGE on',
      ],
    },
  ],
};

export default FAIL_CLOSED_DELIGHT_AND_LOOP;
