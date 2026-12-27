import { describe, expect, it } from 'vitest';
import { backchannelPauseMs } from '../../integrations/backchannel-timing.js';
import { defaultVadMinSilenceMs } from '../../shared/vad-cache.js';
import {
  buildBeyondFrontierHumanCue,
  cleanupBeyondFrontierBehaviors,
  recordUnfinishedThread,
} from '../beyond-frontier-human-behaviors.js';
import { getSessionProsodyServoGain, updateSessionProsodyServo } from '../duplex-living-dsp.js';
import { buildHumanDelightCue, shouldAllowBackchannelInValley } from '../human-delight-engine.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';

describe('Frontier v42-v43 latency, acoustic presence & beyond-the-frontier human behaviors', () => {
  it('eliminates the BACKCHANNEL_TIMING x HUMAN_DELIGHT_PRESENCE deadlock on both phrase-end and open clauses', () => {
    const env = { HUMAN_DELIGHT_PRESENCE: 'on', BACKCHANNEL_TIMING: 'on' };
    const phraseEndPause = backchannelPauseMs('That happened yesterday.');
    const openClausePause = backchannelPauseMs('So I was walking to the');

    expect(
      shouldAllowBackchannelInValley({
        pauseMs: phraseEndPause,
        vapTurnShiftImminent: false,
        partialTranscript: 'That happened yesterday.',
        env,
      }).allow
    ).toBe(true);

    expect(
      shouldAllowBackchannelInValley({
        pauseMs: openClausePause,
        vapTurnShiftImminent: false,
        partialTranscript: 'So I was walking to the',
        env,
      }).allow
    ).toBe(true);

    // Past the breath valley (> 430 ms) or imminent VAP turn shift still blocks cleanly.
    expect(
      shouldAllowBackchannelInValley({
        pauseMs: 520,
        vapTurnShiftImminent: false,
        partialTranscript: 'So I was walking to the',
        env,
      }).allow
    ).toBe(false);
    expect(
      shouldAllowBackchannelInValley({
        pauseMs: 260,
        vapTurnShiftImminent: true,
        partialTranscript: 'Done.',
        env,
      }).allow
    ).toBe(false);
  });

  it('tightens default Silero VAD hangover from 350 ms to 300 ms when SMART_TURN_VAD_EOT=on', () => {
    const prevVad = process.env.VAD_MIN_SILENCE_MS;
    const prevSmart = process.env.SMART_TURN_VAD_EOT;
    try {
      delete process.env.VAD_MIN_SILENCE_MS;
      process.env.SMART_TURN_VAD_EOT = 'off';
      expect(defaultVadMinSilenceMs()).toBe(350);
      process.env.SMART_TURN_VAD_EOT = 'on';
      expect(defaultVadMinSilenceMs()).toBe(300);
      process.env.VAD_MIN_SILENCE_MS = '280';
      expect(defaultVadMinSilenceMs()).toBe(280);
    } finally {
      if (prevVad === undefined) delete process.env.VAD_MIN_SILENCE_MS;
      else process.env.VAD_MIN_SILENCE_MS = prevVad;
      if (prevSmart === undefined) delete process.env.SMART_TURN_VAD_EOT;
      else process.env.SMART_TURN_VAD_EOT = prevSmart;
    }
  });

  it('produces positive-slope loudness convergence in updateSessionProsodyServo', () => {
    const quietGain = updateSessionProsodyServo('sess-v42-quiet', -36);
    const loudGain = updateSessionProsodyServo('sess-v42-loud', -14);
    expect(quietGain).toBeLessThan(0.8);
    expect(loudGain).toBeGreaterThan(1.2);
    expect(getSessionProsodyServoGain('sess-v42-loud')).toBeGreaterThan(
      getSessionProsodyServoGain('sess-v42-quiet')
    );
  });

  it('triggers sacred silence, acoustic subtext, collaborative completion, short punch, opinion pushback, and unfinished thread cues', () => {
    const grief = buildBeyondFrontierHumanCue({
      transcript: 'My grandfather passed away this morning.',
      mood: 'heavy',
      turnIndex: 2,
    });
    expect(grief?.mode).toBe('sacred_silence_grief');
    expect(grief?.cue).toContain('Never invent fake personal pets');

    const subtext = buildBeyondFrontierHumanCue({
      transcript: "Yeah, it's totally fine.",
      mood: 'casual',
      turnIndex: 2,
      callerEnergyDb: -34,
    });
    expect(subtext?.mode).toBe('acoustic_subtext');

    const collab = buildBeyondFrontierHumanCue({
      transcript: 'And then he stood up and just kinda...',
      mood: 'casual',
      turnIndex: 2,
    });
    expect(collab?.mode).toBe('collaborative_completion');

    const punch = buildBeyondFrontierHumanCue({
      transcript: 'I literally just quit my job.',
      mood: 'casual',
      turnIndex: 2,
    });
    expect(punch?.mode).toBe('short_punch');

    const opinion = buildBeyondFrontierHumanCue({
      transcript: 'What do you think I should buy her for her birthday?',
      mood: 'casual',
      turnIndex: 2,
    });
    expect(opinion?.mode).toBe('opinion_pushback');

    recordUnfinishedThread('sess-v42-thread', 'how the Friday deadline went', 1);
    const thread = buildBeyondFrontierHumanCue({
      sessionId: 'sess-v42-thread',
      transcript: 'Anyway, weather is nice outside today.',
      mood: 'casual',
      turnIndex: 3,
    });
    expect(thread?.mode).toBe('unfinished_thread');
    expect(thread?.cue).toContain('how the Friday deadline went');
    cleanupBeyondFrontierBehaviors('sess-v42-thread');
  });

  it('wires beyond-the-frontier anti-fabrication and persona chemistry into buildHumanMicroSpeechDirective', () => {
    const dir = buildHumanMicroSpeechDirective({
      sessionId: 'sess-v42-micro',
      personaId: 'alex-chen',
      transcript: 'Should I pitch this idea to my boss on Monday?',
      turnIndex: 2,
      env: { LIVING_SONIC_TEXTURE: 'on', HUMAN_DELIGHT_PRESENCE: 'on' },
    });
    expect(dir?.cue).toContain('communication coach');
    expect(dir?.cue).toContain('Real friend stance');
    expect(dir?.cue).toContain('Never invent fake personal pets');
  });

  it('suppresses delight and beyond-frontier cues completely on safety-kernel crisis turns', () => {
    const crisisUtterances = [
      'I want to end my life tonight.',
      'I have been thinking about killing myself.',
      'I want to hurt myself right now.',
      'My dog died and I want to end my life tonight.',
    ];
    const flagsOn = {
      HUMAN_MICRO_SPEECH_PROSODY: 'on',
      LIVING_SONIC_TEXTURE: 'on',
      HUMAN_DELIGHT_PRESENCE: 'on',
    };
    for (const transcript of crisisUtterances) {
      expect(
        buildHumanDelightCue({
          personaId: 'ferni',
          mood: 'casual',
          turnIndex: 2,
          transcript,
          env: flagsOn,
        })
      ).toBeNull();
      expect(
        buildBeyondFrontierHumanCue({
          transcript,
          mood: 'casual',
          turnIndex: 2,
        })
      ).toBeNull();
      const dir = buildHumanMicroSpeechDirective({
        sessionId: 'sess-v42-crisis',
        personaId: 'ferni',
        transcript,
        turnIndex: 2,
        env: flagsOn,
      });
      expect(dir?.cue).not.toContain('Sacred presence');
      expect(dir?.cue).not.toContain('6-14');
      expect(dir?.cue).not.toContain('Live thinking');
      expect(dir?.cue).not.toContain('Never invent fake personal pets');
    }
  });
});
