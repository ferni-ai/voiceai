import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearMusicFeedbackRecorder,
  hasPendingMusicFeedback,
  markMusicEnded,
  recordMusicFeedback,
  registerMusicFeedbackRecorder,
} from '../music-feedback-manager.js';

describe('music-feedback-manager concurrent session isolation', () => {
  afterEach(() => {
    clearMusicFeedbackRecorder('sess-a');
    clearMusicFeedbackRecorder('sess-b');
  });

  it('isolates recorders and pending windows across two active sessions', () => {
    const receivedA: string[] = [];
    const receivedB: string[] = [];

    registerMusicFeedbackRecorder('sess-a', (fb) => {
      if (fb.userResponse) receivedA.push(fb.userResponse);
    });
    registerMusicFeedbackRecorder('sess-b', (fb) => {
      if (fb.userResponse) receivedB.push(fb.userResponse);
    });

    markMusicEnded('sess-a');
    expect(hasPendingMusicFeedback('sess-a')).toBe(true);
    expect(hasPendingMusicFeedback('sess-b')).toBe(false);

    // Ambiguous no-sessionId calls refuse to guess when multiple sessions exist
    expect(hasPendingMusicFeedback()).toBe(false);
    expect(recordMusicFeedback({ userResponse: 'ambiguous' })).toBe(false);

    // Session A receives its own feedback even after Session B registered
    expect(recordMusicFeedback({ userResponse: 'loved the jazz' }, 'sess-a')).toBe(true);
    expect(receivedA).toEqual(['loved the jazz']);
    expect(receivedB).toEqual([]);
    expect(hasPendingMusicFeedback('sess-a')).toBe(false);

    // Clearing Session A does not disturb Session B
    markMusicEnded('sess-b');
    clearMusicFeedbackRecorder('sess-a');
    expect(hasPendingMusicFeedback('sess-b')).toBe(true);
    expect(recordMusicFeedback({ userResponse: 'calm piano' }, 'sess-b')).toBe(true);
    expect(receivedB).toEqual(['calm piano']);
  });

  it('clearMusicFeedbackRecorder without sessionId does not wipe concurrent sessions', () => {
    const spyA = vi.fn();
    const spyB = vi.fn();
    registerMusicFeedbackRecorder('sess-a', spyA);
    registerMusicFeedbackRecorder('sess-b', spyB);
    markMusicEnded('sess-a');
    markMusicEnded('sess-b');

    clearMusicFeedbackRecorder();

    expect(hasPendingMusicFeedback('sess-a')).toBe(true);
    expect(hasPendingMusicFeedback('sess-b')).toBe(true);
  });
});
