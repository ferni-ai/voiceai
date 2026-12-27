/**
 * Behavioral & clip-cache coverage tests for LIVING_BACKCHANNEL_V2 (#6072):
 * - Every persona contextual reaction & breath-valley token exists in backchannelsFor(personaId)
 * - Distinct personas speak in their own cached voices (Peter John 'Interesting', Alex 'Got it',
 *   Nayan 'Indeed', Jordan 'Yes!', Maya 'I hear you')
 * - Maya never emits 'Aw'/'Aww' during neutral logistics; heavy valence emits only soft tokens
 * - Shuffled-bag selection + 90s dedupe replaces linear [0,1,2,3] cycling
 * - Byte-identical flag-off parity
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import type { PerceptionFrameReport } from '../../../speech/turn-taking/index.js';
import { pickContextualBackchannel } from '../../integrations/backchannel-context.js';
import { backchannelsFor } from '../../shared/reaction-clips.js';
import { BreathValleyBackchannelArbiter } from '../breath-valley-backchannel.js';
import {
  attachFrontierV5FrameHub,
  bindBreathValleyClipPlayer,
  commitSessionProsodyTurn,
  feedFrontierV5Frame,
  noteSessionCallerPartial,
} from '../frontier-v5-frame-hub.js';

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

/**
 * The live path: session-gate.ts feeds each Rust frame to the frame hub, and
 * human-assistant-wiring.ts feeds it the caller's transcripts. The hub hands the arbiter the
 * call's valence and holds every breath token while the call has crisis risk.
 */
describe('LIVING_BACKCHANNEL_V2 through the frame hub', () => {
  const V2 = { RUST_BREATH_VALLEY_BACKCHANNEL: 'on', LIVING_BACKCHANNEL_V2: 'on' };
  const FERNI_POOLS = {
    neutral: ['Mm', 'Mhm', 'Mm-hmm', 'Yeah', 'Right'],
    warm: ['Mm', 'Mhm', 'Aw', 'I hear you'],
    heavy: ['Mm', 'Mhm', 'Mm-hmm', 'I hear you'],
  };
  let detach: (() => void) | undefined;

  afterEach(() => {
    detach?.();
    detach = undefined;
    resetCrisisCallRisk();
  });

  function liveHub(sessionId: string, env: Record<string, string>, session: object = {}) {
    const played: string[] = [];
    const cancelClip = vi.fn();
    detach = attachFrontierV5FrameHub({ session, sessionId, personaId: 'ferni', env });
    bindBreathValleyClipPlayer(
      session,
      (token) => {
        played.push(token);
        return true;
      },
      cancelClip
    );
    return { session, played, cancelClip };
  }

  const frame = (silenceMs: number) =>
    ({ ...VALLEY_REPORT, silenceMs, sceneEvent: null }) as unknown as PerceptionFrameReport;

  /** One breath valley: armed at 170 ms of silence, committed 110 ms later. */
  function valley(session: object, at: number): void {
    feedFrontierV5Frame(session, frame(170), 0.3, false, at);
    feedFrontierV5Frame(session, frame(260), 0.3, false, at + 110);
  }

  function valleys(session: object, n: number, from = 20_000): void {
    for (let i = 0; i < n; i++) valley(session, from + i * 10_000);
  }

  const sorted = (tokens: readonly string[]) => [...tokens].sort();

  it('hard news in the last caller turn draws only from the heavy pool', () => {
    const { session, played } = liveHub('v2-heavy', V2);
    commitSessionProsodyTurn(session, 'my dad died last week');
    valleys(session, 4);
    expect(sorted(played)).toEqual(sorted(FERNI_POOLS.heavy));
  });

  it('hard news in the turn still in progress draws from the heavy pool', () => {
    const { session, played } = liveHub('v2-heavy-partial', V2);
    commitSessionProsodyTurn(session, 'so I booked the flight for monday');
    noteSessionCallerPartial(session, 'my grandmother passed away on tuesday');
    valleys(session, 4);
    expect(sorted(played)).toEqual(sorted(FERNI_POOLS.heavy));
  });

  it('a tender turn draws from the warm pool, everyday talk from the neutral one', () => {
    const tender = liveHub('v2-warm', V2);
    commitSessionProsodyTurn(tender.session, 'she gave me a hug and I just teared up');
    valleys(tender.session, 4);
    expect(sorted(tender.played)).toEqual(sorted(FERNI_POOLS.warm));
    detach?.();

    const everyday = liveHub('v2-neutral', V2);
    commitSessionProsodyTurn(everyday.session, 'so I booked the flight for monday');
    valleys(everyday.session, 5);
    expect(sorted(everyday.played)).toEqual(sorted(FERNI_POOLS.neutral));
  });

  it('crisis read: no breath token and no clip cancel over or after the 988 reply', () => {
    const { session, played, cancelClip } = liveHub('v2-crisis', V2);
    commitSessionProsodyTurn(session, 'so I booked the flight for monday');
    noteCrisisRisk('v2-crisis');
    valley(session, 20_000);
    // Ferni gives the 988 line: agent speaking, the caller's mic quiet under it.
    for (let at = 25_000; at < 29_000; at += 20) {
      feedFrontierV5Frame(session, frame(at - 25_000), 0.1, true, at);
    }
    valleys(session, 3, 30_000);
    expect(played).toEqual([]);
    expect(cancelClip).not.toHaveBeenCalled();
  });

  it('crisis read: a token armed before the read never fires, even once the risk clears', () => {
    const { session, played } = liveHub('v2-crisis-armed', V2);
    feedFrontierV5Frame(session, frame(170), 0.3, false, 20_000);
    noteCrisisRisk('v2-crisis-armed');
    feedFrontierV5Frame(session, frame(200), 0.3, false, 20_060);
    resetCrisisCallRisk();
    feedFrontierV5Frame(session, frame(260), 0.3, false, 20_110);
    expect(played).toEqual([]);
  });

  it('a call that has had a hard moment stays heavy past the lookback (HEAVY_CALL_STICKY)', () => {
    const said = (textContent: string) => ({ type: 'message', role: 'user', textContent });
    const everyday = ['so I booked the flight for monday', 'and the hotel too', 'it was fine'];
    const session = { history: { items: ['my dad died last week', ...everyday].map(said) } };
    const { played } = liveHub('v2-sticky', { ...V2, HEAVY_CALL_STICKY: 'on' }, session);
    for (const turn of everyday) commitSessionProsodyTurn(session, turn);
    valleys(session, 4);
    expect(sorted(played)).toEqual(sorted(FERNI_POOLS.heavy));
  });

  it("flag off: the hub plays main's breath-valley tokens in main's order, valence unread", () => {
    const { session, played } = liveHub('v2-off', { RUST_BREATH_VALLEY_BACKCHANNEL: 'on' });
    commitSessionProsodyTurn(session, 'my dad died last week');
    noteSessionCallerPartial(session, 'she gave me a hug and I just teared up');
    valleys(session, 3);
    expect(played).toEqual(['Mm', 'Mhm', 'Yeah']);
  });

  it('flag off: a crisis read still holds the breath valley, armed token included', () => {
    const { session, played, cancelClip } = liveHub('v1-crisis', {
      RUST_BREATH_VALLEY_BACKCHANNEL: 'on',
    });
    feedFrontierV5Frame(session, frame(170), 0.3, false, 20_000);
    noteCrisisRisk('v1-crisis');
    feedFrontierV5Frame(session, frame(260), 0.3, false, 20_110);
    valleys(session, 3, 30_000);
    resetCrisisCallRisk();
    feedFrontierV5Frame(session, frame(260), 0.3, false, 60_000);
    expect(played).toEqual([]);
    expect(cancelClip).not.toHaveBeenCalled();
  });
});
