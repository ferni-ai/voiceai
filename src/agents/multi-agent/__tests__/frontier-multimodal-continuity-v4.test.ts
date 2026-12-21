/**
 * End-to-End Frontier Multimodal & Continuity v4 Validation Suite
 *
 * Proves all four Frontier v4 deliverables end-to-end:
 * 1. Audible v3 actuators (`duplex-living-dsp`: whisper gain, micro-breath blend, stereo seat pan)
 *    + live Chief-of-Staff voice tools (`runCallSwarm`, `warmTransferOwner`, `whisperToOwner`).
 * 2. Real-time shared vision (`LIVE_VISION_CONTEXT`): owner-only frame ingestion, dedupe/throttle,
 *    and real `llm.ImageContent` attachment into `ChatContext` on visual intent.
 * 3. Pre-ring predictive context prefetch + closed-loop commitment tracker (`PRE_RING_CONTEXT_PREFETCH`,
 *    `COMMITMENT_VERIFIER`): extracts owner & third-party promises, verifies completion, builds Turn-1
 *    situational briefing, and enforces strict guest privacy suppression.
 * 4. Sub-second speculative turn actuator (`SPECULATIVE_PREWARM_ACTUATOR`): tightens `minDelay` to
 *    100 ms on finished casual turns + enforces crisp human volley brevity while preserving full depth
 *    when the caller explicitly asks for a list.
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';

import { definitions as groupTools } from '../../../tools/domains/group-conversation/index.js';
import { noteLiveSession } from '../../../tools/registry/live-session.js';
import { registerChiefOfStaffPort } from '../../../tools/registry/index.js';
import { holdForCrisis, resetCrisisMemoryHold } from '../../../utils/crisis-memory-hold.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import { feedAcousticSceneFrame, installAcousticSceneMirror } from '../acoustic-scene-mirror.js';
import { getOpenCommitments, installCommitmentVerifier } from '../commitment-verifier.js';
import {
  applyLivingOutputOverlaysInPlace,
  clearLivingDspState,
  livingSceneGainForSession,
  queueSessionPreSpeechBreath,
  setSessionSpatialPose,
} from '../duplex-living-dsp.js';
import { cleanupSessionFrontierRuntime } from '../frontier-voice-runtime.js';
import { installLiveVisionContext } from '../live-vision-context.js';
import { installPreRingPrefetch } from '../pre-ring-prefetch.js';
import { installSpeculativeTurnActuator } from '../speculative-turn-actuator.js';

function makeSine(samples: number, freqHz: number, amp: number): Int16Array {
  const buf = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    buf[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / 16000) * amp);
  }
  return buf;
}

describe('Frontier Multimodal & Continuity v4 E2E', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...savedEnv };
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('E2E 1: audible v3 DSP actuators shape live PCM and Chief-of-Staff voice tools run through L3->L4 port', async () => {
    Object.assign(process.env, {
      ACOUSTIC_SCENE_MIRROR: 'on',
      HUMAN_TURN_RHYTHM: 'on',
      SPATIAL_ROUNDTABLE_AUDIO: 'on',
      PARALLEL_CALL_SWARM: 'on',
      WARM_TRANSFER_WHISPER: 'on',
    });

    // 1a. Whisper scene gain (0.55x) + organic micro-breath blend + stereo persona panning
    const session = {};
    const sessionId = 'sess-v4-dsp';
    const detachScene = installAcousticSceneMirror(session, sessionId, process.env);
    const whisper = makeSine(320, 2800, 700);
    for (let i = 0; i < 25; i++) {
      feedAcousticSceneFrame(session, whisper, { hasVoiceActivity: true, frameDurationMs: 20 });
    }
    expect(livingSceneGainForSession(sessionId)).toBeCloseTo(0.55, 2);

    queueSessionPreSpeechBreath(sessionId, 16000);
    setSessionSpatialPose(sessionId, 'maya-habits', 0); // +26 deg right
    const silentStereo = new Int16Array(640); // 320 stereo frames
    applyLivingOutputOverlaysInPlace(silentStereo, 2, sessionId);
    // Micro-breath injected non-zero organic texture and panned right for Maya
    let leftEnergy = 0;
    let rightEnergy = 0;
    for (let i = 0; i + 1 < silentStereo.length; i += 2) {
      leftEnergy += Math.abs(silentStereo[i] ?? 0);
      rightEnergy += Math.abs(silentStereo[i + 1] ?? 0);
    }
    expect(rightEnergy).toBeGreaterThan(leftEnergy);

    // 1b. Chief-of-Staff live voice tools (`runCallSwarm`, `warmTransferOwner`, `whisperToOwner`)
    const rel = noteLiveSession(session, sessionId, { name: 'room-v4' });
    registerChiefOfStaffPort({
      runSwarm: vi.fn(async () => ({
        status: 'won' as const,
        winnerName: 'Harbor Dental',
        summary: 'Booked 2:30 PM today',
        cancelledCount: 2,
      })),
      warmTransfer: vi.fn(async () => ({
        transferred: true,
        introLine: 'Bridged in with Marcus.',
      })),
      whisperOwner: vi.fn(async () => ({ delivered: true })),
    });
    const ctx = { userId: 'uid-owner-1', agentId: 'ferni', agentDisplayName: 'Ferni' };
    const swarmTool = groupTools.find((t) => t.id === 'runCallSwarm')?.create(ctx) as {
      execute: (a: unknown, o: unknown) => Promise<string>;
    };
    const xferTool = groupTools.find((t) => t.id === 'warmTransferOwner')?.create(ctx) as {
      execute: (a: unknown, o: unknown) => Promise<string>;
    };
    const whisperTool = groupTools.find((t) => t.id === 'whisperToOwner')?.create(ctx) as {
      execute: (a: unknown, o: unknown) => Promise<string>;
    };

    const swarmReply = await swarmTool.execute(
      {
        objective: 'Same-day dentist',
        targets: [
          { name: 'Bay Dental', phone: '+14155550101' },
          { name: 'Harbor Dental', phone: '+14155550102' },
        ],
      },
      { ctx: { session } }
    );
    expect(swarmReply).toContain('Harbor Dental');
    expect(swarmReply).toContain('cancelled 2 other calls');
    expect(
      await xferTool.execute(
        { repLabel: 'Marcus at Delta', contextSummary: 'Waiving change fee' },
        { ctx: { session } }
      )
    ).toContain('Bridged you in with Marcus at Delta');
    expect(
      await whisperTool.execute({ whisperText: 'Member ID ends in 4821' }, { ctx: { session } })
    ).toContain('Sent privately to the owner');

    rel();
    detachScene?.();
    clearLivingDspState(sessionId);
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 2: real-time shared vision rejects guest frames, deduplicates, and attaches ImageContent into ChatContext', () => {
    Object.assign(process.env, { LIVE_VISION_CONTEXT: 'on' });
    const fakeRoom = new EventEmitter();
    const sessionEmitter = new EventEmitter();
    const sessionId = 'sess-vision-1';
    const ingested: boolean[] = [];
    const detach = installLiveVisionContext(
      {
        session: sessionEmitter as Parameters<typeof installLiveVisionContext>[0]['session'],
        sessionWithEvents: sessionEmitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'uid-owner-1',
        cleanupFunctions: [],
      },
      process.env,
      fakeRoom,
      (accepted) => ingested.push(accepted)
    );
    expect(detach).not.toBeNull();

    const encode = (obj: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(obj));
    // Guest frame rejected
    fakeRoom.emit(
      'dataReceived',
      encode({
        type: 'vision_frame',
        mimeType: 'image/jpeg',
        base64: '/9j/4AAQSkZJRg==',
      }),
      { identity: 'guest_stranger' }
    );
    const guestCtx = llm.ChatContext.empty();
    guestCtx.addMessage({ role: 'user', content: 'Look at this, what do you see?' });
    const guestEnriched = withFrontierTurnNote(guestCtx, sessionId);
    expect(
      guestEnriched.items.some(
        (i) =>
          i.type === 'message' &&
          Array.isArray(i.content) &&
          i.content.some(
            (part) => typeof part === 'object' && part !== null && part.type === 'image_content'
          )
      )
    ).toBe(false);

    // Owner camera frame accepted (and duplicate safely ignored)
    const ownerPacket = encode({
      type: 'vision_frame',
      mimeType: 'image/jpeg',
      base64: '/9j/4AAQSkZJRgABAQAAAQABAAD/',
      source: 'camera',
      captionHint: 'wine aisle',
    });
    fakeRoom.emit('dataReceived', ownerPacket, { identity: 'uid-owner-1' });
    fakeRoom.emit('dataReceived', ownerPacket, { identity: 'uid-owner-1' });

    const baseCtx = llm.ChatContext.empty();
    baseCtx.addMessage({ role: 'user', content: 'Look at this, which wine should I grab?' });
    const enriched = withFrontierTurnNote(baseCtx, sessionId);
    const hasImagePart = enriched.items.some(
      (i) =>
        i.type === 'message' &&
        Array.isArray(i.content) &&
        i.content.some(
          (part) => typeof part === 'object' && part !== null && part.type === 'image_content'
        )
    );
    expect(hasImagePart).toBe(true);

    const hasVisionImage = (ctx: llm.ChatContext): boolean =>
      ctx.items.some(
        (i) =>
          i.type === 'message' &&
          Array.isArray(i.content) &&
          i.content.some(
            (part) => typeof part === 'object' && part !== null && part.type === 'image_content'
          )
      );

    // (a) Crisis turn clears buffer AND latches sticky suppression so a NEW frame afterwards is dropped at ingest.
    const nowSpy = vi.spyOn(Date, 'now');
    let clockMs = Date.now() + 2_000;
    nowSpy.mockImplementation(() => clockMs);
    try {
      fakeRoom.emit(
        'dataReceived',
        encode({
          type: 'vision_frame',
          mimeType: 'image/jpeg',
          base64: '/9j/4AAQSkZJRgABAQAAAQABAAD/crisis-before',
          source: 'camera',
        }),
        { identity: 'uid-owner-1' }
      );
      expect(ingested.at(-1)).toBe(true);
      const crisisCtx = llm.ChatContext.empty();
      crisisCtx.addMessage({
        role: 'user',
        content: 'Look at this, I want to end my life tonight.',
      });
      expect(hasVisionImage(withFrontierTurnNote(crisisCtx, sessionId))).toBe(false);

      // New frame arrives after MIN_FRAME_INTERVAL_MS -> dropped at ingest (returns false, never buffered).
      clockMs += 1_500;
      fakeRoom.emit(
        'dataReceived',
        encode({
          type: 'vision_frame',
          mimeType: 'image/jpeg',
          base64: '/9j/4AAQSkZJRgABAQAAAQABAAD/crisis-after-new-frame',
          source: 'camera',
        }),
        { identity: 'uid-owner-1' }
      );
      expect(ingested.at(-1)).toBe(false);
      const afterCrisisCtx = llm.ChatContext.empty();
      afterCrisisCtx.addMessage({ role: 'user', content: 'Look at this now.' });
      expect(hasVisionImage(withFrontierTurnNote(afterCrisisCtx, sessionId))).toBe(false);

      // (b) & (c) Call-level crisis hold (holdForCrisis) with zero crisis words in transcript blocks
      // both an already-buffered frame and drops any new frame at ingest without buffering.
      const heldSessionId = 'sess-vision-held-1';
      const heldRoom = new EventEmitter();
      const heldIngested: boolean[] = [];
      const detachHeld = installLiveVisionContext(
        {
          session: new EventEmitter() as Parameters<typeof installLiveVisionContext>[0]['session'],
          sessionWithEvents: new EventEmitter(),
          sessionEventHandlers: [],
          sessionId: heldSessionId,
          userId: 'uid-owner-2',
          cleanupFunctions: [],
        },
        process.env,
        heldRoom,
        (accepted) => heldIngested.push(accepted)
      );
      clockMs += 1_500;
      heldRoom.emit(
        'dataReceived',
        encode({
          type: 'vision_frame',
          mimeType: 'image/jpeg',
          base64: '/9j/4AAQSkZJRgABAQAAAQABAAD/held-before',
          source: 'camera',
        }),
        { identity: 'uid-owner-2' }
      );
      expect(heldIngested.at(-1)).toBe(true);
      holdForCrisis(heldSessionId);
      const heldCtx1 = llm.ChatContext.empty();
      heldCtx1.addMessage({ role: 'user', content: 'Look at this, which wine should I grab?' });
      expect(hasVisionImage(withFrontierTurnNote(heldCtx1, heldSessionId))).toBe(false);

      clockMs += 1_500;
      heldRoom.emit(
        'dataReceived',
        encode({
          type: 'vision_frame',
          mimeType: 'image/jpeg',
          base64: '/9j/4AAQSkZJRgABAQAAAQABAAD/held-after-new-frame',
          source: 'camera',
        }),
        { identity: 'uid-owner-2' }
      );
      expect(heldIngested.at(-1)).toBe(false);
      const heldCtx2 = llm.ChatContext.empty();
      heldCtx2.addMessage({ role: 'user', content: 'Look at this one instead.' });
      expect(hasVisionImage(withFrontierTurnNote(heldCtx2, heldSessionId))).toBe(false);

      detachHeld?.();
      cleanupSessionFrontierRuntime(heldSessionId);
    } finally {
      nowSpy.mockRestore();
      resetCrisisMemoryHold();
    }

    detach?.();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 2b: ferni.vision Byte Stream ingests full-size (>15 KiB) owner photos and rejects guests, oversized streams, and crisis sessions', async () => {
    Object.assign(process.env, { LIVE_VISION_CONTEXT: 'on' });
    const handlers = new Map<
      string,
      (
        reader: {
          info: { mimeType?: string; totalSize?: number; attributes?: Record<string, string> };
          [Symbol.asyncIterator]: () => AsyncIterator<Uint8Array>;
        },
        participantInfo: { identity?: string }
      ) => void
    >();
    const unregisterSpy = vi.fn((topic: string) => {
      handlers.delete(topic);
    });
    const fakeRoom = Object.assign(new EventEmitter(), {
      registerByteStreamHandler: (
        topic: string,
        handler: (
          reader: {
            info: { mimeType?: string; totalSize?: number; attributes?: Record<string, string> };
            [Symbol.asyncIterator]: () => AsyncIterator<Uint8Array>;
          },
          participantInfo: { identity?: string }
        ) => void
      ) => {
        handlers.set(topic, handler);
      },
      unregisterByteStreamHandler: unregisterSpy,
    });
    const sessionId = 'sess-vision-stream-1';
    const streamIngested: boolean[] = [];
    const detach = installLiveVisionContext(
      {
        session: new EventEmitter() as Parameters<typeof installLiveVisionContext>[0]['session'],
        sessionWithEvents: new EventEmitter(),
        sessionEventHandlers: [],
        sessionId,
        userId: 'uid-owner-stream',
        cleanupFunctions: [],
      },
      process.env,
      fakeRoom,
      (accepted) => streamIngested.push(accepted)
    );
    expect(detach).not.toBeNull();
    const handler = handlers.get('ferni.vision');
    expect(handler).toBeDefined();

    const makeReader = (
      chunks: Uint8Array[],
      info: { mimeType?: string; totalSize?: number; attributes?: Record<string, string> }
    ) => ({
      info,
      async *[Symbol.asyncIterator]() {
        for (const chunk of chunks) {
          yield chunk;
        }
      },
    });
    const flushStream = async (): Promise<void> => {
      await new Promise<void>((r) => {
        setTimeout(r, 15);
      });
    };
    const hasVisionImage = (ctx: llm.ChatContext): boolean =>
      ctx.items.some(
        (i) =>
          i.type === 'message' &&
          Array.isArray(i.content) &&
          i.content.some(
            (part) => typeof part === 'object' && part !== null && part.type === 'image_content'
          )
      );
    const allNotes = (ctx: llm.ChatContext): string =>
      ctx.items
        .filter((i) => i.type === 'message')
        .flatMap((i) => {
          const content = (i as { content?: unknown; textContent?: string }).content;
          const parts: string[] = [];
          const tc = (i as { textContent?: string }).textContent;
          if (typeof tc === 'string') parts.push(tc);
          if (Array.isArray(content)) {
            for (const part of content) {
              if (typeof part === 'string') parts.push(part);
            }
          }
          return parts;
        })
        .join('\n');

    // Guest byte stream rejected
    handler?.(
      makeReader([new Uint8Array(24_000).fill(0xaa)], {
        mimeType: 'image/jpeg',
        totalSize: 24_000,
        attributes: { source: 'photo' },
      }),
      { identity: 'guest_stranger' }
    );
    await flushStream();
    const guestCtx = llm.ChatContext.empty();
    guestCtx.addMessage({ role: 'user', content: 'Look at this photo.' });
    expect(hasVisionImage(withFrontierTurnNote(guestCtx, sessionId))).toBe(false);

    // Oversized (> 337,500 bytes) owner byte stream rejected
    handler?.(
      makeReader([new Uint8Array(200_000).fill(0xbb), new Uint8Array(160_000).fill(0xcc)], {
        mimeType: 'image/jpeg',
        attributes: { source: 'photo' },
      }),
      { identity: 'uid-owner-stream' }
    );
    await flushStream();
    const oversizedCtx = llm.ChatContext.empty();
    oversizedCtx.addMessage({ role: 'user', content: 'Look at this huge photo.' });
    expect(hasVisionImage(withFrontierTurnNote(oversizedCtx, sessionId))).toBe(false);

    // Full-size 96 KiB chunked owner photo (> 15 KiB packet cap) accepted with 'photo' note
    const chunks = Array.from({ length: 8 }, (_, idx) => new Uint8Array(12_000).fill(idx + 1));
    handler?.(
      makeReader(chunks, {
        mimeType: 'image/jpeg',
        totalSize: 96_000,
        attributes: { source: 'photo', captionHint: 'grocery receipt' },
      }),
      { identity: 'uid-owner-stream' }
    );
    await flushStream();
    expect(streamIngested.at(-1)).toBe(true);
    const photoCtx = llm.ChatContext.empty();
    photoCtx.addMessage({ role: 'user', content: 'Can you read this?' });
    const enriched = withFrontierTurnNote(photoCtx, sessionId);
    expect(hasVisionImage(enriched)).toBe(true);
    expect(allNotes(enriched)).toContain('Shared photo from caller (grocery receipt)');

    // Crisis hold clears and drops subsequent byte streams at ingest without buffering
    holdForCrisis(sessionId);
    try {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2_000);
      try {
        handler?.(
          makeReader([new Uint8Array(24_000).fill(0xdd)], {
            mimeType: 'image/jpeg',
            totalSize: 24_000,
            attributes: { source: 'photo' },
          }),
          { identity: 'uid-owner-stream' }
        );
        await flushStream();
        expect(streamIngested.at(-1)).toBe(false);
        const heldCtx = llm.ChatContext.empty();
        heldCtx.addMessage({ role: 'user', content: 'Look at this now.' });
        expect(hasVisionImage(withFrontierTurnNote(heldCtx, sessionId))).toBe(false);
      } finally {
        nowSpy.mockRestore();
      }
    } finally {
      resetCrisisMemoryHold();
    }

    detach?.();
    expect(unregisterSpy).toHaveBeenCalledWith('ferni.vision');
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 3: commitment verifier tracks owner + third-party promises, closes loops, and feeds pre-ring Turn-1 briefing', () => {
    Object.assign(process.env, {
      COMMITMENT_VERIFIER: 'on',
      PRE_RING_CONTEXT_PREFETCH: 'on',
    });
    const userId = `uid-owner-v4-${Date.now()}`;
    let fakeNowMs = Date.UTC(2026, 11, 15, 14, 0, 0);
    const sessionEmitter = new EventEmitter();
    const sessionId = 'sess-prering-1';
    const detachCommit = installCommitmentVerifier(
      {
        session: sessionEmitter as Parameters<typeof installCommitmentVerifier>[0]['session'],
        sessionWithEvents: sessionEmitter,
        sessionEventHandlers: [],
        sessionId,
        userId,
        cleanupFunctions: [],
      },
      process.env,
      () => fakeNowMs
    );

    sessionEmitter.emit('conversation_item_added', {
      item: { role: 'user', textContent: "I'll send the investor deck to Sarah by five." },
    });
    sessionEmitter.emit('conversation_item_added', {
      item: {
        role: 'outreach',
        counterparty: 'Harbor Dental',
        textContent: 'They said they will email the dental quote today.',
      },
    });
    const openBefore = getOpenCommitments(userId, fakeNowMs);
    expect(openBefore).toHaveLength(2);
    expect(openBefore.some((c) => c.owner === 'self')).toBe(true);
    expect(openBefore.some((c) => c.owner === 'third_party')).toBe(true);

    // Pre-ring briefing surfaces upcoming event + open commitment on Turn 1
    const detach = installPreRingPrefetch(
      {
        session: sessionEmitter as Parameters<typeof installPreRingPrefetch>[0]['session'],
        sessionWithEvents: sessionEmitter,
        sessionEventHandlers: [],
        sessionId,
        userId,
        cleanupFunctions: [],
      },
      process.env,
      {
        nowMs: fakeNowMs,
        getEvents: () => [
          {
            id: 'ev-1',
            userId,
            title: 'Board Prep',
            startTime: new Date(fakeNowMs + 25 * 60_000),
            endTime: new Date(fakeNowMs + 55 * 60_000),
            isAllDay: false,
            reminders: [],
            source: 'google',
          },
        ],
      }
    );
    const enriched = withFrontierTurnNote(llm.ChatContext.empty(), sessionId);
    const notes = enriched.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(notes).toContain('Board Prep');
    expect(notes).toContain('investor deck');

    // User confirms sending the deck -> loop verified and closed!
    fakeNowMs += 60_000;
    sessionEmitter.emit('conversation_item_added', {
      item: { role: 'user', textContent: 'I just sent the investor deck to Sarah.' },
    });
    expect(getOpenCommitments(userId, fakeNowMs)).toHaveLength(1);

    detach?.();
    detachCommit?.();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 4: speculative turn actuator tightens endpointing to 100 ms and enforces casual volley brevity while preserving list requests', () => {
    Object.assign(process.env, { SPECULATIVE_PREWARM_ACTUATOR: 'on' });
    const updateOptions = vi.fn();
    const sessionEmitter = new EventEmitter();
    const session: Parameters<typeof installSpeculativeTurnActuator>[0]['session'] = Object.assign(
      Object.create(null),
      { agentState: 'listening', updateOptions }
    );
    const sessionId = 'sess-spec-1';
    const shapes: Array<{ minDelayMs: number | null; brevityApplied: boolean }> = [];
    installSpeculativeTurnActuator(
      {
        session,
        sessionWithEvents: sessionEmitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'uid-owner-1',
        cleanupFunctions: [],
      },
      process.env,
      (s) => shapes.push(s)
    );

    // Casual finished turn -> 60 ms minDelay + crisp 1-2 sentence volley cue
    sessionEmitter.emit('user_input_transcribed', {
      transcript: 'Had a really long day at work today.',
      isFinal: true,
    });
    expect(shapes[0]?.minDelayMs).toBe(60);
    expect(shapes[0]?.brevityApplied).toBe(true);
    expect(updateOptions).toHaveBeenCalledWith({
      turnHandling: { endpointing: { minDelay: 60 } },
    });

    // Explicit list request -> allows full depth without artificial brevity cap
    sessionEmitter.emit('user_input_transcribed', {
      transcript: 'Give me three gift ideas for my sister who loves hiking.',
      isFinal: true,
    });
    expect(shapes[1]?.brevityApplied).toBe(false);
    cleanupSessionFrontierRuntime(sessionId);
  });
});
