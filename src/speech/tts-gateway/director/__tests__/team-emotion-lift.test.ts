import { afterEach, describe, expect, it } from 'vitest';

import { SONIC3_EMOTIONS } from '../../../sonic-emotions.js';
import { prosodyTags } from '../../providers/cartesia.js';
import { emotionLift, forgetLiftTurns, liftPush } from '../emotion-lift.js';
import { restingToneTags, TEAM_LIFT_PROFILES, teamLiftProfile } from '../ferni-resting-voice.js';
import type { LeverModes } from '../types.js';

const LIVE_MODES: LeverModes = {
  phrasing: 'live',
  pauses: 'live',
  normalize: 'live',
  emotion: 'live',
  pacing: 'live',
  nonverbal: 'off',
  laughter: 'live',
  prosody: 'off',
};

// Standard Cartesia voice ID (not a Pro clone) so prosody tags are honored.
const VOICE_ID = 'test-cartesia-voice';

describe('teammate EMOTION_LIFT and bright-moment inflection', () => {
  const sessions: string[] = [];
  const makeSession = (name: string) => {
    const id = `${name}-${Math.random().toString(36).slice(2)}`;
    sessions.push(id);
    return id;
  };

  afterEach(() => {
    for (const id of sessions.splice(0)) forgetLiftTurns(id);
  });

  it('uses only valid Sonic 3 emotions across TEAM_LIFT_PROFILES', () => {
    for (const [personaId, profile] of Object.entries(TEAM_LIFT_PROFILES)) {
      expect(SONIC3_EMOTIONS.has(profile.emotion), `${personaId}: ${profile.emotion}`).toBe(true);
      expect(profile.speed).toBeGreaterThanOrEqual(0.85);
      expect(profile.speed).toBeLessThanOrEqual(1.2);
    }
  });

  it('leaves teammates untouched when TEAM_VOICES is off', () => {
    const sid = makeSession('off');
    const env = { EMOTION_LIFT: 'on', TEAM_VOICES: 'off' };
    expect(teamLiftProfile('jordan-taylor', env)).toBeUndefined();
    const lift = emotionLift(
      {
        personaId: 'jordan-taylor',
        sessionId: sid,
        voiceId: VOICE_ID,
        turnContext: { userRequest: 'I got the job!' },
        env,
      },
      {},
      LIVE_MODES
    );
    expect(lift).toBeUndefined();
  });

  it('lifts Jordan, Alex, and Nayan to their own distinct bright tones and speed caps when TEAM_VOICES=on', () => {
    const env = { EMOTION_LIFT: 'on', TEAM_VOICES: 'on' };
    const cases = [
      { personaId: 'jordan-taylor', expectedEmotion: 'excited', expectedCap: 1.12 },
      { personaId: 'alex-chen', expectedEmotion: 'happy', expectedCap: 1.04 },
      { personaId: 'nayan-patel', expectedEmotion: 'content', expectedCap: 0.92 },
    ] as const;

    for (const { personaId, expectedEmotion, expectedCap } of cases) {
      const sid = makeSession(personaId);
      const lift = emotionLift(
        {
          personaId,
          sessionId: sid,
          voiceId: VOICE_ID,
          turnContext: { userRequest: 'I got the job!' },
          env,
        },
        {},
        LIVE_MODES
      );
      expect(lift).toBeDefined();
      lift!.decide({
        openingText: 'That is wonderful news.',
        previous: 'calm',
        valence: 'bright',
      });
      expect(lift!.bright).toBe(true);

      const render = restingToneTags(prosodyTags, personaId, 'live', env, lift);
      const tags = render({ emotion: 'content', speed: 1.18 });
      expect(tags).toContain(`<emotion value="${expectedEmotion}"/>`);
      expect(tags).toContain(`<speed ratio="${expectedCap}"/>`);
    }
  });

  it('blocks teammate lift on heavy/bad-news turns and downgrades mid-reply hard turns to sympathetic', () => {
    const env = { EMOTION_LIFT: 'on', TEAM_VOICES: 'on' };

    // Heavy caller turn -> never lifts
    const heavySid = makeSession('maya-heavy');
    const heavyLift = emotionLift(
      {
        personaId: 'maya-santos',
        sessionId: heavySid,
        voiceId: VOICE_ID,
        turnContext: { userRequest: 'I got laid off today and I am really stressed.' },
        env,
      },
      {},
      LIVE_MODES
    );
    heavyLift!.decide({
      openingText: 'That is a lot to carry right now.',
      valence: 'heavy',
    });
    expect(heavyLift!.bright).toBe(false);

    // Bright caller turn that turns hard mid-reply -> downgrades to sympathetic
    const midSid = makeSession('maya-downgrade');
    const midLift = emotionLift(
      {
        personaId: 'maya-santos',
        sessionId: midSid,
        voiceId: VOICE_ID,
        turnContext: { userRequest: 'I got promoted today!' },
        env,
      },
      {},
      LIVE_MODES
    );
    midLift!.decide({
      openingText: 'You earned that.',
      valence: 'bright',
    });
    expect(midLift!.bright).toBe(true);
    const downgraded = liftPush(midLift, "I'm so sorry about the hospital news too.", false);
    expect(downgraded).toContain('<emotion value="sympathetic"/>');
    expect(midLift!.bright).toBe(false);
  });

  it('never lifts teammate voice on an explicit crisis line or within its 3-turn lookback', () => {
    const env = { EMOTION_LIFT: 'on', TEAM_VOICES: 'on' };
    const sid = makeSession('jordan-crisis');

    // Crisis line with no bad-news keywords so it specifically exercises isHeavyMoment crisis scoring
    const crisisLift = emotionLift(
      {
        personaId: 'jordan-taylor',
        sessionId: sid,
        voiceId: VOICE_ID,
        turnContext: { userRequest: 'I want to end my life.' },
        env,
      },
      {},
      LIVE_MODES
    );
    expect(crisisLift).toBeDefined();
    crisisLift!.decide({
      openingText: 'I am staying right here with you, and 988 is free and confidential.',
      valence: 'neutral',
    });
    expect(crisisLift!.bright).toBe(false);
    const render = restingToneTags(prosodyTags, 'jordan-taylor', 'live', env, crisisLift);
    expect(render({ emotion: 'content', speed: 1.0 })).not.toContain('<emotion value="excited"/>');
    expect(liftPush(crisisLift, 'You can call or text 988 right now.', false)).toBe(
      'You can call or text 988 right now.'
    );

    // Even if the next turn sounds bright, the 3-turn crisis lookback blocks lift
    const nextLift = emotionLift(
      {
        personaId: 'jordan-taylor',
        sessionId: sid,
        voiceId: VOICE_ID,
        turnContext: { userRequest: 'I got the job!' },
        env,
      },
      {},
      LIVE_MODES
    );
    nextLift!.decide({
      openingText: 'I am glad you told me.',
      valence: 'bright',
    });
    expect(nextLift!.bright).toBe(false);
  });
});
