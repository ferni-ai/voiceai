/**
 * TOOL_ACK_CLIP through the real live-call wiring (startTurnSounds): the ack clip the
 * wiring hands to the tool-ack player is reported as ackClip, so the TURN_RECEIPT fills
 * audio.ackClipMs. Only the audio track, the clip cache and the ack trigger are faked.
 */
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ack = vi.hoisted(() => ({ playClip: null as null | ((text: string) => boolean) }));

vi.mock('@livekit/agents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@livekit/agents')>();
  class FakeBackgroundAudioPlayer {
    async start(): Promise<void> {}
    play() {
      return { done: () => true, stop: () => {} };
    }
    async close(): Promise<void> {}
  }
  return {
    ...actual,
    voice: { ...actual.voice, BackgroundAudioPlayer: FakeBackgroundAudioPlayer },
  };
});
vi.mock('../../integrations/direct-clip-track.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  startDirectClips: async () => ({
    playing: false,
    play: () => true,
    stop: () => {},
    cancelIfFresh: () => false,
    lastWireMs: 57,
    close: async () => {},
  }),
}));
vi.mock('../../shared/conversational-audio-cache.js', () => ({
  getCachedAudioForPersona: () => new Int16Array(2400).fill(8000).buffer,
}));
vi.mock('../../integrations/tool-ack-clip-wiring.js', () => ({
  attachToolAckClipToCall: (
    _session: object,
    _sessionId: string,
    clips: { playClip: (text: string) => boolean }
  ) => {
    ack.playClip = clips.playClip;
    return () => {};
  },
}));

const { startTurnSounds } = await import('../live-call-behaviors.js');
const { onTurnTiming } = await import('../../../speech/output-control/turn-timing.js');

const room = { localParticipant: { publishData: async () => {} } };

const offs: Array<() => void> = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  ack.playClip = null;
  vi.unstubAllEnvs();
});

describe('startTurnSounds with TOOL_ACK_CLIP on', () => {
  it('reports the tool acknowledgement clip as ackClip', async () => {
    vi.stubEnv('TOOL_ACK_CLIP', 'on');
    const seen: Array<[string, string]> = [];
    offs.push(onTurnTiming((sid, kind) => seen.push([sid, kind])));
    const session = Object.assign(new EventEmitter(), { userData: {} });
    const cleanupFunctions: Array<() => void> = [];
    offs.push(() => cleanupFunctions.forEach((f) => f()));
    await startTurnSounds({
      room: room as never,
      session: session as never,
      sessionId: 'ack-kind-1',
      personaId: () => 'ferni',
      lastUserFinalTranscript: () => 'Play something calm',
      cleanupFunctions,
    });
    expect(ack.playClip).not.toBeNull();
    expect(ack.playClip?.('Sure.')).toBe(true);
    expect(seen).toContainEqual(['ack-kind-1', 'ackClip']);
    expect(seen).not.toContainEqual(['ack-kind-1', 'openerAudio']);
  });
});
