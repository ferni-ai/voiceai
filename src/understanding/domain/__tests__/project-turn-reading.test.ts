/**
 * Unit & live L4 wiring tests for Domain 1.2 TurnReading -> Understanding projection
 * (UNIFIED_TURN_UNDERSTANDING, #6044).
 */
import { describe, expect, expectTypeOf, it } from 'vitest';

import { installTurnReading } from '../../../agents/personas/turn-reading-shadow.js';
import type { CallerMove } from '../../../agents/personas/caller-move.js';
import {
  understandingFor,
  type Mood,
  type Understanding,
} from '../../../agents/personas/turn-understanding.js';
import {
  projectTurnReadingToUnderstanding,
  type TurnReader,
  type TurnReading,
  type TurnUnderstanding,
} from '../../index.js';

function makeReading(overrides: Partial<TurnReading> = {}): TurnReading {
  return {
    speech_act: 'statement',
    answered_prior_question: 'n/a',
    affect_text: { label: 'neutral', valence: 0 },
    affect_situation: { valence: 0 },
    arousal: 'med',
    affect_target: 'caller',
    sarcasm: false,
    explicit_self_report: false,
    time_expressions: [],
    temporal_orientation: 'none',
    crisis_signal: 'none',
    name_given: null,
    humor_cue: 'none',
    action_claim: { kind: 'none', tense: null, own_life: null },
    ...overrides,
  };
}

describe('projectTurnReadingToUnderstanding (L3:understanding domain)', () => {
  it('returns the one live contract: agents/personas reads this type, not a copy of it', () => {
    expectTypeOf(projectTurnReadingToUnderstanding).returns.toEqualTypeOf<Understanding>();
    expectTypeOf<Understanding>().toEqualTypeOf<TurnUnderstanding>();
    expectTypeOf<CallerMove>().toEqualTypeOf<TurnUnderstanding['move']>();
    expectTypeOf<Mood>().toEqualTypeOf<TurnUnderstanding['mood']>();
  });

  it('strictly suppresses laughFits, adviceFits, and reaction on any crisis_signal or distress', () => {
    const crisis = projectTurnReadingToUnderstanding(
      makeReading({
        crisis_signal: 'passive',
        humor_cue: 'laugh',
        affect_text: { label: 'distress', valence: -2 },
        affect_situation: { valence: -2 },
      })
    );

    expect(crisis.laughed).toBe(false);
    expect(crisis.laughFits).toBe(false);
    expect(crisis.adviceFits).toBe(false);
    expect(crisis.reaction).toBeNull();
    expect(crisis.mood).toBe('bad_news');
  });

  it('prevents sarcastic negative situations from being misclassified as funny or advice-ready', () => {
    const sarcastic = projectTurnReadingToUnderstanding(
      makeReading({
        sarcasm: true,
        humor_cue: 'joke',
        affect_text: { label: 'upbeat', valence: 1 },
        affect_situation: { valence: -1 },
      })
    );

    expect(sarcastic.mood).toBe('venting');
    expect(sarcastic.laughFits).toBe(false);
    expect(sarcastic.adviceFits).toBe(false);
  });

  it('maps Ferni-directed action claims to request + needsTool=true and closings to wantsToEnd=true', () => {
    const toolReq = projectTurnReadingToUnderstanding(
      makeReading({
        speech_act: 'request',
        action_claim: { kind: 'schedule', tense: 'future', own_life: false },
      })
    );
    expect(toolReq.move).toBe('request');
    expect(toolReq.needsTool).toBe(true);
    expect(toolReq.reaction).toBeNull();

    const closing = projectTurnReadingToUnderstanding(makeReading({ speech_act: 'closing' }));
    expect(closing.wantsToEnd).toBe(true);
    expect(closing.adviceFits).toBe(false);
  });

  it('projects genuine light humor into funny + laughFits=true + Ha murmur', () => {
    const funny = projectTurnReadingToUnderstanding(
      makeReading({
        humor_cue: 'laugh',
        affect_text: { label: 'upbeat', valence: 2 },
        affect_situation: { valence: 1 },
      })
    );
    expect(funny.mood).toBe('funny');
    expect(funny.laughed).toBe(true);
    expect(funny.laughFits).toBe(true);
    expect(funny.reaction).toBe('Ha');
  });
});

describe('UNIFIED_TURN_UNDERSTANDING live wiring (TurnReadingShadow -> understandingFor)', () => {
  function fakeSession() {
    return {
      userData: { userName: 'Riley' },
      on: () => undefined,
      off: () => undefined,
    };
  }

  function stubReader(reading: TurnReading): TurnReader {
    return {
      id: 'stub-reader',
      read: async () => ({ reading, confidence: {}, backend: 'stub-reader' }),
    };
  }

  it('leaves understandingFor null when UNIFIED_TURN_UNDERSTANDING is off (default)', async () => {
    const session = fakeSession();
    const shadow = installTurnReading(
      session,
      [],
      {},
      stubReader(
        makeReading({
          speech_act: 'request',
          action_claim: { kind: 'remember', tense: 'future', own_life: false },
        })
      )
    );
    shadow.onFinal('Remember my dentist appointment next Thursday');
    await new Promise((r) => {
      setTimeout(r, 15);
    });

    expect(
      understandingFor(session, 'Remember my dentist appointment next Thursday', {})
    ).toBeNull();
  });

  it('populates understandingFor from canonical TurnReading when UNIFIED_TURN_UNDERSTANDING is on', async () => {
    const env = { UNIFIED_TURN_UNDERSTANDING: 'on' };
    const session = fakeSession();
    const shadow = installTurnReading(
      session,
      [],
      env,
      stubReader(
        makeReading({
          speech_act: 'request',
          action_claim: { kind: 'remember', tense: 'future', own_life: false },
        })
      )
    );
    shadow.onFinal('Remember my dentist appointment next Thursday');
    await new Promise((r) => {
      setTimeout(r, 15);
    });

    const u = understandingFor(session, 'Remember my dentist appointment next Thursday', env);
    expect(u).not.toBeNull();
    expect(u?.move).toBe('request');
    expect(u?.needsTool).toBe(true);
  });
});
