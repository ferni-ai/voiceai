import { EventEmitter } from 'node:events';
import { llm, voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PROVENANCE_SPAN_EXTRA,
  attachDeliveredBoundaryLedger,
  classifyOverlap,
  createDeliveredBoundaryLedger,
  type ProvenanceSpan,
} from '../../../speech/turn-taking/index.js';
import { attachCutReplyHistory } from '../../shared/cut-reply-history.js';
import { createBargeInFastPath } from '../barge-in-fastpath.js';
import { ResumeBufferOutput } from '../resume-buffer.js';
import {
  boundaryRecorderForSession,
  overlapArbiterForSession,
  overlapHoldFloorForSession,
} from '../turn-taking-wiring.js';

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/** Fake inner AudioOutput that tracks captured frames, pause/resume, and queuedDuration. */
class FakeRoomOutput extends voice.AudioOutput {
  readonly captured: AudioFrame[] = [];
  readonly audioSource = { queuedDuration: 0 };
  pausedCount = 0;
  resumedCount = 0;
  clearedCount = 0;

  constructor(sampleRate = 24_000) {
    super(sampleRate, undefined, { pause: true });
  }

  async captureFrame(frame: AudioFrame): Promise<void> {
    await super.captureFrame(frame);
    this.captured.push(frame);
  }

  override pause(): void {
    this.pausedCount += 1;
    this.audioSource.queuedDuration = 0;
  }

  override resume(): void {
    this.resumedCount += 1;
  }

  clearBuffer(): void {
    this.clearedCount += 1;
    this.audioSource.queuedDuration = 0;
  }
}

function makeFrame(durationMs: number, sampleRate = 24_000): AudioFrame {
  const samples = Math.round((durationMs * sampleRate) / 1000);
  return new AudioFrame(new Int16Array(samples), sampleRate, 1, samples);
}

describe('Full-Duplex Overlap Arbitration + ResumeBufferOutput + TASTE2 Boundary Recording', () => {
  it('flag-off returns undefined helpers and preserves backwards-compatible barge-in fast path', () => {
    const offEnv = {};
    const session = new EventEmitter();
    expect(overlapArbiterForSession('sess-off', offEnv)).toBeUndefined();
    expect(overlapHoldFloorForSession(session, offEnv)).toBeUndefined();
    expect(boundaryRecorderForSession(session, 'sess-off', offEnv)).toBeUndefined();

    const interrupt = vi.fn(() => true);
    const fastPath = createBargeInFastPath({ interrupt, unlabel: (t) => t });
    fastPath.onAgentState({ newState: 'speaking' });
    // Without classifyOverlap, VAD/overlap decision alone without softPause does not cut
    fastPath.onVadSignal({
      vadSpeechProb: 0.95,
      snrDb: 20,
      onsetDurationMs: 100,
      modelInterruptProb: 0.9,
    });
    fastPath.onOverlapDecision({ isInterruption: true, probability: 0.9, totalDurationInS: 0.1 });
    expect(interrupt).not.toHaveBeenCalled();

    // Legacy 3-word transcript rule still fires identically
    fastPath.onTranscript({ transcript: 'wait hold on', isFinal: false });
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('holds floor and losslessly resumes ResumeBufferOutput on low-energy backchannels and coughs', async () => {
    const onEnv = { FULL_DUPLEX_OVERLAP_ARBITER: 'on' };
    const inner = new FakeRoomOutput();
    const session = Object.assign(new EventEmitter(), {
      output: { audio: null as voice.AudioOutput | null },
    });
    const buffer = new ResumeBufferOutput(inner, session);
    session.output.audio = buffer;

    // Forward 400ms of reply audio; 200ms is still queued in room output when LiveKit pauses.
    await buffer.captureFrame(makeFrame(200));
    await buffer.captureFrame(makeFrame(200));
    inner.audioSource.queuedDuration = 200;
    buffer.pauseNow();
    expect(inner.pausedCount).toBe(1);

    const interrupt = vi.fn(() => true);
    const fastPath = createBargeInFastPath({
      interrupt,
      classifyOverlap: overlapArbiterForSession('sess-bc', onEnv),
      onHoldFloor: overlapHoldFloorForSession(session, onEnv),
      unlabel: (t) => t,
    });
    fastPath.onAgentState({ newState: 'speaking' });
    fastPath.onSpokenText('Let us check your Thursday calendar before dinner.');

    // Low-energy cough / ambient impulse -> holds floor and resumes buffered audio losslessly
    fastPath.onVadSignal({ vadSpeechProb: 0.35, snrDb: 1.5, onsetDurationMs: 110 });
    expect(interrupt).not.toHaveBeenCalled();
    expect(inner.resumedCount).toBe(1);
    await settle();
    // Replayed the 200ms frame that was cleared during pause -> 3 frames total delivered to inner
    expect(inner.captured).toHaveLength(3);

    // Pause again and send a low-probability LiveKit overlap_decision + "mm-hmm" backchannel
    inner.audioSource.queuedDuration = 200;
    buffer.pauseNow();
    fastPath.onOverlapDecision({
      isInterruption: false,
      probability: 0.28,
      totalDurationInS: 0.24,
      vadSpeechProb: 0.85,
      snrDb: 12,
    });
    fastPath.onTranscript({ transcript: 'mm-hmm', isFinal: false });
    expect(interrupt).not.toHaveBeenCalled();
    expect(inner.resumedCount).toBe(2);
  });

  it('yields immediately (<120ms) on high-confidence acoustic onset and records exact delivered boundary for TASTE2 truncation', async () => {
    const onEnv = {
      FULL_DUPLEX_OVERLAP_ARBITER: 'on',
      TASTE2_BOUNDARY_TRUNCATION: 'on',
    };
    const agent = new voice.Agent({ instructions: 'You are Ferni.' });
    const inner = new FakeRoomOutput();
    const session = Object.assign(new EventEmitter(), {
      currentAgent: agent,
      output: { audio: null as voice.AudioOutput | null },
    });
    const buffer = new ResumeBufferOutput(inner, session);
    session.output.audio = buffer;

    const ledger = createDeliveredBoundaryLedger();
    const detachLedger = attachDeliveredBoundaryLedger(session, 'sess-barge-cut', ledger, onEnv);
    const detachCut = attachCutReplyHistory(
      session as never,
      { sessionId: 'sess-barge-cut' },
      onEnv
    );

    const fullReply = 'Let us check your calendar before calling Mia about Biscuit tonight.';
    ledger.beginReply('r-duplex', fullReply, 'sess-barge-cut');
    ledger.recordWordTimings('r-duplex', [
      { word: 'Let', startMs: 0, endMs: 120 },
      { word: 'us', startMs: 120, endMs: 220 },
      { word: 'check', startMs: 220, endMs: 400 },
      { word: 'your', startMs: 400, endMs: 540 },
      { word: 'calendar', startMs: 540, endMs: 920 },
      { word: 'before', startMs: 920, endMs: 1200 },
      { word: 'calling', startMs: 1200, endMs: 1480 },
      { word: 'Mia', startMs: 1480, endMs: 1680 },
      { word: 'about', startMs: 1680, endMs: 1880 },
      { word: 'Biscuit', startMs: 1880, endMs: 2150 },
      { word: 'tonight.', startMs: 2150, endMs: 2500 },
    ]);

    // TTS emitted 1000ms of audio into ResumeBufferOutput, but 460ms is still queued unplayed ->
    // exact delivered audio to caller's ear is 540ms ("Let us check your").
    await buffer.captureFrame(makeFrame(500));
    await buffer.captureFrame(makeFrame(500));
    inner.audioSource.queuedDuration = 460;
    ledger.advancePlayback('r-duplex', 1000);
    expect(buffer.deliveredPlaybackMs()).toBe(540);

    const logLines: Array<Record<string, unknown>> = [];
    const interrupt = vi.fn(() => {
      buffer.clearBuffer();
      return true;
    });
    const fastPath = createBargeInFastPath({
      interrupt,
      log: (fields) => logLines.push(fields),
      classifyOverlap: overlapArbiterForSession('sess-barge-cut', onEnv),
      onHoldFloor: overlapHoldFloorForSession(session, onEnv),
      onInterruptBoundary: boundaryRecorderForSession(session, 'sess-barge-cut', onEnv),
      unlabel: (t) => t,
    });

    const handle = voice.SpeechHandle.create();
    session.emit('speech_created', { speechHandle: handle, createdAt: 1000 });
    fastPath.onAgentState({ newState: 'speaking' });
    fastPath.onSpokenText(fullReply);

    // High-confidence sustained speech onset arrives via LiveKit overlap_decision + loud PCM
    const loudPcm = new Int16Array(1600).fill(9000);
    fastPath.onOverlapDecision({
      isInterruption: true,
      probability: 0.87,
      totalDurationInS: 0.095,
      vadSpeechProb: 0.94,
      speechInput: loudPcm,
    });

    expect(interrupt).toHaveBeenCalledTimes(1);
    expect(logLines[0]?.reason).toBe('genuine_interrupt');
    expect(Number(logLines[0]?.targetYieldMs)).toBeLessThan(120);

    // LiveKit finishes the interrupted SpeechHandle -> cut-reply-history truncates at pinned 540ms!
    const committed = llm.ChatMessage.create({
      role: 'assistant',
      content: fullReply,
      interrupted: true,
      createdAt: 1500,
    });
    const ctx = agent.chatCtx.copy();
    ctx.insert(committed);
    await agent.updateChatCtx(ctx);
    handle._itemAdded([committed]);
    handle.interrupt();
    handle._markDone();
    await settle();

    const assistantMsgs = agent.chatCtx.items.filter(
      (i): i is llm.ChatMessage => i.type === 'message' && i.role === 'assistant'
    );
    expect(assistantMsgs).toHaveLength(1);
    const msg = assistantMsgs[0];
    expect(msg?.textContent).toBe('Let us check your');
    expect(msg?.textContent).not.toContain('calendar');
    expect(msg?.textContent).not.toContain('Mia');

    const span = msg?.extra?.[PROVENANCE_SPAN_EXTRA] as ProvenanceSpan | undefined;
    expect(span?.playbackEndMs).toBe(540);
    expect(span?.truncated).toBe(true);

    detachCut();
    detachLedger();
  });

  describe('stale acoustic state expiry & defensive bounds', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('expires stale low-VAD cough state so a genuine transcript 1.5s later in the same reply still interrupts', () => {
      vi.useFakeTimers();
      vi.setSystemTime(200_000);
      const onEnv = { FULL_DUPLEX_OVERLAP_ARBITER: 'on' };
      const interrupt = vi.fn(() => true);
      const fastPath = createBargeInFastPath({
        interrupt,
        classifyOverlap: overlapArbiterForSession('sess-stale-cough', onEnv),
        unlabel: (t) => t,
      });

      fastPath.onAgentState({ newState: 'speaking' });
      fastPath.onSpokenText('Let us review your whole week together.');
      // Ambient cough / low-VAD impulse held without interrupting
      fastPath.onVadSignal({ vadSpeechProb: 0.25, snrDb: 1.0, onsetDurationMs: 110 });
      expect(interrupt).not.toHaveBeenCalled();

      // 1.5s later in the same reply, caller genuinely barges in with no acoustic fields on STT event
      vi.advanceTimersByTime(1500);
      fastPath.onTranscript({ transcript: 'Wait stop talking actually', isFinal: false });
      expect(interrupt).toHaveBeenCalledTimes(1);
    });

    it('resets acoustic state on fresh user speaking onset after a delayed low-SNR overlap decision and ignores agentEnded decisions', () => {
      vi.useFakeTimers();
      vi.setSystemTime(300_000);
      const onEnv = { FULL_DUPLEX_OVERLAP_ARBITER: 'on' };
      const interrupt = vi.fn(() => true);
      const fastPath = createBargeInFastPath({
        interrupt,
        classifyOverlap: overlapArbiterForSession('sess-delayed-overlap', onEnv),
        unlabel: (t) => t,
      });

      fastPath.onAgentState({ newState: 'speaking' });
      fastPath.onSpokenText('Here is what is on your calendar for tomorrow.');

      // Delayed low-SNR overlap decision arrives while caller is not speaking
      fastPath.onOverlapDecision({
        isInterruption: false,
        probability: 0.2,
        totalDurationInS: 0.15,
        vadSpeechProb: 0.3,
        snrDb: 0.5,
      });
      // Inconclusive agentEnded event must not poison state either
      fastPath.onOverlapDecision({
        agentEnded: true,
        isInterruption: false,
        probability: 0.05,
        vadSpeechProb: 0.1,
        snrDb: -5,
      });
      expect(interrupt).not.toHaveBeenCalled();

      // Shortly after (within TTL), caller starts a fresh speaking onset and says "Wait"
      vi.advanceTimersByTime(200);
      fastPath.onUserState({ newState: 'speaking' });
      fastPath.onTranscript({ transcript: 'Wait', isFinal: false });
      expect(interrupt).toHaveBeenCalledTimes(1);
    });

    it('clamps negative or non-finite overlap durations safely without producing NaN', () => {
      const verdict = classifyOverlap({
        transcript: 'Wait, stop please',
        agentSpokenText: 'Walking through your agenda.',
        overlapDurationMs: -250,
        onsetDurationMs: Number.NaN,
        elapsedSinceOnsetMs: Number.POSITIVE_INFINITY,
      });
      expect(verdict.shouldInterrupt).toBe(true);
      expect(Number.isFinite(verdict.targetYieldMs)).toBe(true);
      expect(verdict.targetYieldMs).toBeGreaterThanOrEqual(0);
      expect(verdict.targetYieldMs).toBeLessThan(120);
    });
  });
});
