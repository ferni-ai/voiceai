import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags in delight, prosody, backchannel, opening-sound timing, and closed-loop
 * coaching modules that consult the crisis kernel solely to fail closed (suppress levity,
 * micro-disfluency, breath-valley tokens, or coaching directives on a crisis turn) without
 * altering any crisis detector or crisis script.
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
  // The thinking-trap challenge note (calibrated-challenge.ts) reads crisis state only to stay
  // quiet: a crisis-guided reply, risk on the call, a reply the gate isn't holding, or a trap
  // turn without a finished calm read. It adds no line to a crisis reply and reads no detector.
  CALIBRATED_CHALLENGE: [
    {
      file: 'src/agents/personas/__tests__/calibrated-challenge.test.ts',
      rows: [
        'is off without the flag, a session, a held reply, on a crisis-guided reply, or with risk',
        'stays quiet with no read of the trap turn, a read in flight, or a failed read',
        'stays quiet on a call where a crisis pattern was noted',
      ],
    },
  ],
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
        'suppresses and cuts early opening sound on crisis turns with PREEMPTIVE_SUBSECOND_BRIDGE on',
      ],
    },
  ],
  // Picks the breath-valley token's pool by the call's valence; the frame hub holds every token
  // while the call has crisis risk, armed tokens included.
  LIVING_BACKCHANNEL_V2: [
    {
      file: 'src/agents/multi-agent/__tests__/living-backchannel-v2.test.ts',
      rows: [
        'crisis read: no breath token and no clip cancel over or after the 988 reply',
        'crisis read: a token armed before the read never fires, even once the risk clears',
      ],
    },
  ],
  // The good-news callback (good-news-callback.ts) is an after-call task that reads crisis state
  // only to keep nothing: risk on the call, a read in flight, or an unreadable risk read. It never
  // changes a reply and reads no detector.
  GOOD_NEWS_CALLBACK: [
    {
      file: 'src/agents/__tests__/good-news-callback.test.ts',
      rows: [
        "reads the call's own crisis state: risk noted or a read still in flight keeps nothing",
      ],
    },
  ],
};

export default FAIL_CLOSED_DELIGHT_AND_LOOP;
