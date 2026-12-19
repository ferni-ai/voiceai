import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DECISION_ENGINE_CONFIG,
  determineOutreachTone,
  selectOutreachChannel,
} from '../decision/channel-and-tone.js';
import { isGroupOutreachTrigger } from '../decision/group-routing.js';
import { createDefaultUserOutreachState } from '../decision/user-state-helpers.js';
import type { OutreachTrigger } from '../decision-engine-types.js';

function makeTrigger(overrides: Partial<OutreachTrigger> = {}): OutreachTrigger {
  return {
    id: 'trig_1',
    userId: 'user_1',
    type: 'check_in',
    priority: 'medium',
    reason: 'Weekly check-in',
    createdAt: new Date(),
    ...overrides,
  };
}

describe('outreach decision-engine decomposed modules', () => {
  it('selects email for new relationship stage and honors sms for established check-ins', () => {
    const state = createDefaultUserOutreachState('user_1', DEFAULT_DECISION_ENGINE_CONFIG);
    expect(selectOutreachChannel(DEFAULT_DECISION_ENGINE_CONFIG, makeTrigger(), state)).toBe(
      'email'
    );

    const established = { ...state, relationshipStage: 'established' as const };
    expect(selectOutreachChannel(DEFAULT_DECISION_ENGINE_CONFIG, makeTrigger(), established)).toBe(
      'sms'
    );
  });

  it('determines urgent tone for urgent priority and supportive tone for emotional support', () => {
    expect(determineOutreachTone(makeTrigger({ priority: 'urgent', type: 'check_in' }))).toBe(
      'urgent'
    );
    expect(determineOutreachTone(makeTrigger({ type: 'emotional_support' }))).toBe('supportive');
    expect(determineOutreachTone(makeTrigger({ type: 'celebration' }))).toBe('celebratory');
  });

  it('routes team triggers and deep-stage celebrations to group outreach', () => {
    const state = createDefaultUserOutreachState('user_1', DEFAULT_DECISION_ENGINE_CONFIG);
    expect(isGroupOutreachTrigger(makeTrigger({ type: 'team_roundtable' }), state)).toBe(true);
    expect(isGroupOutreachTrigger(makeTrigger({ type: 'celebration' }), state)).toBe(false);

    const deep = { ...state, relationshipStage: 'deep' as const };
    expect(isGroupOutreachTrigger(makeTrigger({ type: 'celebration' }), deep)).toBe(true);
  });

  it('defaults user outreach state to opt-out with configured quiet hours', () => {
    const state = createDefaultUserOutreachState('user_2', DEFAULT_DECISION_ENGINE_CONFIG);
    expect(state.outreachEnabled).toBe(false);
    expect(state.preferences.maxPerDay).toBe(3);
    expect(state.preferences.maxPerWeek).toBe(10);
  });
});
