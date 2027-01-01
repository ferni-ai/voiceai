/**
 * The MI coaching note (#6027): read with therapeutic-frameworks' one pattern set, and its
 * wiring into the turn style (MI_CHANGE_TALK_COACHING).
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it } from 'vitest';

import { styleFor } from '../../../agents/personas/turn-request-style.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../safety/crisis-call-risk.js';
import { buildMiCoachingCue } from '../index.js';

const D4_FORBIDDEN = /—|\.\.\.|\*[a-z][^*\n]{1,40}\*/i;
const SUSTAIN_HINT = 'affirm their autonomy';

describe('buildMiCoachingCue', () => {
  it('evokes on change talk that is desire or reasons', () => {
    const cue = buildMiCoachingCue({ utterance: 'I really want to exercise more for my health.' });
    expect(cue?.stance).toBe('change_talk');
    expect(cue?.strategy).toBe('evoke_change_talk');
    expect(cue?.changeTalk).toEqual(expect.arrayContaining(['desire', 'reasons']));
    expect(cue?.hint).not.toMatch(D4_FORBIDDEN);
  });

  it('affirms change talk that is already commitment or a step taken', () => {
    const cue = buildMiCoachingCue({
      utterance: 'I already started walking and I will keep it up.',
    });
    expect(cue?.strategy).toBe('affirm_taking_steps');
    expect(cue?.changeTalk).toEqual(expect.arrayContaining(['taking_steps', 'commitment']));
    expect(cue?.hint).not.toMatch(D4_FORBIDDEN);
  });

  it('reflects sustain talk without arguing for change', () => {
    const cue = buildMiCoachingCue({ utterance: 'Honestly nothing works, it is all the same.' });
    expect(cue?.stance).toBe('sustain_talk');
    expect(cue?.strategy).toBe('reflect_sustain_talk');
    expect(cue?.hint).toContain(SUSTAIN_HINT);
    expect(cue?.hint).not.toMatch(D4_FORBIDDEN);
  });

  it('gives no note on a mixed read, neutral talk, or empty words', () => {
    expect(buildMiCoachingCue({ utterance: "I want to change but it's too hard." })).toBeNull();
    expect(buildMiCoachingCue({ utterance: 'The weather is nice today.' })).toBeNull();
    expect(buildMiCoachingCue({ utterance: '   ' })).toBeNull();
  });

  it('gives no note while crisis risk is active', () => {
    const words = 'Honestly nothing works, it is all the same.';
    expect(buildMiCoachingCue({ utterance: words })).not.toBeNull();
    expect(buildMiCoachingCue({ utterance: words, crisisActive: true })).toBeNull();
  });
});

describe('MI_CHANGE_TALK_COACHING in turn-request-style.ts', () => {
  const prevMi = process.env.MI_CHANGE_TALK_COACHING;
  const prevShape = process.env.TURN_SHAPE;

  afterEach(() => {
    if (prevMi === undefined) delete process.env.MI_CHANGE_TALK_COACHING;
    else process.env.MI_CHANGE_TALK_COACHING = prevMi;
    if (prevShape === undefined) delete process.env.TURN_SHAPE;
    else process.env.TURN_SHAPE = prevShape;
    resetCrisisCallRisk();
  });

  function chatWith(words: string): llm.ChatContext {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: words });
    return ctx;
  }

  const sustainChat = (): llm.ChatContext => chatWith("Honestly what's the point, it's too hard.");
  const callSession = (sessionId: string): object => ({ userData: { services: { sessionId } } });

  it('adds nothing when the flag is off (default)', () => {
    delete process.env.MI_CHANGE_TALK_COACHING;
    process.env.TURN_SHAPE = 'on';
    expect(styleFor(sustainChat(), {}, true).text).not.toContain(SUSTAIN_HINT);
  });

  it('adds the note when the flag is on', () => {
    process.env.MI_CHANGE_TALK_COACHING = 'on';
    process.env.TURN_SHAPE = 'on';
    const { text } = styleFor(sustainChat(), {}, true);
    expect(text).toContain(SUSTAIN_HINT);
    expect(text).not.toMatch(D4_FORBIDDEN);
  });

  it('adds nothing on a crisis reply (shape=false) or a held turn', () => {
    process.env.MI_CHANGE_TALK_COACHING = 'on';
    process.env.TURN_SHAPE = 'on';
    expect(styleFor(sustainChat(), {}, false).text).not.toContain(SUSTAIN_HINT);
    expect(styleFor(sustainChat(), {}, true, {}, { exitsHeld: true }).text).not.toContain(
      SUSTAIN_HINT
    );
  });

  it('adds nothing on a shaped turn once crisis risk is noted on the call ("what\'s the point")', () => {
    process.env.MI_CHANGE_TALK_COACHING = 'on';
    process.env.TURN_SHAPE = 'on';
    // Same words, same shaping, no risk on this call: the note is there. (The 'mi_coaching'
    // extra and the note come from the same cue; styleFor returns only the text.)
    expect(styleFor(sustainChat(), callSession('mi-call-clear'), true).text).toContain(
      SUSTAIN_HINT
    );
    noteCrisisRisk('mi-call-risk');
    expect(styleFor(sustainChat(), callSession('mi-call-risk'), true).text).not.toContain(
      SUSTAIN_HINT
    );
  });
});
