/**
 * End-to-End Frontier Living Voice v3 Validation Suite
 *
 * Proves all three frontier pillars end-to-end:
 * 1. Living Voice Rhythm + Speculative VAP Pre-Gen + Organic Soft Inhale PCM.
 * 2. Binaural 3D Spatial Roundtable (Woodworth ITD + ILD + AirPods Head-Yaw Focus) &
 *    Real-Time Acoustic Scene Mirroring (whisper_quiet, driving_noise, laughter_detected).
 * 3. Parallel Chief-of-Staff Call Swarm (atomic first-win + auto-cancel losers) &
 *    Warm Transfer With Owner-Only Private Whisper (strict rep exclusion).
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';

import { cleanupSessionFrontierRuntime } from '../frontier-voice-runtime.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import {
  commitSpeculativeVap,
  getSpeculativeVapSnapshot,
  installLivingVoiceRhythm,
  observeSpeculativeVap,
  synthesizeSoftInhaleFallback,
} from '../living-voice-rhythm.js';
import {
  createSpatialRoundtableMixer,
  focusedPersonaForYaw,
  seatAzimuthForPersona,
} from '../spatial-roundtable-audio.js';
import {
  feedAcousticSceneFrame,
  getSessionAcousticScene,
  getSessionSceneGain,
  installAcousticSceneMirror,
} from '../acoustic-scene-mirror.js';
import {
  clearWarmTransfer,
  getActiveWarmTransfer,
  runWarmTransferWhisper,
  sendOwnerPrivateWhisper,
} from '../warm-transfer-whisper.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { runParallelCallSwarm } from '../../../services/outreach/parallel-call-swarm.js';

function stereoRms(stereo: Int16Array, channel: 0 | 1): number {
  let sum = 0;
  const frames = stereo.length / 2;
  for (let i = channel; i < stereo.length; i += 2) {
    const s = stereo[i] ?? 0;
    sum += s * s;
  }
  return Math.sqrt(sum / Math.max(1, frames));
}

function makeSine(samples: number, freqHz: number, amp: number): Int16Array {
  const buf = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    buf[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / 16000) * amp);
  }
  return buf;
}

describe('Frontier Living Voice v3 E2E', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...savedEnv };
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('E2E 1: enforces human turn-length rhythm, tracks speculative VAP pre-gen hits/cancels, and synthesizes click-free inhale PCM', () => {
    Object.assign(process.env, { HUMAN_TURN_RHYTHM: 'on' });
    const sessionEmitter = new EventEmitter();
    const session = sessionEmitter as Parameters<typeof installLivingVoiceRhythm>[0]['session'];
    const sessionId = 'sess-rhythm-1';
    const detach = installLivingVoiceRhythm(
      {
        session,
        sessionWithEvents: sessionEmitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'uid-owner-1',
        cleanupFunctions: [],
      },
      process.env
    );
    expect(detach).not.toBeNull();

    // Long assistant monologue triggers concise rhythm correction in ChatContext
    const longMonologue = Array.from({ length: 55 }, (_, i) => `word${i}`).join(' ');
    sessionEmitter.emit('conversation_item_added', {
      item: { role: 'assistant', textContent: longMonologue },
    });
    const ctx = withFrontierTurnNote(llm.ChatContext.empty(), sessionId);
    const devNotes = ctx.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(devNotes).toContain('Your last reply ran long');

    // Speculative VAP pre-gen arms -> cancels when user continues -> re-arms -> commits with savedMs
    expect(
      observeSpeculativeVap(sessionId, {
        endOfTurnProb: 0.78,
        interimTranscript: 'Can you check my',
        nowMs: 1000,
      })
    ).toBe('armed');
    expect(
      observeSpeculativeVap(sessionId, {
        endOfTurnProb: 0.3,
        interimTranscript: 'Can you check my calendar for',
        nowMs: 1120,
      })
    ).toBe('cancelled');
    expect(
      observeSpeculativeVap(sessionId, {
        endOfTurnProb: 0.81,
        interimTranscript: 'Can you check my calendar tomorrow',
        nowMs: 2000,
      })
    ).toBe('armed');
    const savedMs = commitSpeculativeVap(sessionId, 'Can you check my calendar tomorrow?', 2240);
    expect(savedMs).toBe(240);
    const snap = getSpeculativeVapSnapshot(sessionId);
    expect(snap?.hits).toBe(1);
    expect(snap?.cancels).toBe(1);

    // Organic micro-inhale PCM has zero start click and gentle amplitude
    const inhale = synthesizeSoftInhaleFallback(16000, 110, 0.06, 42);
    expect(inhale.length).toBe(1760);
    expect(inhale[0]).toBe(0);
    const peak = inhale.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
    expect(peak).toBeGreaterThan(10);
    expect(peak).toBeLessThan(2000);

    detach?.();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 2: binaural 3D spatializer pans Peter left, Maya right, recenters on AirPods head yaw, and identifies focused persona', () => {
    const mono = makeSine(640, 440, 14000);
    const mixer = createSpatialRoundtableMixer(16000);

    const peterStereo = mixer.processMonoToStereo(mono, seatAzimuthForPersona('peter-john'), 0);
    expect(stereoRms(peterStereo, 0)).toBeGreaterThan(stereoRms(peterStereo, 1) * 1.3);

    mixer.reset();
    const mayaStereo = mixer.processMonoToStereo(mono, seatAzimuthForPersona('maya-habits'), 0);
    expect(stereoRms(mayaStereo, 1)).toBeGreaterThan(stereoRms(mayaStereo, 0) * 1.3);

    // Head yaw +26 deg toward Maya recenters her equally in both ears and focuses her
    mixer.reset();
    const mayaFocused = mixer.processMonoToStereo(mono, seatAzimuthForPersona('maya-habits'), 26);
    const ratio = stereoRms(mayaFocused, 1) / Math.max(1, stereoRms(mayaFocused, 0));
    expect(Math.abs(ratio - 1.0)).toBeLessThan(0.06);
    expect(focusedPersonaForYaw(24, ['ferni', 'peter-john', 'maya-habits'])).toBe('maya-habits');
    expect(focusedPersonaForYaw(-25, ['ferni', 'peter-john', 'maya-habits'])).toBe('peter-john');
  });

  it('E2E 3: real-time acoustic scene mirror adapts output gain and ChatContext cues for whisper, driving noise, and laughter', () => {
    Object.assign(process.env, { ACOUSTIC_SCENE_MIRROR: 'on' });
    const session = {};
    const sessionId = 'sess-scene-1';
    const detach = installAcousticSceneMirror(session, sessionId, process.env);
    expect(detach).not.toBeNull();

    // Breathy high-ZCR soft whisper (~2800 Hz @ low amp ~700 -> -36 dBFS, ZCR ~0.35)
    const whisperFrame = makeSine(320, 2800, 700);
    for (let i = 0; i < 25; i++) {
      feedAcousticSceneFrame(session, whisperFrame, {
        hasVoiceActivity: true,
        frameDurationMs: 20,
      });
    }
    expect(getSessionAcousticScene(sessionId)?.scene).toBe('whisper_quiet');
    expect(getSessionSceneGain(sessionId)).toBeCloseTo(0.55, 2);

    // Sustained low-frequency car/road rumble (90 Hz @ amp 1200 -> -31 dBFS, lowRatio > 0.7)
    const roadFrame = makeSine(320, 90, 1200);
    for (let i = 0; i < 30; i++) {
      feedAcousticSceneFrame(session, roadFrame, { hasVoiceActivity: false, frameDurationMs: 20 });
    }
    expect(getSessionAcousticScene(sessionId)?.scene).toBe('driving_noise');
    expect(getSessionSceneGain(sessionId)).toBeCloseTo(1.12, 2);

    const ctx = withFrontierTurnNote(llm.ChatContext.empty(), sessionId);
    const notes = ctx.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(notes).toContain('driving or in road/wind noise');

    detach?.();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 4: parallel call swarm locks first winner + cancels losers, and warm transfer sends owner-only private whisper', async () => {
    Object.assign(process.env, {
      PARALLEL_CALL_SWARM: 'on',
      WARM_TRANSFER_WHISPER: 'on',
    });

    // 4a. Parallel call swarm across 3 dental clinics
    const cancelled: string[] = [];
    const winnersNotified: string[] = [];
    const targets = [
      { id: 'clinic-1', name: 'Bay Dental', phone: '+14155550101' },
      { id: 'clinic-2', name: 'Harbor Dental', phone: '+14155550102' },
      { id: 'clinic-3', name: 'Pacific Dental', phone: '+14155550103' },
    ];
    const swarmResult = await runParallelCallSwarm(
      {
        swarmId: 'swarm-dentist-1',
        userId: 'uid-owner-1',
        objective: 'Same-day dental slot accepting Delta Dental',
        targets,
        onWinner: (w) => {
          winnersNotified.push(`${w.target.name}: ${w.summary}`);
        },
      },
      {
        dialLeg: async (target, _obj, signal) => {
          if (target.id === 'clinic-2') {
            await new Promise<void>((r) => {
              setTimeout(r, 15);
            });
            return {
              objectiveAchieved: true,
              summary: 'Booked 2:30 PM today with Dr. Lin',
              confirmationCode: 'HD-230',
            };
          }
          return new Promise((resolve) => {
            const timer = setTimeout(() => {
              resolve({ objectiveAchieved: true, summary: 'Late slot 4:00 PM' });
            }, 250);
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                resolve({ objectiveAchieved: false, summary: 'Aborted' });
              },
              { once: true }
            );
          });
        },
        cancelLeg: (target) => {
          cancelled.push(target.id);
        },
      },
      process.env
    );

    expect(swarmResult.status).toBe('won');
    expect(swarmResult.winner?.target.id).toBe('clinic-2');
    expect(swarmResult.winner?.confirmationCode).toBe('HD-230');
    expect(swarmResult.cancelledCount).toBe(2);
    expect(cancelled.sort()).toEqual(['clinic-1', 'clinic-3']);
    expect(winnersNotified).toEqual(['Harbor Dental: Booked 2:30 PM today with Dr. Lin']);

    // 4b. Warm transfer + strict owner-only private whisper (external rep excluded!)
    const sentPackets: Array<{ room: string; recipients: readonly string[]; body: string }> = [];
    const xfer = await runWarmTransferWhisper({
      sessionId: 'sess-xfer-1',
      roomName: 'room-rep-1',
      ownerIdentity: 'uid-owner-1',
      ownerName: 'Seth',
      repIdentity: 'sip_rep_marcus',
      repLabel: 'Marcus at Delta',
      contextSummary: 'We are waiving the change fee on booking KLM88.',
      bridgeOwner: async () => ({ bridged: true }),
      env: process.env,
    });
    expect(xfer.transferred).toBe(true);
    expect(getActiveWarmTransfer('sess-xfer-1')?.repIdentity).toBe('sip_rep_marcus');

    const whisper = await sendOwnerPrivateWhisper({
      sessionId: 'sess-xfer-1',
      whisperText: 'Your SkyMiles ID ends in 4821 — mention the weather delay.',
      sender: {
        sendData: async (room, payload, opts) => {
          sentPackets.push({
            room,
            recipients: opts.destinationIdentities,
            body: new TextDecoder().decode(payload),
          });
        },
      },
      env: process.env,
    });
    expect(whisper.delivered).toBe(true);
    expect(whisper.recipients).toEqual(['uid-owner-1']);
    expect(sentPackets[0]?.recipients).not.toContain('sip_rep_marcus');
    expect(sentPackets[0]?.body).toContain('SkyMiles ID ends in 4821');

    clearWarmTransfer('sess-xfer-1');
    cleanupSessionFrontierRuntime('sess-xfer-1');
  });
});
