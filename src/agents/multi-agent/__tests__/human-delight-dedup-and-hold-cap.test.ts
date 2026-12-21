import { describe, expect, it } from 'vitest';
import { HUMAN_DELIGHT_PRESENCE } from '../../../config/flags/HUMAN_DELIGHT_PRESENCE.js';
import { buildHumanDelightCue } from '../human-delight-engine.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';

describe('HUMAN_DELIGHT_PRESENCE thinkingBeat dedup', () => {
  it('keeps HUMAN_DELIGHT_PRESENCE default off', () => {
    expect(HUMAN_DELIGHT_PRESENCE.default).toBe('off');
  });

  it('skips duplicate thinkingBeat hesitation prompt when LIVING_SONIC_TEXTURE or HUMAN_MICRO_SPEECH_PROSODY is active', () => {
    for (const activeFlag of [
      { LIVING_SONIC_TEXTURE: 'on', HUMAN_DELIGHT_PRESENCE: 'on' },
      { HUMAN_MICRO_SPEECH_PROSODY: 'on', HUMAN_DELIGHT_PRESENCE: 'on' },
    ]) {
      const cue = buildHumanDelightCue({
        personaId: 'ferni',
        mood: 'playful',
        turnIndex: 2,
        transcript: 'My cat knocked water onto my keyboard again.',
        env: activeFlag,
      });
      expect(cue).not.toBeNull();
      expect(cue).toContain('Human delight:');
      expect(cue).toContain('Callback one concrete detail');
      expect(cue).not.toContain('thinking beat');
      expect(cue).not.toContain('hmm,');
      expect(cue).not.toContain('"um,"');

      const celebratoryCue = buildHumanDelightCue({
        personaId: 'maya-santos',
        mood: 'casual',
        turnIndex: 3,
        transcript: 'She said yes on the hike!',
        env: activeFlag,
      });
      expect(celebratoryCue).toContain('Share genuine joy');
      expect(celebratoryCue).not.toContain('thinking beat');
    }

    // Combined LIVING_SONIC_TEXTURE + HUMAN_DELIGHT_PRESENCE keeps word-length elasticity
    // and playful delight quirks while emitting only a single hesitation instruction (from micro-speech).
    const combinedEnv = { LIVING_SONIC_TEXTURE: 'on', HUMAN_DELIGHT_PRESENCE: 'on' };
    const t1 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'Had a wild morning.',
      turnIndex: 1,
      env: combinedEnv,
    });
    const t2 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'My cat knocked my coffee mug onto my keyboard.',
      turnIndex: 2,
      env: combinedEnv,
    });
    const t3 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'She stared right at me while pushing it off the desk.',
      turnIndex: 3,
      env: combinedEnv,
    });

    expect(t1?.cue).toContain('7-11');
    expect(t1?.cue).toContain('Human delight:');
    expect(t2?.cue).toContain('16-24');
    expect(t2?.cue).toContain('Human delight:');
    expect(t2?.cue).toContain('natural spoken hesitation');
    expect(t2?.cue).not.toContain('organic thinking beat');
    expect(t3?.cue).toContain('32-46');
    expect(t3?.cue).not.toContain('organic thinking beat');
  });

  it('preserves standalone thinkingBeat when LIVING_SONIC_TEXTURE and HUMAN_MICRO_SPEECH_PROSODY are off', () => {
    const standalone = buildHumanDelightCue({
      personaId: 'ferni',
      mood: 'playful',
      turnIndex: 2,
      transcript: 'My cat knocked water onto my keyboard again.',
      env: {
        HUMAN_DELIGHT_PRESENCE: 'on',
        LIVING_SONIC_TEXTURE: 'off',
        HUMAN_MICRO_SPEECH_PROSODY: 'off',
      },
    });
    expect(standalone).toContain('Human delight:');
    expect(standalone).toContain('organic thinking beat');
    expect(standalone).toContain('hmm,');

    const turn1 = buildHumanDelightCue({
      personaId: 'ferni',
      mood: 'casual',
      turnIndex: 1,
      transcript: 'Just grabbed some coffee.',
      env: { HUMAN_DELIGHT_PRESENCE: 'on' },
    });
    expect(turn1).toContain('Keep the opening reaction crisp');
    expect(turn1).not.toContain('hmm,');
  });
});
