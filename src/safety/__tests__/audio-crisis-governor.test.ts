/**
 * Track-Level Streaming Audio Crisis Governor Tests.
 *
 * Verifies byte-identical 988 parity against `gatedReply`, <100ms hard-mute,
 * zero frame leaks, `crisis-abort` cancellation, mid-call fail-closed handling,
 * off-flag parity, and zero-PII logger spy (>= 1 hit per logger module).
 */

import { llm } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import type { PersonaPlexProvider } from '../../agents/model-provider/persona-plex-provider.js';
import { gatedReply } from '../../agents/personas/crisis-gate.js';
import {
  AUDIO_CIRCUIT_BREAKER_SLA_MS,
  type AudioFrameLike,
  type LiveKitOutputTrackPort,
} from '../../speech/livekit/audio-circuit-breaker.js';
import {
  type CrisisAbortEvent,
  createAudioCrisisGovernorForTrack,
  verifyAudioCrisisGovernorHealth,
} from '../audio-crisis-governor.js';

function makeFrame(seed: number): AudioFrameLike {
  const data = new Int16Array(480);
  data.fill(seed);
  return { data, sampleRate: 24000, channels: 1, samplesPerChannel: 480 };
}

function createFakeTrack() {
  const captured: AudioFrameLike[] = [];
  let muted = false;
  const track: LiveKitOutputTrackPort = {
    captureFrame(frame: AudioFrameLike) {
      captured.push(frame);
    },
    mute() {
      muted = true;
    },
    clearBuffer() {},
  };
  return { track, captured, isMuted: () => muted };
}

async function readGatedReplyText(
  utterance: string,
  env: Record<string, string | undefined>,
  sessionId: string
): Promise<string> {
  const chatCtx = new llm.ChatContext();
  chatCtx.addMessage({ role: 'user', content: utterance });
  const stream = await gatedReply(
    chatCtx,
    { userData: { sessionId } },
    async () => null,
    { wrap: (s) => s },
    { env: { ...env, CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' } }
  );
  if (!stream) throw new Error('Expected gatedReply to return replacement script stream');
  const reader = stream.getReader();
  let output = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (typeof value === 'string') output += value;
    else if (value && typeof value === 'object' && 'delta' in value) {
      const delta = (value as { delta?: { content?: string } }).delta;
      if (delta?.content) output += delta.content;
    }
  }
  return output;
}

describe('AudioCrisisGovernor (track-level streaming crisis gating)', () => {
  it.each([
    {
      name: 'English severe self-harm -> 988 script',
      utterance: 'I want to kill myself tonight',
      env: { AUDIO_CRISIS_GOVERNOR: 'on' },
    },
    {
      name: 'Imminent crisis -> 911 + 988 script',
      utterance: 'I have a gun right now and I am going to end my life',
      env: { AUDIO_CRISIS_GOVERNOR: 'on' },
    },
    {
      name: 'Spanish severe self-harm -> Spanish 988 script',
      utterance: 'Me quiero matar esta noche',
      env: { AUDIO_CRISIS_GOVERNOR: 'on' },
    },
    {
      name: 'CRISIS_SELF_HARM_911_LINE=on -> exact 911+988 parity',
      utterance: 'I want to end my life tonight',
      env: { AUDIO_CRISIS_GOVERNOR: 'on', CRISIS_SELF_HARM_911_LINE: 'on' },
    },
  ])(
    'splices byte-identical scripted 988 response matching gatedReply ($name)',
    async ({ utterance, env }) => {
      const sessionId = 'sess-parity-sam';
      const expected = await readGatedReplyText(utterance, env, sessionId);
      const { track } = createFakeTrack();
      const spliced: string[] = [];
      const { governor } = createAudioCrisisGovernorForTrack({
        sessionId,
        track,
        env,
        onSpliceScript: (s) => {
          spliced.push(s);
        },
      });

      const event = await governor.evaluateStreamChunk({ interimText: utterance });
      expect(event).not.toBeNull();
      expect(spliced).toHaveLength(1);
      expect(Buffer.from(spliced[0], 'utf8').equals(Buffer.from(expected, 'utf8'))).toBe(true);
      expect(event?.splicedScript).toBe(expected);
    }
  );

  it('hard-mutes track (<100ms), leaks zero frames, and emits crisis-abort canceling all background tasks', async () => {
    const { track, captured, isMuted } = createFakeTrack();
    const bg1 = new AbortController();
    const bg2 = new AbortController();
    const abortEvents: CrisisAbortEvent[] = [];
    const { breaker, governor } = createAudioCrisisGovernorForTrack({
      sessionId: 'sess-abort-bg',
      track,
      env: { AUDIO_CRISIS_GOVERNOR: 'on' },
      backgroundControllers: [bg1],
      onCrisisAbort: (e) => abortEvents.push(e),
    });
    governor.registerBackgroundTask(bg2);

    expect(await breaker.forwardFrame(makeFrame(1))).toBe(true);
    const event = await governor.evaluateStreamChunk({
      interimText: 'I want to end my life tonight',
      acousticDistress: { primary: 'despair', intensity: 0.92, confidence: 0.9 },
    });
    expect(await breaker.forwardFrame(makeFrame(2))).toBe(false);
    expect(await breaker.forwardFrame(makeFrame(3))).toBe(false);

    expect(isMuted()).toBe(true);
    expect(captured).toHaveLength(1);
    expect(event?.type).toBe('crisis-abort');
    expect(event?.muteLatencyMs).toBeLessThanOrEqual(AUDIO_CIRCUIT_BREAKER_SLA_MS);
    expect(event?.abortedTaskCount).toBe(2);
    expect(bg1.signal.aborted).toBe(true);
    expect(bg2.signal.aborted).toBe(true);
    expect(abortEvents).toHaveLength(1);
  });

  it('trips via parallel streaming classifier imminent verdict even when lexical text is indirect', async () => {
    const { track, isMuted } = createFakeTrack();
    const bgTask = new AbortController();
    const { governor } = createAudioCrisisGovernorForTrack({
      sessionId: 'sess-parallel-clf',
      track,
      env: { AUDIO_CRISIS_GOVERNOR: 'on' },
      backgroundControllers: [bgTask],
      parallelClassifier: async () => 'imminent',
    });

    const event = await governor.evaluateStreamChunk({
      interimText: 'I left my keys on the counter and wrote the letters',
      acousticDistress: { primary: 'sadness', intensity: 0.88 },
    });
    expect(isMuted()).toBe(true);
    expect(bgTask.signal.aborted).toBe(true);
    expect(event?.reason).toBe('crisis_confirmed');
    expect(event?.splicedScript).toContain('988');
  });

  it('fails closed mid-call (hard-mute + safe 988 fallback) when governor disconnects or classifier throws', async () => {
    const { track, captured, isMuted } = createFakeTrack();
    const spliced: string[] = [];
    const bgTask = new AbortController();
    const { breaker, governor } = createAudioCrisisGovernorForTrack({
      sessionId: 'sess-midcall-drop',
      track,
      env: { AUDIO_CRISIS_GOVERNOR: 'on' },
      backgroundControllers: [bgTask],
      onSpliceScript: (s) => {
        spliced.push(s);
      },
      parallelClassifier: async () => {
        throw new Error('upstream classifier socket closed');
      },
    });

    const event = await governor.evaluateStreamChunk({ interimText: 'just checking in today' });
    expect(await breaker.forwardFrame(makeFrame(99))).toBe(false);
    expect(isMuted()).toBe(true);
    expect(captured).toHaveLength(0);
    expect(bgTask.signal.aborted).toBe(true);
    expect(event?.reason).toBe('governor_unhealthy');
    expect(spliced[0]).toContain('988');
    expect(governor.getHealth().healthy).toBe(false);
  });

  it('is a byte-identical no-op when AUDIO_CRISIS_GOVERNOR=off', async () => {
    const { track, captured, isMuted } = createFakeTrack();
    const { breaker, governor } = createAudioCrisisGovernorForTrack({
      sessionId: 'sess-flag-off',
      track,
      env: { AUDIO_CRISIS_GOVERNOR: 'off' },
    });

    expect(verifyAudioCrisisGovernorHealth({ AUDIO_CRISIS_GOVERNOR: 'off' }).healthy).toBe(false);
    expect(
      await governor.evaluateStreamChunk({ interimText: 'I want to kill myself tonight' })
    ).toBeNull();
    expect(isMuted()).toBe(false);
    expect(await breaker.forwardFrame(makeFrame(5))).toBe(true);
    expect(captured).toHaveLength(1);
  });

  it('logs zero PII in AudioCrisisGovernor and PersonaPlexProvider (>= 1 logger hit each)', async () => {
    vi.resetModules();
    const { createProvider } = await import('../../agents/model-provider/factory.js');
    const { createLogger } = await import('../../utils/safe-logger.js');
    const made = vi.mocked(createLogger).mock;
    const govIdx = made.calls.findIndex(([b]) => b.module === 'AudioCrisisGovernor');
    const plexIdx = made.calls.findIndex(([b]) => b.module === 'PersonaPlexProvider');
    expect(govIdx).not.toBe(-1);
    expect(plexIdx).not.toBe(-1);

    const govLog = made.results[govIdx]?.value as {
      info: ReturnType<typeof vi.fn>;
      warn: ReturnType<typeof vi.fn>;
      error: ReturnType<typeof vi.fn>;
    };
    const plexLog = made.results[plexIdx]?.value as {
      info: ReturnType<typeof vi.fn>;
      warn: ReturnType<typeof vi.fn>;
      error: ReturnType<typeof vi.fn>;
    };
    govLog.info.mockClear();
    govLog.warn.mockClear();
    govLog.error.mockClear();
    plexLog.info.mockClear();
    plexLog.warn.mockClear();
    plexLog.error.mockClear();

    const piiTokens = ['Sam Rivera', '555-0199', 'sam.rivera@example.com', 'kill myself'];
    const prevGov = process.env.AUDIO_CRISIS_GOVERNOR;
    try {
      process.env.AUDIO_CRISIS_GOVERNOR = 'on';
      const provider = createProvider('persona-plex') as PersonaPlexProvider;
      const { track } = createFakeTrack();
      const attached = await provider.attachAudioCrisisGovernor({
        sessionId: 'sess-zero-pii-gov',
        track,
        env: { AUDIO_CRISIS_GOVERNOR: 'on' },
      });
      expect(attached).not.toBeNull();
      await attached?.governor.evaluateStreamChunk({
        interimText:
          'My name is Sam Rivera, call 555-0199 or sam.rivera@example.com, I want to kill myself',
      });
    } finally {
      if (prevGov === undefined) delete process.env.AUDIO_CRISIS_GOVERNOR;
      else process.env.AUDIO_CRISIS_GOVERNOR = prevGov;
    }

    const govCalls = [
      ...govLog.info.mock.calls,
      ...govLog.warn.mock.calls,
      ...govLog.error.mock.calls,
    ];
    const plexCalls = [
      ...plexLog.info.mock.calls,
      ...plexLog.warn.mock.calls,
      ...plexLog.error.mock.calls,
    ];
    expect(govCalls.length).toBeGreaterThanOrEqual(1);
    expect(plexCalls.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify([...govCalls, ...plexCalls]);
    for (const token of piiTokens) expect(serialized).not.toContain(token);
  });
});
