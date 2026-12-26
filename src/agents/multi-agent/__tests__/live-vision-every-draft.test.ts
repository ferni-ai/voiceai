/**
 * What the caller is showing reaches every request the model gets for a turn. Replies are
 * drafted before the caller finishes (PREEMPTIVE_TTS), so one turn makes several requests:
 * on a dev call the first draft used the frame up and the reply the caller heard was
 * "I can't actually see it from here".
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdForCrisis, resetCrisisMemoryHold } from '../../../utils/crisis-memory-hold.js';
import { noteCallerWords, resetMinorCare } from '../../../utils/minor-care.js';
import { consumeSessionVisionImage, installLiveVisionContext } from '../live-vision-context.js';

const SESSION = 'sess-every-draft';
const OWNER = 'uid-owner';

describe('live vision reaches every draft of a reply', () => {
  const room = new EventEmitter();
  let detach: (() => void) | null = null;

  /** One frame from the caller, as the web app sends it every 3 s. */
  const show = (base64 = 'Y2FyZA==', source = 'camera', identity = OWNER): void => {
    const packet = { type: 'vision_frame', mimeType: 'image/jpeg', base64, source };
    room.emit('dataReceived', new TextEncoder().encode(JSON.stringify(packet)), { identity });
  };
  const seen = (transcript: string): boolean =>
    consumeSessionVisionImage(SESSION, transcript) !== null;

  beforeEach(() => {
    vi.useFakeTimers();
    const session = new EventEmitter();
    detach = installLiveVisionContext(
      {
        session: session as Parameters<typeof installLiveVisionContext>[0]['session'],
        sessionWithEvents: session,
        sessionEventHandlers: [],
        sessionId: SESSION,
        userId: OWNER,
        cleanupFunctions: [],
      },
      { LIVE_VISION_CONTEXT: 'on' },
      room
    );
  });

  afterEach(() => {
    detach?.();
    vi.useRealTimers();
  });

  it.each(['camera', 'screen', 'photo'])(
    'a %s frame is on the draft and on the reply',
    (source) => {
      show('Y2FyZA==', source);
      expect(seen("I'm holding up a card for you.")).toBe(true); // the early draft
      vi.advanceTimersByTime(1_700);
      expect(seen('What does the card say?')).toBe(true); // the reply the caller hears
    }
  );

  it('keeps an unchanged picture in view for as long as it is being shown', () => {
    // Frames land a little late on a real call. At exactly 3,000 ms a refused repeat hides:
    // the old frame's 15 s run out just as the next one is let in.
    const everyMs = 3_100;
    for (let shownMs = 0; shownMs <= 45_000; shownMs += everyMs) {
      show();
      vi.advanceTimersByTime(everyMs - 1);
      expect(seen('And what about this part?'), `${shownMs} ms in`).toBe(true);
      vi.advanceTimersByTime(1);
    }
  });

  it('forgets the picture 15 s after the last frame', () => {
    show();
    vi.advanceTimersByTime(15_100);
    expect(seen('Can you see this?')).toBe(false);
  });

  it('keeps the newest picture', () => {
    show('b2xk');
    vi.advanceTimersByTime(3_000);
    show('bmV3');
    expect(consumeSessionVisionImage(SESSION, 'hm')?.image.image).toContain('bmV3');
  });

  it('never shows a guest frame, even as a repeat of the owner frame', () => {
    show('Y2FyZA==', 'camera', 'guest-1');
    expect(seen('Can you see this?')).toBe(false);
    show();
    vi.advanceTimersByTime(10_000);
    show('Y2FyZA==', 'camera', 'guest-1');
    vi.advanceTimersByTime(5_100);
    expect(seen('Can you see this?')).toBe(false); // the guest's repeat did not extend it
  });

  it('a crisis ends it, and a repeat of the same picture does not bring it back', () => {
    show();
    holdForCrisis(SESSION);
    try {
      expect(seen('What does the card say?')).toBe(false);
      vi.advanceTimersByTime(3_000);
      show();
      expect(seen('Can you see this?')).toBe(false);
    } finally {
      resetCrisisMemoryHold();
    }
  });

  it('a crisis in the words ends it for the rest of the call, with no hold on the call', () => {
    try {
      show();
      expect(seen('I want to kill myself.')).toBe(false);
      resetCrisisMemoryHold(); // only the vision state is left to remember it
      vi.advanceTimersByTime(3_000);
      show();
      expect(seen('Anyway, can you see this?')).toBe(false);
    } finally {
      resetCrisisMemoryHold();
    }
  });

  it('a call held for a likely minor gets no picture on any request', () => {
    vi.stubEnv('MINOR_CARE', 'on');
    try {
      show();
      expect(seen('Can you see my card?')).toBe(true);
      noteCallerWords(SESSION, "I'm only 14.");
      for (let request = 1; request <= 3; request++) {
        vi.advanceTimersByTime(3_000);
        show('bmV3');
        expect(seen('What does the card say?'), `draft ${request}`).toBe(false);
        expect(seen('What does the card say?'), `reply ${request}`).toBe(false);
      }
    } finally {
      resetMinorCare();
      vi.unstubAllEnvs();
    }
  });

  it('takes at most one picture a second', () => {
    show('b2xk');
    vi.advanceTimersByTime(900);
    show('c29vbg==');
    expect(consumeSessionVisionImage(SESSION, 'hm')?.image.image).toContain('b2xk');
    vi.advanceTimersByTime(100);
    show('bmV3');
    expect(consumeSessionVisionImage(SESSION, 'hm')?.image.image).toContain('bmV3');
  });
});
