/** Track 3 — Moonshot 5: Direct Rust WebRTC Hard-Flush -> DeliveredBoundaryLedger Tests. */

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { llm, voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => ({ info: [] as unknown[], warn: [] as unknown[] }));

vi.mock('../../../utils/safe-logger.js', () => {
  const make = (mod = 'default'): Record<string, unknown> => ({
    debug: vi.fn(),
    info: vi.fn((f: unknown, m?: unknown) => logCalls.info.push({ mod, f, m })),
    warn: vi.fn((f: unknown, m?: unknown) => logCalls.warn.push({ mod, f, m })),
    error: vi.fn(),
    child: (o?: { module?: string }) => make(o?.module ?? mod),
  });
  return {
    getLogger: () => make(),
    createLogger: (o?: { module?: string } | string) =>
      make(typeof o === 'string' ? o : (o?.module ?? 'unknown')),
  };
});

import {
  PROVENANCE_SPAN_EXTRA,
  attachDeliveredBoundaryLedger,
  createDeliveredBoundaryLedger,
  type ProvenanceSpan,
  type WordTimingEntry,
} from '../../../speech/turn-taking/index.js';
import { attachCutReplyHistory } from '../../shared/cut-reply-history.js';
import {
  commitHardFlushBoundary,
  computeHardFlushDeliveredMs,
  flushDirectWebRtcSource,
  flushDirectWebRtcSourceWithReceipt,
  type DirectClearableAudioSource,
} from '../direct-rust-webrtc-output.js';
import { executeFastBargeInFlush } from '../duplex-barge-in-flush.js';
import { DuplexMixerOutput } from '../duplex-mixer-output.js';
import { ResumeBufferOutput } from '../resume-buffer.js';
import { boundaryRecorderForSession } from '../turn-taking-wiring.js';

const ON_ENV = { DIRECT_RUST_WEBRTC_OUTPUT: 'on', TASTE2_BOUNDARY_TRUNCATION: 'on' };
const REPLY_TEXT =
  'We checked Thursday morning, and we were about to remind Mia about Biscuit tonight.';
const WORD_TIMINGS: readonly WordTimingEntry[] =
  'We:0:100 checked:100:260 Thursday:260:520 morning,:520:740 and:740:840 we:840:920 were:920:1040 about:1040:1180 to:1180:1240 remind:1240:1460 Mia:1460:1620 about:1620:1760 Biscuit:1760:1960 tonight.:1960:2200'
    .split(' ')
    .map((r) => {
      const [word = '', s, e] = r.split(':');
      return { word, startMs: Number(s), endMs: Number(e) };
    });

const settle = () => new Promise<void>((r) => { setTimeout(r, 0); }); // prettier-ignore
const makeFrame = (ms: number) => {
  const n = Math.round((ms * 24_000) / 1000);
  return new AudioFrame(new Int16Array(n), 24_000, 1, n);
};

function makeStatefulSource(initialQueuedMs: number) {
  let queued = initialQueuedMs;
  const clearSpy = vi.fn(() => { queued = 0; }); // prettier-ignore
  const source: DirectClearableAudioSource = { get queuedDuration() { return queued; }, clearQueue: clearSpy }; // prettier-ignore
  return { source, clearSpy };
}

class FakeRoomOutput extends voice.AudioOutput {
  readonly audioSource: DirectClearableAudioSource;
  constructor(initialQueuedMs: number) {
    super(24_000, undefined, { pause: true });
    this.audioSource = makeStatefulSource(initialQueuedMs).source;
  }
  async captureFrame(frame: AudioFrame): Promise<void> { await super.captureFrame(frame); } // prettier-ignore
  override pause(): void { this.audioSource.clearQueue?.(); } // prettier-ignore
  clearBuffer(): void { this.audioSource.clearQueue?.(); } // prettier-ignore
}

const makeLedger = (id: string, text = REPLY_TEXT, timings = WORD_TIMINGS, emittedMs = 0) => {
  const ledger = createDeliveredBoundaryLedger();
  ledger.beginReply(id, text, `sess-${id}`);
  ledger.recordWordTimings(id, timings);
  if (emittedMs > 0) ledger.advancePlayback(id, emittedMs);
  return ledger;
};

const makePlane = () =>
  ({
    flags: { vocalEntrainment: false, duplexAudioMixer: true },
    pushReferenceFrame: vi.fn(),
    setOverlapState: vi.fn(),
  }) as unknown as ConstructorParameters<typeof DuplexMixerOutput>[1];

describe('Direct Rust WebRTC Hard-Flush -> DeliveredBoundaryLedger', () => {
  beforeEach(() => {
    logCalls.info.length = 0;
    logCalls.warn.length = 0;
  });

  it('verifies @livekit/rtc-node AudioSource.queuedDuration operates in milliseconds (ms)', () => {
    const rtcEntry = createRequire(import.meta.url).resolve('@livekit/rtc-node');
    const src = readFileSync(rtcEntry.replace(/index\.(c?js|mjs)$/, 'audio_source.cjs'), 'utf8');
    expect(src).toContain('BigInt(1e6)');
    expect(src).toContain('frame.samplesPerChannel / frame.sampleRate * 1e3');
    expect(src).toContain('get queuedDuration()');
  });

  it('captures flushedQueuedMs BEFORE clearQueue() resets queuedDuration to 0', () => {
    const { source, clearSpy } = makeStatefulSource(320);
    const on = { DIRECT_RUST_WEBRTC_OUTPUT: 'on' };
    expect(flushDirectWebRtcSourceWithReceipt(source, on)).toEqual({
      flushed: true,
      flushedQueuedMs: 320,
    });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(source.queuedDuration).toBe(0);
    expect(flushDirectWebRtcSource(source, on)).toBe(true);
    expect(flushDirectWebRtcSource(source, {})).toBe(false);
  });

  it.each([
    { queuedMs: 80, emittedMs: 820, expectedMs: 740, dropped: ['and', 'Mia', 'Biscuit'] },
    { queuedMs: 320, emittedMs: 1060, expectedMs: 740, dropped: ['and', 'Mia', 'Biscuit'] },
    { queuedMs: 600, emittedMs: 1120, expectedMs: 520, dropped: ['morning', 'Mia', 'Biscuit'] },
  ])(
    'achieves 0% unheard-tail leakage for $queuedMs ms queued buffer on multi-clause barge-in',
    ({ queuedMs, emittedMs, expectedMs, dropped }) => {
      const ledger = makeLedger('r-multi', REPLY_TEXT, WORD_TIMINGS, emittedMs);
      const { source } = makeStatefulSource(queuedMs);
      const res = commitHardFlushBoundary({ audioSource: source, ledger, replyId: 'r-multi', emittedPlaybackMs: emittedMs, sessionId: 'sess-multi', env: ON_ENV }); // prettier-ignore
      expect(res).toMatchObject({ flushed: true, flushedQueuedMs: queuedMs, deliveredMs: expectedMs }); // prettier-ignore
      expect(source.queuedDuration).toBe(0);
      expect(res.truncation?.playbackMs).toBe(expectedMs);
      const { truncation } = res;
      expect(truncation).toBeDefined();
      if (!truncation) return;
      for (const word of dropped) {
        expect(truncation.deliveredText).not.toContain(word);
        expect(truncation.unspokenTail).toContain(word);
      }
      expect(res.unheardWordCount).toBe(truncation.totalWordCount - truncation.deliveredWordCount);
      expect(res.unheardWordCount).toBeGreaterThan(0);
    }
  );

  it('truncates mid-word at exact syllable boundary after subtracting flushed queued ms', () => {
    const ledger = makeLedger('r-syl', 'I was remembering everything about Thursday.', [
      { word: 'I', startMs: 0, endMs: 100 },
      { word: 'was', startMs: 100, endMs: 240 },
      { word: 'remembering', startMs: 240, endMs: 840 },
      { word: 'everything', startMs: 840, endMs: 1300 },
    ]);
    const res = commitHardFlushBoundary({ audioSource: makeStatefulSource(320).source, ledger, replyId: 'r-syl', emittedPlaybackMs: 870, env: ON_ENV }); // prettier-ignore
    expect(res.deliveredMs).toBe(550);
    expect(res.truncation?.truncatedMidWord).toBe(true);
    expect(res.truncation?.deliveredText.startsWith('I was re')).toBe(true);
    expect(res.truncation?.deliveredText).not.toContain('remembering');
    expect(res.truncation?.unspokenTail).toContain('everything');
  });

  it('wires DuplexMixerOutput -> ResumeBufferOutput -> ledger -> chatCtx with zero PII logs', async () => {
    const agent = new voice.Agent({ instructions: 'You are Ferni.' });
    const session = Object.assign(new EventEmitter(), {
      currentAgent: agent,
      output: { audio: null as voice.AudioOutput | null },
    });
    const mixer = new DuplexMixerOutput(
      new ResumeBufferOutput(new FakeRoomOutput(320), session),
      makePlane(),
      null,
      'sess-e2e'
    );
    session.output.audio = mixer;

    const ledger = makeLedger('r-e2e', REPLY_TEXT, WORD_TIMINGS, 1060);
    const detachLedger = attachDeliveredBoundaryLedger(session, 'sess-e2e', ledger, ON_ENV);
    const detachCut = attachCutReplyHistory(session as never, { sessionId: 'sess-e2e' }, ON_ENV);
    await mixer.captureFrame(makeFrame(530));
    await mixer.captureFrame(makeFrame(530));

    const handle = voice.SpeechHandle.create();
    session.emit('speech_created', { speechHandle: handle, createdAt: 1000 });
    expect(mixer.immediateYieldFlush(ON_ENV)).toMatchObject({ flushed: true, flushedQueuedMs: 320, deliveredMs: 740 }); // prettier-ignore
    expect(mixer.getLastHardFlushBoundary()?.truncation?.deliveredText).toBe('We checked Thursday morning,'); // prettier-ignore

    const committed = llm.ChatMessage.create({ role: 'assistant', content: REPLY_TEXT, interrupted: true, createdAt: 1500 }); // prettier-ignore
    const ctx = agent.chatCtx.copy();
    ctx.insert(committed);
    await agent.updateChatCtx(ctx);
    handle._itemAdded([committed]);
    handle.interrupt();
    handle._markDone();
    await settle();

    const msg = agent.chatCtx.items.find(
      (i): i is llm.ChatMessage => i.type === 'message' && i.role === 'assistant'
    );
    expect(msg?.textContent).toBe('We checked Thursday morning,');
    expect(msg?.textContent).not.toContain('Mia');
    expect((msg?.extra?.[PROVENANCE_SPAN_EXTRA] as ProvenanceSpan | undefined)?.playbackEndMs).toBe(740); // prettier-ignore

    const logs = JSON.stringify([...logCalls.info, ...logCalls.warn]);
    expect(logs).toContain('DIRECT_WEBRTC_HARD_FLUSH_BOUNDARY');
    for (const pii of ['Mia', 'Biscuit', 'Thursday', 'morning']) expect(logs).not.toContain(pii);
    detachCut();
    detachLedger();
  });

  it('subtracts queuedDuration in boundaryRecorderForSession without ResumeBufferOutput', () => {
    const session = Object.assign(new EventEmitter(), {
      output: { audio: new FakeRoomOutput(320) },
    });
    const ledger = makeLedger('r-dir', REPLY_TEXT, WORD_TIMINGS, 1060);
    const detach = attachDeliveredBoundaryLedger(session, 'sess-dir', ledger, ON_ENV);
    boundaryRecorderForSession(session, 'sess-dir', ON_ENV)?.();
    expect(ledger.truncateAtPlayback('r-dir')).toMatchObject({ playbackMs: 740, deliveredText: 'We checked Thursday morning,' }); // prettier-ignore
    detach();
  });

  it('handles edge cases: clamp to 0, NaN/Infinity/missing, flag-off, missing replyId, throw', () => {
    expect(computeHardFlushDeliveredMs(200, 600)).toBe(0);
    expect(computeHardFlushDeliveredMs(Number.NaN, 100)).toBe(0);
    expect(computeHardFlushDeliveredMs(500, Number.POSITIVE_INFINITY)).toBe(500);
    expect(computeHardFlushDeliveredMs(500, -120)).toBe(500);

    const ledger = makeLedger('r-edge');
    const clamped = commitHardFlushBoundary({ audioSource: makeStatefulSource(600).source, ledger, replyId: 'r-edge', emittedPlaybackMs: 200, env: ON_ENV }); // prettier-ignore
    expect(clamped).toMatchObject({ deliveredMs: 0, flushedQueuedMs: 600 });
    expect(clamped.truncation?.deliveredText).toBe('');

    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -40, undefined]) {
      expect(flushDirectWebRtcSourceWithReceipt({ queuedDuration: bad, clearQueue: vi.fn() }, { DIRECT_RUST_WEBRTC_OUTPUT: 'on' })).toEqual({ flushed: true, flushedQueuedMs: 0 }); // prettier-ignore
    }

    const offSrc = makeStatefulSource(320);
    const offRes = commitHardFlushBoundary({ audioSource: offSrc.source, ledger, replyId: 'r-edge', emittedPlaybackMs: 800, env: {} }); // prettier-ignore
    expect(offRes.flushed).toBe(false);
    expect(offRes.truncation).toBeUndefined();
    expect(offSrc.clearSpy).not.toHaveBeenCalled();

    const noReply = commitHardFlushBoundary({ audioSource: makeStatefulSource(160).source, ledger: createDeliveredBoundaryLedger(), emittedPlaybackMs: 500, env: ON_ENV }); // prettier-ignore
    expect(noReply).toMatchObject({ flushed: true, flushedQueuedMs: 160, deliveredMs: 340 });
    expect(noReply.truncation).toBeUndefined();

    const throwRes = commitHardFlushBoundary({
      audioSource: { queuedDuration: 240, clearQueue: () => { throw new Error('ffi closed'); } }, // prettier-ignore
      ledger,
      replyId: 'r-edge',
      emittedPlaybackMs: 900,
      env: ON_ENV,
    });
    expect(throwRes).toMatchObject({ flushed: false, flushedQueuedMs: 0 });
    expect(throwRes.truncation).toBeUndefined();
  });

  it('keeps first-pinned 740 ms boundary across follow-up SDK clearBuffer() and boundaryRecorderForSession()', async () => {
    const fastEnv = { ...ON_ENV, DUPLEX_FAST_BARGE_IN_FLUSH: 'on' };
    // Repro 1 (no ResumeBufferOutput): immediateYieldFlush -> follow-up SDK clearBuffer()
    const s1 = new EventEmitter();
    const mixer1 = new DuplexMixerOutput(new FakeRoomOutput(320), makePlane(), null, 'sess-r1');
    const ledger1 = makeLedger('r1', REPLY_TEXT, WORD_TIMINGS, 1060);
    const detach1 = attachDeliveredBoundaryLedger(s1, 'sess-r1', ledger1, ON_ENV);
    await mixer1.captureFrame(makeFrame(530));
    await mixer1.captureFrame(makeFrame(530));
    executeFastBargeInFlush(mixer1, { interrupt: () => mixer1.clearBuffer(ON_ENV) }, fastEnv);
    expect(ledger1.truncateAtPlayback('r1')).toMatchObject({ playbackMs: 740, deliveredText: 'We checked Thursday morning,' }); // prettier-ignore
    expect(mixer1.getLastHardFlushBoundary()?.deliveredMs).toBe(740);
    const hardFlushLogs = () =>
      logCalls.info.filter((e) => (e as { m?: unknown }).m === 'DIRECT_WEBRTC_HARD_FLUSH_BOUNDARY');
    expect(hardFlushLogs()).toHaveLength(1);
    await mixer1.captureFrame(makeFrame(20)); // New reply resets lastHardFlushBoundary
    expect(mixer1.getLastHardFlushBoundary()).toBeUndefined();
    detach1();

    // Repro 2 (with ResumeBufferOutput): immediateYieldFlush -> inner.clearBuffer() -> boundaryRecorderForSession()
    logCalls.info.length = 0;
    const s2 = Object.assign(new EventEmitter(), { output: { audio: null as voice.AudioOutput | null } }); // prettier-ignore
    const mixer2 = new DuplexMixerOutput(new ResumeBufferOutput(new FakeRoomOutput(320), s2), makePlane(), null, 'sess-r2'); // prettier-ignore
    s2.output.audio = mixer2;
    const ledger2 = makeLedger('r2', REPLY_TEXT, WORD_TIMINGS, 1060);
    const detach2 = attachDeliveredBoundaryLedger(s2, 'sess-r2', ledger2, ON_ENV);
    await mixer2.captureFrame(makeFrame(530));
    await mixer2.captureFrame(makeFrame(530));
    executeFastBargeInFlush(mixer2, { interrupt: () => { mixer2.clearBuffer(ON_ENV); boundaryRecorderForSession(s2, 'sess-r2', ON_ENV)?.(); } }, fastEnv); // prettier-ignore
    expect(ledger2.pinnedBoundaryMs('r2')).toBe(740);
    expect(ledger2.truncateAtPlayback('r2')).toMatchObject({ playbackMs: 740, deliveredText: 'We checked Thursday morning,' }); // prettier-ignore
    expect(commitHardFlushBoundary({ audioSource: makeStatefulSource(0).source, ledger: ledger2, replyId: 'r2', emittedPlaybackMs: 0, env: ON_ENV })).toMatchObject({ deliveredMs: 740 }); // prettier-ignore
    expect(hardFlushLogs()).toHaveLength(1);
    detach2();
  });
});
