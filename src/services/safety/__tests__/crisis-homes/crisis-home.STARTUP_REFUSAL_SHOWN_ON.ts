import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that let the agent start where a crisis gate cannot run, an owner's explicit
 * opt-out. Nothing on a call reads them, so neither the six readers nor SHOWN_ON see them. This
 * home is open only to a flag whose named rows drive the real startup path, flag off then on, and
 * assert that off the agent refuses to start, the error naming the missing gate and the flag, and
 * that on it starts with a warning; every pipeline the gate runs on starts as before either way;
 * and every pipeline id is classed, so a new one can't skip the refusal.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const STARTUP_REFUSAL_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A realtime model writes its own reply, so llmNode and its crisis reply gate never run (#4706).
  REALTIME_WITHOUT_CRISIS_GATE: [
    {
      file: 'src/config/__tests__/realtime-pipeline-crisis-gate.test.ts',
      rows: [
        'openai-realtime without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out',
        'gemini-native-audio without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out',
        'gemini-live without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out',
        'openai-realtime with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once',
        'gemini-native-audio with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once',
        'gemini-live with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once',
        'the default and the cascade start as before, with no warning, the opt-out on or off',
        'every voice pipeline is classed: runs llmNode, or refused without REALTIME_WITHOUT_CRISIS_GATE',
        'only the factory builds a realtime provider, and checks the crisis gate before it does',
      ],
    },
  ],
  AUDIO_CRISIS_GOVERNOR: [
    {
      file: 'src/config/__tests__/audio-crisis-governor-gate.test.ts',
      rows: [
        'flags default off and REALTIME_WITHOUT_CRISIS_GATE remains off and fail-closed',
        'gemini-native-audio fails closed on startup when AUDIO_CRISIS_GOVERNOR=off',
        'persona-plex fails closed on startup when AUDIO_CRISIS_GOVERNOR=off',
        'native/hybrid S2S providers start ONLY when AUDIO_CRISIS_GOVERNOR=on and health-verified',
      ],
    },
  ],
  HYBRID_NATIVE_AUDIO_PIPELINE: [
    {
      file: 'src/config/__tests__/audio-crisis-governor-gate.test.ts',
      rows: [
        'flags default off and REALTIME_WITHOUT_CRISIS_GATE remains off and fail-closed',
        'HYBRID_NATIVE_AUDIO_PIPELINE=on hard-requires AUDIO_CRISIS_GOVERNOR=on and fails closed otherwise',
        'native/hybrid S2S providers start ONLY when AUDIO_CRISIS_GOVERNOR=on and health-verified',
      ],
    },
  ],
};

export default STARTUP_REFUSAL_SHOWN_ON;
