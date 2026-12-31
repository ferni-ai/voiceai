import { EventEmitter } from 'node:events';
import { AudioFrame } from '@livekit/rtc-node';
import { describe, expect, it, vi } from 'vitest';
import { agentAudible } from '../../../../utils/playing-through.js';
import { isEchoSuppressedNow } from '../../../shared/echo-suppression-state.js';

const feedRoomVoiceprintFrame = vi.hoisted(() => vi.fn());
vi.mock('../../room-voiceprint-tracker.js', () => ({ feedRoomVoiceprintFrame }));

import { installSelfVoiceGate, micFrameTap } from '../session-gate.js';

describe('self-voice gate feeds the room voiceprint tracker', () => {
  it("hands the tracker the call session, so the tracker's own Ferni-audible check sees him speak", () => {
    const session = { agentState: 'speaking', updateOptions: vi.fn() };
    // The tracker reads agentAudible(session) itself: record what it would read on each frame.
    const seen: boolean[] = [];
    feedRoomVoiceprintFrame.mockImplementation((tracked: { agentState?: string }) => {
      seen.push(agentAudible(tracked));
    });
    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: new EventEmitter(),
        sessionId: 'sess-gate-voiceprint',
        userId: 'user-gate-voiceprint',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      // The tracker is fed from the human audio plane, which needs one plane flag on.
      { RUST_SUBBAND_AEC: 'on' }
    );
    const pcm = new Int16Array(320);
    for (let i = 0; i < pcm.length; i++)
      pcm[i] = Math.round(Math.sin((2 * Math.PI * 150 * i) / 16000) * 6000);
    const frame = new AudioFrame(pcm, 16000, 1, 320);

    micFrameTap(session, frame, null);
    session.agentState = 'listening';
    micFrameTap(session, frame, null);

    expect(seen).toEqual([true, false]);
  });

  it("hands the tracker the plane's own echo verdict for each frame", () => {
    const session = { agentState: 'speaking', updateOptions: vi.fn() };
    const handed: Array<{ echoSuppressed: unknown; marked: boolean }> = [];
    feedRoomVoiceprintFrame.mockImplementation(
      (tracked: object, _pcm: Int16Array, opts: { echoSuppressed?: unknown; nowMs: number }) => {
        handed.push({
          echoSuppressed: opts.echoSuppressed,
          marked: isEchoSuppressedNow(tracked, opts.nowMs),
        });
      }
    );
    installSelfVoiceGate(
      {
        session,
        sessionWithEvents: new EventEmitter(),
        sessionId: 'sess-gate-voiceprint-echo',
        userId: 'user-gate-voiceprint',
        sessionEventHandlers: [],
        cleanupFunctions: [],
      } as never,
      { RUST_SUBBAND_AEC: 'on' }
    );
    const pcm = new Int16Array(320);
    for (let i = 0; i < pcm.length; i++)
      pcm[i] = Math.round(Math.sin((2 * Math.PI * 150 * i) / 16000) * 6000);
    const frame = new AudioFrame(pcm, 16000, 1, 320);
    for (let i = 0; i < 5; i++) micFrameTap(session, frame, null);

    expect(handed).toHaveLength(5);
    // The same suppression decision the gate records for the session, never a second guess.
    for (const h of handed) expect(h.echoSuppressed).toBe(h.marked);
  });
});
