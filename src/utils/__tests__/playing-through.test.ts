/**
 * playing-through: Ferni's reply is audible while LiveKit already reads the agent as 'listening'
 * (BARGE_IN_PAUSE_HOLD). The rows here are the readers' side: what each helper says, and that no
 * agent_state_changed listener is told Ferni left before his audio did. The rows with the real
 * audio output are in multi-agent/__tests__/barge-in-pause-hold.sdk.test.ts.
 */
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { isRealSilence } from '../../agents/voice-agent/dead-air.js';
import {
  PLAYING_THROUGH_IDLE_MS,
  agentAudible,
  deferStateFlipWhilePlayingThrough,
  effectiveAgentState,
  playingThrough,
  setPlayingThrough,
  touchPlayingThrough,
} from '../playing-through.js';

class Session extends EventEmitter {
  agentState = 'speaking';
  userState = 'speaking';
  sdk(state: string): void {
    const oldState = this.agentState;
    this.agentState = state;
    this.emit('agent_state_changed', { oldState, newState: state });
  }
}

function watched() {
  const session = new Session();
  deferStateFlipWhilePlayingThrough(session);
  const seen: string[] = [];
  session.on('agent_state_changed', (ev: { newState: string }) => seen.push(ev.newState));
  return { session, seen };
}

describe('readers of "is Ferni audible"', () => {
  it('reads speaking while the reply plays through listening, and the SDK state otherwise', () => {
    const session = { agentState: 'listening' };
    expect(agentAudible(session)).toBe(false);
    expect(effectiveAgentState(session)).toBe('listening');
    setPlayingThrough(session, true);
    expect(agentAudible(session)).toBe(true);
    expect(effectiveAgentState(session)).toBe('speaking');
    setPlayingThrough(session, false);
    expect(agentAudible(session)).toBe(false);
    expect(agentAudible({ agentState: 'speaking' })).toBe(true);
  });

  it('the dead-air check-in is not real silence while the reply plays through', () => {
    const session = { agentState: 'listening', userState: 'listening' };
    expect(isRealSilence(session)).toBe(true);
    setPlayingThrough(session, true);
    expect(isRealSilence(session)).toBe(false);
    setPlayingThrough(session, false);
    expect(isRealSilence(session)).toBe(true);
  });

  it('a flag nobody cleared lapses on its own, so no reader is muted for the rest of the call', () => {
    vi.useFakeTimers();
    try {
      const { session, seen } = watched();
      setPlayingThrough(session, true);
      session.sdk('listening');
      // Literal ms, not the constant: a test that reads it back can never see it changed.
      vi.advanceTimersByTime(2_500);
      expect(playingThrough(session)).toBe(true);
      vi.advanceTimersByTime(1_000);
      expect(playingThrough(session)).toBe(false);
      expect(seen).toEqual(['listening']); // and the held flip is told once
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the idle lapse', () => {
  it('starts over with every frame the reply sends', () => {
    vi.useFakeTimers();
    try {
      const session = { agentState: 'listening' };
      setPlayingThrough(session, true);
      for (let i = 0; i < 5; i++) {
        vi.advanceTimersByTime(PLAYING_THROUGH_IDLE_MS - 500);
        touchPlayingThrough(session);
      }
      expect(playingThrough(session)).toBe(true);
      vi.advanceTimersByTime(PLAYING_THROUGH_IDLE_MS + 1);
      expect(playingThrough(session)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a touch with nothing playing through does not start it', () => {
    const session = { agentState: 'listening' };
    touchPlayingThrough(session);
    expect(playingThrough(session)).toBe(false);
  });
});

describe('the SDK flip out of speaking, held while the reply plays through', () => {
  it('is passed on untouched when nothing plays through', () => {
    const { session, seen } = watched();
    session.sdk('listening');
    expect(seen).toEqual(['listening']);
  });

  it('is held, then told once with the state of that moment when the audio stops', () => {
    const { session, seen } = watched();
    setPlayingThrough(session, true);
    session.sdk('listening');
    session.sdk('thinking'); // the next turn begins while the old reply is still audible
    expect(seen).toEqual([]);
    setPlayingThrough(session, false);
    expect(seen).toEqual(['thinking']);
  });

  it("is dropped, with the SDK's return to speaking, when LiveKit resumes the reply", () => {
    const { session, seen } = watched();
    setPlayingThrough(session, true);
    session.sdk('listening');
    session.sdk('speaking');
    expect(playingThrough(session)).toBe(false);
    expect(seen).toEqual([]); // nobody saw him leave, nobody sees a second start
  });

  it('is not told after a new reply is already speaking: no stale listening after a speaking', () => {
    const { session, seen } = watched();
    setPlayingThrough(session, true);
    session.sdk('listening');
    session.agentState = 'speaking'; // the next reply's state is set; its event has not been emitted yet
    setPlayingThrough(session, false);
    expect(seen).toEqual([]);
    session.emit('agent_state_changed', { oldState: 'listening', newState: 'speaking' });
    expect(seen).toEqual(['speaking']);
  });

  it('lets other events and a first start of speech through while playing through', () => {
    const { session, seen } = watched();
    session.agentState = 'listening';
    setPlayingThrough(session, true);
    session.sdk('speaking'); // no held flip: a real start
    expect(seen).toEqual(['speaking']);
    const other: unknown[] = [];
    session.on('user_state_changed', (ev) => other.push(ev));
    session.emit('user_state_changed', { newState: 'listening' });
    expect(other).toHaveLength(1);
  });
});
