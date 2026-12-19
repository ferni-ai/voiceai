import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that append an optional live voice-fusion note inside `friendNotes`
 * (alliance micro-rupture repair, canonical `voice-mismatch` cue, or high-stakes epistemic
 * friction). The six safety readers never run `friendNotes`, and the reply never-lower grid
 * runs short neutral turns without prosody/high-stakes conviction so `ordinary` is unchanged.
 * This home is open only to a flag whose named rows run the real `friendNotes` path with flag
 * off (byte-identical) and flag on (note emitted on ordinary rupture/masking/epistemic turns
 * and dropped fail-closed on crisis, call-level crisisRisk, heavy moment, support hold, and
 * minor hold).
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks that each named file exists and
 * holds each title as an it() or test() call, as for MEMORY_ONLY. What a row asserts is a
 * reviewer's check.
 */
export const FRONTIER_VOICE_FUSION_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  FRONTIER_LIVE_VOICE_FUSION: [
    {
      file: 'src/agents/personas/__tests__/live-voice-fusion.test.ts',
      rows: [
        'is byte-identical when FRONTIER_LIVE_VOICE_FUSION is off',
        'surfaces live alliance micro-rupture repair on real chatCtx + voiceEmotion with zero synthetic fields',
        'triggers withdrawal rupture on 3-word curt shutdown even without voiceEmotion',
        'does not trigger withdrawal rupture on a warm close with positive vocal valence',
        'delegates live voice/text masking to canonical voice-mismatch.ts with stress pacing cue',
        'surfaces calibrated epistemic friction on high-stakes unhedged certainty',
        'fails closed on crisis, crisisRisk, heavy moment, support hold, and minor hold',
      ],
    },
  ],
};

export default FRONTIER_VOICE_FUSION_SHOWN_ON;
