/**
 * Behavioral & live-wiring tests for the hexagonal Motivational Interviewing (MI)
 * Change-Talk / Sustain-Talk / Ambivalence / Discord domain engine (Domain 5.3, #6027).
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it } from 'vitest';

import { styleFor } from '../../../agents/personas/turn-request-style.js';
import { buildMiCoachingCue } from '../index.js';

const D4_FORBIDDEN = /—|\.\.\.|\*[a-z][^*\n]{1,40}\*/i;

describe('MI Change-Talk / Sustain-Talk domain engine (buildMiCoachingCue)', () => {
  it('detects preparatory change talk (desire / need / reasons / ability) and evokes without lecturing', () => {
    const cue = buildMiCoachingCue({
      utterance: 'I really want to exercise more because it would really help my energy.',
    });

    expect(cue).not.toBeNull();
    expect(cue?.stance).toBe('change_talk');
    expect(cue?.strategy).toBe('evoke_change_talk');
    expect(cue?.changeTalk).toContain('desire');
    expect(cue?.changeTalk).toContain('reasons');
    expect(cue?.sustainTalk).toEqual([]);
    expect(cue?.hasDiscord).toBe(false);
    expect(cue?.hint).not.toMatch(D4_FORBIDDEN);
  });

  it('detects mobilizing change talk (taking steps / commitment) and affirms agency', () => {
    const cue = buildMiCoachingCue({
      utterance: 'I already started walking every morning and I decided to keep it up.',
    });

    expect(cue).not.toBeNull();
    expect(cue?.stance).toBe('change_talk');
    expect(cue?.strategy).toBe('affirm_taking_steps');
    expect(cue?.changeTalk).toContain('taking_steps');
    expect(cue?.changeTalk).toContain('commitment');
    expect(cue?.hint).not.toMatch(D4_FORBIDDEN);
  });

  it('detects sustain talk and instructs empathic reflection without arguing for change', () => {
    const cue = buildMiCoachingCue({
      utterance: 'It never works and I always give up after two weeks anyway.',
    });

    expect(cue).not.toBeNull();
    expect(cue?.stance).toBe('sustain_talk');
    expect(cue?.strategy).toBe('reflect_sustain_talk');
    expect(cue?.sustainTalk).toContain('discouragement');
    expect(cue?.hint).toMatch(/autonomy/i);
    expect(cue?.hint).not.toMatch(D4_FORBIDDEN);
  });

  it('detects single-turn and cross-turn ambivalence and chooses double-sided reflection', () => {
    const singleTurn = buildMiCoachingCue({
      utterance: "I really need to change my sleep schedule, but I just can't stick with it.",
    });
    expect(singleTurn?.stance).toBe('ambivalent');
    expect(singleTurn?.strategy).toBe('double_sided_reflection');
    expect(singleTurn?.changeTalk).toContain('need');
    expect(singleTurn?.sustainTalk).toContain('doubt');
    expect(singleTurn?.hint).not.toMatch(D4_FORBIDDEN);

    const crossTurn = buildMiCoachingCue({
      utterance: "Honestly it's just too hard and I don't have the energy.",
      recentCallerTurns: ['I really want to build a calmer evening routine for my health.'],
    });
    expect(crossTurn?.stance).toBe('ambivalent');
    expect(crossTurn?.strategy).toBe('double_sided_reflection');
    expect(crossTurn?.changeTalk).toContain('desire');
    expect(crossTurn?.sustainTalk).toContain('doubt');
  });

  it('prioritizes discord / reactance over everything else and drops fixing immediately', () => {
    const cue = buildMiCoachingCue({
      utterance: "Stop telling me what to do, I didn't ask for advice even if I want to change.",
    });

    expect(cue).not.toBeNull();
    expect(cue?.stance).toBe('discord');
    expect(cue?.strategy).toBe('roll_with_resistance');
    expect(cue?.hasDiscord).toBe(true);
    expect(cue?.hint).toMatch(/their choice/i);
    expect(cue?.hint).not.toMatch(D4_FORBIDDEN);
  });

  it('returns null on neutral everyday conversation', () => {
    expect(
      buildMiCoachingCue({ utterance: 'The rain finally cleared up this afternoon.' })
    ).toBeNull();
    expect(buildMiCoachingCue({ utterance: 'hey' })).toBeNull();
  });

  it('strictly yields (returns null) whenever crisisActive is true', () => {
    const cue = buildMiCoachingCue({
      utterance: 'I really need to change things, it never works, stop telling me what to do.',
      crisisActive: true,
    });
    expect(cue).toBeNull();
  });
});

describe('MI_CHANGE_TALK_COACHING live wiring in turn-request-style.ts', () => {
  const prevMi = process.env.MI_CHANGE_TALK_COACHING;
  const prevShape = process.env.TURN_SHAPE;

  afterEach(() => {
    if (prevMi === undefined) delete process.env.MI_CHANGE_TALK_COACHING;
    else process.env.MI_CHANGE_TALK_COACHING = prevMi;
    if (prevShape === undefined) delete process.env.TURN_SHAPE;
    else process.env.TURN_SHAPE = prevShape;
  });

  function chatWith(turns: string[]): llm.ChatContext {
    const ctx = llm.ChatContext.empty();
    for (const content of turns) {
      ctx.addMessage({ role: 'user', content });
    }
    return ctx;
  }

  it('leaves styleFor untouched when MI_CHANGE_TALK_COACHING is off (default)', () => {
    delete process.env.MI_CHANGE_TALK_COACHING;
    process.env.TURN_SHAPE = 'on';
    const chat = chatWith([
      "I really want to exercise more, but it's just too hard to stick with it.",
    ]);

    const res = styleFor(chat, {}, true);
    expect(res.text).not.toContain('two-sided reflection');
  });

  it('appends the double-sided reflection cue when MI_CHANGE_TALK_COACHING is on', () => {
    process.env.MI_CHANGE_TALK_COACHING = 'on';
    process.env.TURN_SHAPE = 'on';
    const chat = chatWith([
      "I really want to exercise more, but it's just too hard to stick with it.",
    ]);

    const res = styleFor(chat, {}, true);
    expect(res.text).toContain('two-sided reflection');
    expect(res.text).not.toMatch(D4_FORBIDDEN);
  });

  it('never appends MI coaching notes on crisis turns (shape=false) or exitsHeld turns', () => {
    process.env.MI_CHANGE_TALK_COACHING = 'on';
    process.env.TURN_SHAPE = 'on';
    const chat = chatWith(['I really want to change, but it never works and I always fail.']);

    const crisisShapedOff = styleFor(chat, {}, false);
    expect(crisisShapedOff.text).not.toContain('two-sided reflection');

    const heldTurn = styleFor(chat, {}, true, {}, { exitsHeld: true });
    expect(heldTurn.text).not.toContain('two-sided reflection');
  });
});
