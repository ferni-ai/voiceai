import { voice } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scoreFastLane } from '../../model-provider/fast-lane-router.js';
import { createBargeInFastPath } from '../barge-in-fastpath.js';
import {
  drainOutputQueueBeforeClear,
  duplexFastYieldOn,
  fastYieldMinWords,
} from '../duplex-fast-yield.js';
import { ResumeBufferOutput } from '../resume-buffer.js';

class FakeRoomOutput extends voice.AudioOutput {
  pausedCalls = 0;
  clearedCalls = 0;
  sourceClearCalls = 0;
  readonly audioSource: { queuedDuration: number; clearQueue: () => void };

  constructor(queuedDuration = 850) {
    super(24000, undefined, { pause: true });
    this.audioSource = {
      queuedDuration,
      clearQueue: () => {
        this.sourceClearCalls += 1;
        this.audioSource.queuedDuration = 0;
      },
    };
  }

  async captureFrame(): Promise<void> {}
  flush(): void {}
  override pause(): void {
    this.pausedCalls += 1;
    // Simulate BARGE_IN_FAST_STOP (__ferniClearOnPause -> audioSource.clearQueue())
    this.audioSource.clearQueue();
    super.pause();
  }
  override clearBuffer(): void {
    this.clearedCalls += 1;
  }
}

describe('Frontier v15 — Sub-Second Full-Duplex Yield & Joyful Fast-Lane Routing', () => {
  const savedFlag = process.env.DUPLEX_FAST_YIELD;

  afterEach(() => {
    if (savedFlag === undefined) delete process.env.DUPLEX_FAST_YIELD;
    else process.env.DUPLEX_FAST_YIELD = savedFlag;
  });

  it('defaults DUPLEX_FAST_YIELD to off and drains rtc AudioSource via pauseNow when on', () => {
    expect(duplexFastYieldOn({})).toBe(false);
    expect(duplexFastYieldOn({ DUPLEX_FAST_YIELD: 'on' })).toBe(true);

    const room = new FakeRoomOutput(920);
    const rb = new ResumeBufferOutput(room, {});

    // Flag off: no drain
    expect(drainOutputQueueBeforeClear(rb, { DUPLEX_FAST_YIELD: 'off' })).toBe('none');
    expect(room.sourceClearCalls).toBe(0);

    // Flag on: drains via ResumeBufferOutput.pauseNow() -> BARGE_IN_FAST_STOP clearQueue()
    expect(drainOutputQueueBeforeClear(rb, { DUPLEX_FAST_YIELD: 'on' })).toBe(
      'resume_buffer_pause'
    );
    expect(room.pausedCalls).toBe(1);
    expect(room.sourceClearCalls).toBe(1);
    expect(room.audioSource.queuedDuration).toBe(0);
  });

  it('drains direct AudioSource clearQueue when no ResumeBufferOutput wraps room output', () => {
    const room = new FakeRoomOutput(640);
    expect(drainOutputQueueBeforeClear(room, { DUPLEX_FAST_YIELD: 'on' })).toBe(
      'source_clear_queue'
    );
    expect(room.sourceClearCalls).toBe(1);
    expect(room.audioSource.queuedDuration).toBe(0);
  });

  it('ResumeBufferOutput.clearBuffer forces pauseNow before clearBuffer when DUPLEX_FAST_YIELD=on', () => {
    const roomOff = new FakeRoomOutput(780);
    const rbOff = new ResumeBufferOutput(roomOff, {});
    process.env.DUPLEX_FAST_YIELD = 'off';
    rbOff.clearBuffer();
    expect(roomOff.pausedCalls).toBe(0);
    expect(roomOff.sourceClearCalls).toBe(0);

    const roomOn = new FakeRoomOutput(780);
    const rbOn = new ResumeBufferOutput(roomOn, {});
    process.env.DUPLEX_FAST_YIELD = 'on';
    rbOn.clearBuffer();
    expect(roomOn.pausedCalls).toBe(1);
    expect(roomOn.sourceClearCalls).toBe(1);
    expect(roomOn.clearedCalls).toBe(1);
  });

  it('interrupts immediately on explicit cues under DUPLEX_FAST_YIELD=on while preserving 100% backchannel survival', () => {
    expect(fastYieldMinWords(['wait'], 3, { DUPLEX_FAST_YIELD: 'off' })).toBe(3);
    expect(fastYieldMinWords(['wait'], 3, { DUPLEX_FAST_YIELD: 'on' })).toBe(1);
    expect(fastYieldMinWords(['she', 'hates'], 3, { DUPLEX_FAST_YIELD: 'on' })).toBe(2);

    process.env.DUPLEX_FAST_YIELD = 'on';
    const interrupt = vi.fn(() => true);
    const fp = createBargeInFastPath({ interrupt, unlabel: (t) => t });
    fp.onAgentState({ newState: 'speaking' });
    fp.onSpokenText('Maybe a classic thermos with a vintage movie poster.');

    // Pure backchannels must NEVER interrupt
    for (const bc of ['Mm-hmm.', 'Yeah.', 'Uh-huh.', 'Got it.']) {
      fp.onTranscript({ transcript: bc });
    }
    expect(interrupt).not.toHaveBeenCalled();

    // Echo of Ferni's own word must NOT interrupt
    fp.onTranscript({ transcript: 'thermos' });
    expect(interrupt).not.toHaveBeenCalled();

    // Explicit floor-taking starter word yields immediately at 1 word
    fp.onTranscript({ transcript: 'Wait' });
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('routes joyful casual crying stories to fast lane while failing closed on real distress/grief', () => {
    const joyful = scoreFastLane('Oh, she told me on a hike and I started crying.');
    expect(joyful.lane).toBe('fast');
    expect(joyful.reason).toBe('chat');

    const happyTears = scoreFastLane('Haha happy tears honestly');
    expect(happyTears.lane).toBe('fast');

    // Real distress / grief / uncontextualized crying MUST stay on main lane
    expect(scoreFastLane("I can't stop crying").lane).toBe('main');
    expect(scoreFastLane('I started crying after our breakup').lane).toBe('main');
    expect(scoreFastLane("I'm not happy and I'm crying").lane).toBe('main');
    expect(scoreFastLane('I feel completely overwhelmed and heartbroken').lane).toBe('main');
  });
});
