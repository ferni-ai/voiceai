/**
 * Behavioral & clip-cache coverage tests for LIVING_BACKCHANNEL_V2 (#6072):
 * - Every persona contextual reaction & breath-valley token exists in backchannelsFor(personaId)
 * - Distinct personas speak in their own cached voices (Peter John 'Interesting', Alex 'Got it',
 *   Nayan 'Indeed', Jordan 'Yes!', Maya 'I hear you')
 * - Maya never emits 'Aw'/'Aww' during neutral logistics; heavy valence emits only soft tokens
 * - Shuffled-bag selection + 90s dedupe replaces linear [0,1,2,3] cycling
 * - Byte-identical flag-off parity
 */
import { describe, expect, it } from 'vitest';
import { pickContextualBackchannel } from '../../integrations/backchannel-context.js';
import { backchannelsFor } from '../../shared/reaction-clips.js';
import { BreathValleyBackchannelArbiter } from '../breath-valley-backchannel.js';

const PERSONAS = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
] as const;

const CATEGORY_SAMPLES = [
  'my grandmother passed away on tuesday',
  'I honestly started crying',
  'and suddenly the lights went out',
  'that was hilarious',
  'I mean, it makes sense to do it that way',
  'we drove to the coast, and then we stopped',
] as const;

const VALLEY_REPORT = {
  silenceMs: 160,
  voicedMs: 2000,
  energyTrendDbPerS: -4,
  hasTrailingInhale: true,
  isDoubleTalk: false,
};

function fireOnce(
  arbiter: BreathValleyBackchannelArbiter,
  nowMs: number,
  valence?: 'neutral' | 'warm' | 'heavy'
): string | null {
  arbiter.observeFrame({ report: VALLEY_REPORT, nowMs, agentSpeaking: false, valence });
  const commit = arbiter.observeFrame({
    report: VALLEY_REPORT,
    nowMs: nowMs + 50,
    agentSpeaking: false,
    valence,
  });
  return commit.action === 'fire' ? commit.token : null;
}

describe('LIVING_BACKCHANNEL_V2 contextual reactions', () => {
  it('every emitted persona contextual phrase is pre-rendered in backchannelsFor(personaId)', () => {
    for (const personaId of PERSONAS) {
      const cached = new Set(backchannelsFor(personaId));
      for (const sample of CATEGORY_SAMPLES) {
        for (let r = 0; r < 1; r += 0.1) {
          const phrase = pickContextualBackchannel(sample, false, null, () => r, personaId, {
            LIVING_BACKCHANNEL_V2: 'on',
          });
          if (phrase !== null) {
            expect(cached.has(phrase), `${personaId} missing cached clip "${phrase}"`).toBe(true);
          }
        }
      }
    }
  });

  it('gives distinct personas distinct contextual reactions when flag is on, and legacy when off', () => {
    const first = () => 0;
    const offAlex = pickContextualBackchannel(
      'I mean, it makes sense to do it that way',
      false,
      null,
      first,
      'alex-chen',
      { LIVING_BACKCHANNEL_V2: 'off' }
    );
    expect(offAlex).toBe('Yeah');

    const onAlex = pickContextualBackchannel(
      'I mean, it makes sense to do it that way',
      false,
      null,
      first,
      'alex-chen',
      { LIVING_BACKCHANNEL_V2: 'on' }
    );
    const onNayan = pickContextualBackchannel(
      'I mean, it makes sense to do it that way',
      false,
      null,
      first,
      'nayan-patel',
      { LIVING_BACKCHANNEL_V2: 'on' }
    );
    const onJordan = pickContextualBackchannel(
      'I mean, it makes sense to do it that way',
      false,
      null,
      first,
      'jordan-taylor',
      { LIVING_BACKCHANNEL_V2: 'on' }
    );
    expect(onAlex).toBe('Got it');
    expect(onNayan).toBe('Indeed');
    expect(onJordan).toBe('Yes!');
  });

  it('keeps emotional moments strictly soft even with persona extras enabled', () => {
    const pick = pickContextualBackchannel(
      'my grandmother passed away on tuesday',
      true,
      null,
      () => 0,
      'maya-santos',
      { LIVING_BACKCHANNEL_V2: 'on' }
    );
    expect(pick).toBe('I hear you');

    const noFunny = pickContextualBackchannel(
      'that was hilarious',
      true,
      null,
      () => 0,
      'jordan-taylor',
      { LIVING_BACKCHANNEL_V2: 'on' }
    );
    expect(noFunny).toBeNull();
  });
});

describe('LIVING_BACKCHANNEL_V2 breath-valley arbiter', () => {
  it('every emitted V2 breath-valley token across all personas and valences is pre-rendered in backchannelsFor(personaId)', () => {
    for (const personaId of PERSONAS) {
      const cached = new Set(backchannelsFor(personaId));
      for (const valence of ['neutral', 'warm', 'heavy'] as const) {
        const arbiter = new BreathValleyBackchannelArbiter(personaId, {
          env: { LIVING_BACKCHANNEL_V2: 'on' },
          rng: () => 0.25,
        });
        let nowMs = 10_000;
        for (let i = 0; i < 6; i++) {
          const tok = fireOnce(arbiter, nowMs, valence);
          if (tok !== null) {
            expect(cached.has(tok), `${personaId}:${valence} missing cached clip "${tok}"`).toBe(
              true
            );
          }
          nowMs += 10_000;
        }
      }
    }
  });

  it('Maya never emits Aw/Aww on neutral logistics, and heavy valence emits only soft empathetic clips', () => {
    const mayaNeutral = new BreathValleyBackchannelArbiter('maya-santos', {
      env: { LIVING_BACKCHANNEL_V2: 'on' },
      rng: () => 0.3,
    });
    let t = 10_000;
    const neutralTokens: string[] = [];
    for (let i = 0; i < 5; i++) {
      const tok = fireOnce(mayaNeutral, t, 'neutral');
      if (tok) neutralTokens.push(tok);
      t += 10_000;
    }
    expect(neutralTokens).toHaveLength(5);
    expect(neutralTokens).not.toContain('Aw');
    expect(neutralTokens).not.toContain('Aww');

    const heavyArbiter = new BreathValleyBackchannelArbiter('jordan-taylor', {
      env: { LIVING_BACKCHANNEL_V2: 'on' },
      rng: () => 0.2,
    });
    const heavyTokens = [
      fireOnce(heavyArbiter, 10_000, 'heavy'),
      fireOnce(heavyArbiter, 20_000, 'heavy'),
      fireOnce(heavyArbiter, 30_000, 'heavy'),
    ];
    for (const tok of heavyTokens) {
      expect(['Mm', 'Mhm', 'Mm-hmm']).toContain(tok);
    }
  });

  it('enforces 90s dedupe and shuffled order instead of linear [0,1,2,3] cycling', () => {
    const arbiter = new BreathValleyBackchannelArbiter('alex-chen', {
      env: { LIVING_BACKCHANNEL_V2: 'on' },
      rng: () => 0.1,
    });
    const seen: string[] = [];
    let t = 10_000;
    for (let i = 0; i < 5; i++) {
      const tok = fireOnce(arbiter, t, 'neutral');
      expect(tok).toBeTruthy();
      seen.push(tok!);
      t += 10_000;
    }
    expect(new Set(seen).size).toBe(5);
    // 50s elapsed (< 90s dedupe window): all 5 tokens are still recent -> returns null
    expect(fireOnce(arbiter, t, 'neutral')).toBeNull();
    // After 95s from first token: fresh again and never repeats the last token back-to-back
    const afterWindow = fireOnce(arbiter, 105_000, 'neutral');
    expect(afterWindow).toBeTruthy();
    expect(afterWindow).not.toBe(seen[4]);
  });
});
