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
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import { feedAcousticSceneFrame, installAcousticSceneMirror } from '../acoustic-scene-mirror.js';
import {
  clearCommitmentsForUser,
  getOpenCommitments,
  observeCommitmentText,
} from '../commitment-verifier.js';
import {
  applyLivingOutputOverlaysInPlace,
  clearLivingDspState,
  livingSceneGainForSession,
  queueSessionPreSpeechBreath,
  setSessionSpatialPose,
} from '../duplex-living-dsp.js';
import { cleanupSessionFrontierRuntime } from '../frontier-voice-runtime.js';
import { ingestSharedVisionFrame, installLiveVisionContext } from '../live-vision-context.js';
import { installPreRingPrefetch } from '../pre-ring-prefetch.js';
import { applySpeculativeTurnShape } from '../speculative-turn-actuator.js';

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
      fakeRoom
    );
    expect(detach).not.toBeNull();

    const now = Date.now();
    // Guest frame rejected
    expect(
      ingestSharedVisionFrame(sessionId, {
        mimeType: 'image/jpeg',
        base64Data: '/9j/4AAQSkZJRg==',
        senderIdentity: 'guest_stranger',
        nowMs: now - 3000,
      })
    ).toBe(false);

    // Owner camera frame accepted and duplicate rejected
    expect(
      ingestSharedVisionFrame(sessionId, {
        mimeType: 'image/jpeg',
        base64Data: '/9j/4AAQSkZJRgABAQAAAQABAAD/',
        source: 'camera',
        captionHint: 'wine aisle',
        senderIdentity: 'uid-owner-1',
        nowMs: now - 1500,
      })
    ).toBe(true);
    expect(
      ingestSharedVisionFrame(sessionId, {
        mimeType: 'image/jpeg',
        base64Data: '/9j/4AAQSkZJRgABAQAAAQABAAD/',
        senderIdentity: 'uid-owner-1',
        nowMs: now,
      })
    ).toBe(false);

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

    detach?.();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 3: commitment verifier tracks owner + third-party promises, closes loops, and feeds pre-ring Turn-1 briefing', () => {
    Object.assign(process.env, {
      COMMITMENT_VERIFIER: 'on',
      PRE_RING_CONTEXT_PREFETCH: 'on',
    });
    const userId = 'uid-owner-v4';
    clearCommitmentsForUser(userId);
    const nowMs = Date.UTC(2026, 11, 15, 14, 0, 0);

    const selfCmt = observeCommitmentText(
      userId,
      "I'll send the investor deck to Sarah by five.",
      'caller',
      undefined,
      nowMs
    );
    const thirdCmt = observeCommitmentText(
      userId,
      'They said they will email the dental quote today.',
      'outreach',
      'Harbor Dental',
      nowMs
    );
    expect(selfCmt.added?.owner).toBe('self');
    expect(thirdCmt.added?.owner).toBe('third_party');
    expect(getOpenCommitments(userId, nowMs)).toHaveLength(2);

    // Pre-ring briefing surfaces upcoming event + open commitment on Turn 1
    const sessionEmitter = new EventEmitter();
    const sessionId = 'sess-prering-1';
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
        nowMs,
        getEvents: () => [
          {
            id: 'ev-1',
            userId,
            title: 'Board Prep',
            startTime: new Date(nowMs + 25 * 60_000),
            endTime: new Date(nowMs + 55 * 60_000),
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
    const done = observeCommitmentText(
      userId,
      'I just sent the investor deck to Sarah.',
      'caller',
      undefined,
      nowMs + 60_000
    );
    expect(done.verifiedIds).toHaveLength(1);
    expect(getOpenCommitments(userId, nowMs + 60_000)).toHaveLength(1);

    detach?.();
    clearCommitmentsForUser(userId);
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 4: speculative turn actuator tightens endpointing to 100 ms and enforces casual volley brevity while preserving list requests', () => {
    Object.assign(process.env, { SPECULATIVE_PREWARM_ACTUATOR: 'on' });
    const updateOptions = vi.fn();
    const session = { agentState: 'listening', updateOptions };
    const sessionId = 'sess-spec-1';

    // Casual finished turn -> 100 ms minDelay + crisp 1-2 sentence volley cue
    const casual = applySpeculativeTurnShape({
      session,
      sessionId,
      transcript: 'Had a really long day at work today.',
      vapEndProb: 0.8,
      env: process.env,
    });
    expect(casual.minDelayMs).toBe(100);
    expect(casual.brevityApplied).toBe(true);
    expect(updateOptions).toHaveBeenCalledWith({
      turnHandling: { endpointing: { minDelay: 100 } },
    });

    // Explicit list request -> allows full depth without artificial brevity cap
    const listReq = applySpeculativeTurnShape({
      session,
      sessionId,
      transcript: 'Give me three gift ideas for my sister who loves hiking.',
      env: process.env,
    });
    expect(listReq.brevityApplied).toBe(false);
    cleanupSessionFrontierRuntime(sessionId);
  });
});
