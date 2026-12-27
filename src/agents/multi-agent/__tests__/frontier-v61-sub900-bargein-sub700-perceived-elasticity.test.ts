/**
 * Frontier v61:
 * 1. Sub-900 ms prod barge-in stop keeping 3/3 backchannel survival:
 *    - `resolveDirectOutputQueueMs` caps WebRTC output queue at 40 ms when both
 *      `DIRECT_RUST_WEBRTC_OUTPUT=on` and `DUPLEX_FAST_YIELD=on` are active.
 *    - Multi-burst barge-in (`FIRST_BURST_MIN_MS=160`, `SECOND_BURST_MIN_MS=10`,
 *      `MULTI_BURST_VOICED_MS=260`) plus crisp unvoiced fricative onset capture
 *      (`-42..-38 dB` when `zcr >= 0.14`) yields on the first Burst-2 fricative frame
 *      while keeping single-burst backchannels and low-ZCR room hum 100% untouched.
 * 2. Sub-700 ms `perceivedDelayMs.p50` across every warm turn (`turn-opening-sound.ts`):
 *    - Under `TURN_OPENING_SOUND=early` + `PREEMPTIVE_SUBSECOND_BRIDGE=on`, consecutive
 *      turns use a 260 ms delay-aware fallback that stays quiet on fast replies and plays
 *      a strictly non-repeating reaction clip only when reply text & audio are still silent.
 * 3. Human turn-length elasticity (`wordsPerTurn.p75` & `p25`) + natural vocal texture:
 *    - `living-voice-rhythm.ts` stops injecting the 10-20 word clamp when `TURN_LENGTH` is
 *      `learned`/`adaptive` (still curbing >=32-word monologues).
 *    - `turn-shape.ts` restricts `TROUBLES_TALK` lengthCap under `TURN_LENGTH=adaptive` to
 *      real trouble turns (`sig.trouble === true`) so playful/story turns can breathe to 30-55 words.
 *    - `sonic-micro-disfluency.ts` counts non-tag spoken characters before flushing so leading
 *      `<emotion .../>` SSML tags never suppress thinking beats or self-repairs.
 */
import { EventEmitter } from 'node:events';
import { ReadableStream } from 'node:stream/web';
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  attachTurnOpeningSound,
  earlyConsecutiveSlowWaitMs,
  earlyOpeningClip,
} from '../../integrations/turn-opening-sound.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import { rngFor, turnShapeFor } from '../../personas/turn-shape.js';
import { createMicBargeInActuator } from '../duplex-mixer-output.js';
import { cleanupSessionFrontierRuntime } from '../frontier-voice-runtime.js';
import { createHumanAudioPlane } from '../human-audio-plane.js';
import { installLivingVoiceRhythm } from '../living-voice-rhythm.js';
import { roomOutputOptions } from '../room-output-options.js';
import {
  cleanupSonicMicroDisfluencySession,
  withSonicMicroDisfluency,
} from '../sonic-micro-disfluency.js';

describe('frontier v61: sub-900ms barge-in, sub-700ms consecutive opener, and human turn elasticity', () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    process.env = { ...savedEnv };
  });

  it('1a. caps WebRTC output queue to 40 ms when DIRECT_RUST_WEBRTC_OUTPUT + DUPLEX_FAST_YIELD are on', () => {
    expect(
      roomOutputOptions({
        DIRECT_RUST_WEBRTC_OUTPUT: 'on',
        DUPLEX_FAST_YIELD: 'on',
        OUTPUT_QUEUE_MS: '80',
      })
    ).toEqual({ outputOptions: { queueSizeMs: 40 } });

    expect(
      roomOutputOptions({
        DIRECT_RUST_WEBRTC_OUTPUT: 'on',
        DUPLEX_FAST_YIELD: 'on',
      })
    ).toEqual({ outputOptions: { queueSizeMs: 40 } });

    // Smaller explicit queue (e.g. 20 ms) is preserved
    expect(
      roomOutputOptions({
        DIRECT_RUST_WEBRTC_OUTPUT: 'on',
        DUPLEX_FAST_YIELD: 'on',
        OUTPUT_QUEUE_MS: '20',
      })
    ).toEqual({ outputOptions: { queueSizeMs: 20 } });

    // Without DUPLEX_FAST_YIELD, existing 80 ms / explicit behavior is unchanged
    expect(
      roomOutputOptions({
        DIRECT_RUST_WEBRTC_OUTPUT: 'on',
        OUTPUT_QUEUE_MS: '80',
      })
    ).toEqual({ outputOptions: { queueSizeMs: 80 } });
  });

  it('1b. catches Burst-2 fricative onset at -40 dB / high-ZCR in 10 ms while surviving 3/3 single-burst backchannels and ignoring low-ZCR hum', () => {
    const env = {
      DUPLEX_AUDIO_MIXER: 'on',
      DUPLEX_FAST_YIELD: 'on',
      DUPLEX_FAST_BARGE_IN_FLUSH: 'on',
    };
    const plane = createHumanAudioPlane({ env, sessionId: 'sess-v61-barge' });
    if (!plane) throw new Error('expected human audio plane');
    const interrupt = vi.fn();
    const session = {
      agentState: 'speaking',
      interrupt,
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      output: { audio: null },
    };
    const actuator = createMicBargeInActuator(session, plane, 'sess-v61-barge', env);

    // -40 dB low-ZCR room hum (zcr=0.04) -> NEVER ducks or interrupts
    let now = 1000;
    for (let i = 0; i < 40; i++) {
      now += 20;
      expect(
        actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.95,
          rmsDb: -40,
          zcr: 0.04,
          hasVoiceActivity: true,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: now,
        })
      ).toBe('clear');
    }
    expect(interrupt).not.toHaveBeenCalled();

    // Full 540 ms single-burst backchannel ("Uh-huh") -> survives 100%
    for (let i = 0; i < 27; i++) {
      now += 20;
      expect(
        actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.95,
          rmsDb: -14,
          zcr: 0.04,
          hasVoiceActivity: true,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: now,
        })
      ).not.toBe('interrupted');
    }
    // 500 ms quiet resets tracker
    for (let i = 0; i < 25; i++) {
      now += 20;
      actuator.onMicFrame({
        frameDurationMs: 20,
        pGenuine: 1.0,
        rmsDb: -80,
        zcr: 0.01,
        hasVoiceActivity: false,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: now,
      });
    }
    expect(interrupt).not.toHaveBeenCalled();

    // Real interrupt: 260 ms Burst 1 ("Wait") + 140 ms pause + 10 ms Burst-2 fricative ("s-" at -40 dB, zcr=0.33)
    for (let i = 0; i < 13; i++) {
      now += 20;
      expect(
        actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.95,
          rmsDb: -16,
          zcr: 0.02,
          hasVoiceActivity: true,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: now,
        })
      ).not.toBe('interrupted');
    }
    for (let i = 0; i < 7; i++) {
      now += 20;
      actuator.onMicFrame({
        frameDurationMs: 20,
        pGenuine: 1.0,
        rmsDb: -75,
        zcr: 0.01,
        hasVoiceActivity: false,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: now,
      });
    }
    now += 10;
    const verdict = actuator.onMicFrame({
      frameDurationMs: 10,
      pGenuine: 0.92,
      rmsDb: -40,
      zcr: 0.33,
      hasVoiceActivity: true,
      wouldSuppress: false,
      isSecondarySpeaker: false,
      nowMs: now,
    });
    expect(verdict).toBe('interrupted');
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('2. TURN_OPENING_EARLY consecutive slow fallback stays quiet on fast replies and plays varied non-repeating clips on slow turns', () => {
    expect(earlyConsecutiveSlowWaitMs({ TURN_OPENING_SOUND: 'early' })).toBeUndefined();
    expect(
      earlyConsecutiveSlowWaitMs({
        TURN_OPENING_SOUND: 'early',
        PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
      })
    ).toBe(260);
    // Consecutive long questions alternate 'Hmm' -> 'Mm' without repeating
    expect(earlyOpeningClip('Should I push back on my manager about it?', null)).toBe('Hmm');
    expect(earlyOpeningClip('Should I push back on my manager about it?', 'Hmm')).toBe('Mm');

    vi.useFakeTimers({ now: 30_000 });
    const session = new EventEmitter();
    const played: string[] = [];
    let lastPlayedAt = 0;
    let replyTextAt = 0;
    let transcript = 'My cat just knocked a full glass of water onto my keyboard.';

    attachTurnOpeningSound(
      session,
      {
        playClip: (text) => {
          played.push(text);
          lastPlayedAt = Date.now();
          return true;
        },
        lastPlayedAt: () => lastPlayedAt,
      },
      () => transcript,
      () => false,
      {
        waitMs: 60,
        consecutiveSlowWaitMs: 260,
        replyTextSince: (since) => replyTextAt >= since,
        clipMs: () => 350,
        holdReply: () => undefined,
      }
    );

    const speakTurn = (text: string) => {
      transcript = text;
      session.emit('user_state_changed', { newState: 'speaking' });
      vi.advanceTimersByTime(3000);
      session.emit('user_state_changed', { newState: 'listening' });
      vi.advanceTimersByTime(300);
    };

    // Turn 1: slow -> fires at 60 ms ('Mm')
    speakTurn('My cat just knocked a full glass of water onto my keyboard.');
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(70);
    expect(played).toEqual(['Mm']);
    session.emit('agent_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(3000);

    // Turn 2 (consecutive): fast reply text arrives at 150 ms (< 260 ms) -> stays completely quiet!
    speakTurn('She looked me dead in the eye while she did it.');
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(150);
    replyTextAt = Date.now();
    vi.advanceTimersByTime(200);
    expect(played).toEqual(['Mm']);
    session.emit('agent_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(3000);

    // Turn 3 (after quiet Turn 2): slow -> fires at 60 ms ('Yeah' since lastClip='Mm')
    speakTurn('Now she is sitting on the warm router pretending nothing happened.');
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(70);
    expect(played).toEqual(['Mm', 'Yeah']);
    session.emit('agent_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(3000);

    // Turn 4 (consecutive after Turn 3): STILL slow at 260 ms -> fires non-repeating clip ('Mm' !== 'Yeah')!
    speakTurn('Honestly I think she has a whole strategy mapped out.');
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(200);
    expect(played).toEqual(['Mm', 'Yeah']); // not yet at 200 ms
    vi.advanceTimersByTime(70);
    expect(played).toEqual(['Mm', 'Yeah', 'Mm']);
  });

  it('3a. living-voice-rhythm does not inject 10-20 word clamp under TURN_LENGTH=adaptive, and turn-shape frees playful turns from troubles-talk cap', () => {
    process.env.HUMAN_TURN_RHYTHM = 'on';
    process.env.TURN_LENGTH = 'adaptive';
    process.env.TROUBLES_TALK = 'on';
    process.env.TURN_SHAPE = 'model';

    const emitter = new EventEmitter();
    const sessionId = 'sess-v61-rhythm';
    const detach = installLivingVoiceRhythm(
      {
        session: emitter as Parameters<typeof installLivingVoiceRhythm>[0]['session'],
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'u-v61',
        cleanupFunctions: [],
      },
      process.env
    );

    // Short caller turns under TURN_LENGTH=adaptive must NOT inject the 10-20 word rhythm clamp
    emitter.emit('conversation_item_added', {
      item: { role: 'user', textContent: 'My cat knocked water on my keyboard again.' },
    });
    const notesShort = withFrontierTurnNote(llm.ChatContext.empty(), sessionId)
      .items.filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(notesShort).not.toContain('~10 to 20 words');

    // Long 50-word monologue STILL triggers the anti-monologue guard
    emitter.emit('conversation_item_added', {
      item: { role: 'assistant', textContent: Array.from({ length: 50 }, () => 'word').join(' ') },
    });
    const notesLong = withFrontierTurnNote(llm.ChatContext.empty(), sessionId)
      .items.filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(notesLong).toContain('Your last reply ran long');
    detach?.();
    cleanupSessionFrontierRuntime(sessionId);

    // Under TURN_LENGTH=adaptive + TROUBLES_TALK=on:
    // - Playful non-trouble share (12 words) can draw > 25 words without being clamped to 12!
    const playful = 'My cat looked me dead in the eye and tipped it.';
    const livelyRecent = { ferniLastWords: 22, energy: 16 };
    const playfulTargets = Array.from({ length: 40 }, (_, i) => {
      const t = turnShapeFor(playful, rngFor(`play-${i}`), 'model', {
        move: 'share',
        careful: false,
        laughed: false,
        laughFits: true,
        adviceFits: true,
        recent: livelyRecent,
      });
      const m = t.reminder.match(/about (\d+) words/);
      return m ? Number(m[1]) : 0;
    });
    expect(Math.max(...playfulTargets)).toBeGreaterThanOrEqual(30);

    // - Real trouble turn (10 words) STILL respects the attentive troubles-talk cap (<= 10 words)
    const trouble = 'My manager moved the deadline up and I am exhausted.';
    const troubleTargets = Array.from({ length: 40 }, (_, i) => {
      const t = turnShapeFor(trouble, rngFor(`trb-${i}`), 'model', {
        move: 'share',
        careful: true,
        laughed: false,
        laughFits: false,
        adviceFits: true,
        recent: livelyRecent,
      });
      const m = t.reminder.match(/about (\d+) words/);
      return m ? Number(m[1]) : 0;
    });
    expect(Math.max(...troubleTargets)).toBeLessThanOrEqual(10);
  });

  it('3b. sonic-micro-disfluency waits for >= 3 spoken words behind leading <emotion/> SSML tags before applying texture', async () => {
    const env = { SONIC_MICRO_DISFLUENCY: 'on' };
    const sessionId = 'sess-v61-ssml-texture';
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({
      role: 'user',
      content: 'So my cat looked me dead in the eye and knocked my water over.',
    });

    const source = new ReadableStream<string>({
      start(controller) {
        // 26-char SSML tag arrives first, then spoken words one token at a time
        controller.enqueue('<emotion value="excited"/> ');
        controller.enqueue('She ');
        controller.enqueue('definitely ');
        controller.enqueue('planned ');
        controller.enqueue('that whole thing out.');
        controller.close();
      },
    });

    const wrapped = withSonicMicroDisfluency(source, ctx, sessionId, 'ferni', env);
    const reader = wrapped.getReader();
    let out = '';
    for (;;) {
      // eslint-disable-next-line no-await-in-loop -- draining ReadableStream chunks
      const { done, value } = await reader.read();
      if (done) break;
      out += value;
    }
    cleanupSonicMicroDisfluencySession(sessionId);

    expect(out).toMatch(/^<emotion value="excited"\/> /);
    // Must apply natural thinking beat / laughter behind the leading SSML tag (never flushed early!)
    expect(out).toMatch(/(?:\b(?:um|uh)\b|\[laughter\]|\bI mean\b)/i);
  });
});
