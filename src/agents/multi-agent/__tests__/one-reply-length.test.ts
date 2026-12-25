/**
 * ONE_REPLY_LENGTH: when TURN_LENGTH draws the reply's length, the actuator's casual-turn
 * cue names no word count of its own (#6201).
 */
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { getSessionRhythmCue, setSessionRhythmCue } from '../frontier-voice-runtime.js';
import { installSpeculativeTurnActuator } from '../speculative-turn-actuator.js';

const SESSION = 'one-reply-length';

/** The cue the model gets after one casual turn, through the real actuator. */
function cueAfterTurn(env: Record<string, string>): string | null {
  const events = new EventEmitter();
  const session = Object.assign(Object.create(null), { updateOptions: () => undefined });
  installSpeculativeTurnActuator(
    {
      session,
      sessionWithEvents: events,
      sessionEventHandlers: [],
      sessionId: SESSION,
      userId: 'caller-1',
      cleanupFunctions: [],
    },
    { SPECULATIVE_PREWARM_ACTUATOR: 'on', ...env }
  );
  events.emit('user_input_transcribed', {
    transcript: 'We finally painted the kitchen.',
    isFinal: true,
  });
  return getSessionRhythmCue(SESSION);
}

afterEach(() => setSessionRhythmCue(SESSION, null));

describe('ONE_REPLY_LENGTH', () => {
  it('on with a drawn length, the cue names no word count', () => {
    const cue = cueAfterTurn({ TURN_LENGTH: 'adaptive', ONE_REPLY_LENGTH: 'on' });
    expect(cue).toContain('reply like a real friend');
    expect(cue).not.toMatch(/\d|sentences/);
  });

  it('off, the cue is unchanged', () => {
    expect(cueAfterTurn({ TURN_LENGTH: 'adaptive' })).toContain('12-22 words');
  });

  it.each(['off', 'on'])(
    'with TURN_LENGTH=%s nothing else sets a length, so the cue keeps its own',
    (value) => {
      expect(cueAfterTurn({ TURN_LENGTH: value, ONE_REPLY_LENGTH: 'on' })).toContain('12-22 words');
    }
  );
});
