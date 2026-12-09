/**
 * Ferni Audio Engine & Ritual Engine tests
 *
 * Verifies:
 * - Synthesized celebration & UI sounds play without fetching missing MP3s
 * - User audio preference (ferni:sound = 'off') silences playback
 * - Browser autoplay policy blocks are handled gracefully without throwing
 * - RitualEngine uses persona-specific haptic signatures for persona_signature
 * - RitualEngine respects prefers-reduced-motion: reduce
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSoundOn } from '@/services/sound-director.js';
import { synthesizeBrandSound, type SynthSoundId } from '@/services/brand-sound-synth.js';
import { FerniAudioEngine } from '@/services/ferni-audio.service.js';

function createAudioParam() {
  return {
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
}

class FakeAudioContext {
  state: AudioContextState = 'running';
  currentTime = 0;
  sampleRate = 48000;
  destination = {};
  startedBuffers: AudioBuffer[] = [];
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  close = vi.fn(async () => {});

  createGain() {
    return { gain: createAudioParam(), connect: vi.fn(), disconnect: vi.fn() };
  }

  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    const data = new Float32Array(length);
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => data,
    } as unknown as AudioBuffer;
  }

  createBufferSource() {
    const started = this.startedBuffers;
    const node = {
      buffer: null as AudioBuffer | null,
      loop: false,
      connect: vi.fn(),
      start: vi.fn(() => {
        if (node.buffer) started.push(node.buffer);
      }),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    };
    return node;
  }

  decodeAudioData = vi.fn(async () => this.createBuffer(1, 1024, 48000));
}

function stubMatchMedia(reducedMotion: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('FerniAudioEngine synthesized sounds & preferences', () => {
  let lastCtx: FakeAudioContext | null = null;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    setSoundOn(true);
    stubMatchMedia(false);
    lastCtx = null;
    fetchSpy = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'audio/mpeg' },
      arrayBuffer: async () => new ArrayBuffer(8),
    }));
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal(
      'AudioContext',
      class extends FakeAudioContext {
        constructor() {
          super();
          lastCtx = this;
        }
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('synthesizes distinct non-empty buffers for all celebration and UI sounds', () => {
    const ctx = new FakeAudioContext() as unknown as AudioContext;
    const ids: SynthSoundId[] = [
      'celebration.small',
      'celebration.big',
      'celebration.milestone',
      'celebration.streak',
      'celebration.teamUnlock',
      'ui.buttonPress',
      'ui.toggleOn',
      'ui.toggleOff',
      'ui.messageSent',
    ];
    const energies = new Map<string, number>();
    for (const id of ids) {
      const buf = synthesizeBrandSound(ctx, id);
      expect(buf, id).not.toBeNull();
      const samples = buf!.getChannelData(0);
      const energy = samples.reduce((acc, v) => acc + Math.abs(v), 0);
      expect(energy, `${id} has audible signal`).toBeGreaterThan(0);
      energies.set(id, energy);
    }
    // Larger celebrations have longer/richer buffers than small UI pips
    expect(energies.get('celebration.milestone')!).toBeGreaterThan(
      energies.get('ui.buttonPress')!
    );
  });

  it('plays synthesized celebration and UI sounds without fetching missing MP3s', async () => {
    const engine = new FerniAudioEngine();
    await engine.initialize();
    fetchSpy.mockClear();

    await engine.play('celebration.big');
    await engine.play('ui.toggleOn');
    await engine.play('ui.toggleOff');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(lastCtx?.startedBuffers).toHaveLength(3);
  });

  it('respects user sound preference (ferni:sound = off)', async () => {
    const engine = new FerniAudioEngine();
    await engine.initialize();
    setSoundOn(false);

    await engine.play('celebration.small');
    await engine.play('ui.buttonPress');

    expect(lastCtx?.startedBuffers).toHaveLength(0);
  });

  it('handles browser autoplay policy rejection without throwing', async () => {
    const engine = new FerniAudioEngine();
    await engine.initialize();
    lastCtx!.state = 'suspended';
    lastCtx!.resume = vi.fn(async () => {
      throw new DOMException('Autoplay blocked', 'NotAllowedError');
    });

    await expect(engine.play('celebration.small')).resolves.toBeUndefined();
    expect(lastCtx?.startedBuffers).toHaveLength(0);
  });

  it('stays quiet if AudioContext remains suspended after resume()', async () => {
    const engine = new FerniAudioEngine();
    await engine.initialize();
    lastCtx!.state = 'suspended';
    lastCtx!.resume = vi.fn(async () => {}); // browser kept it suspended

    await expect(engine.play('ui.buttonPress')).resolves.toBeUndefined();
    expect(lastCtx?.startedBuffers).toHaveLength(0);
  });
});

describe('RitualEngine persona haptics & reduced motion', () => {
  const playForPersona = vi.fn();
  const playHaptic = vi.fn();
  const glowSwitchPersona = vi.fn();
  const glowStartBreathing = vi.fn();
  const glowCelebrate = vi.fn();
  const celebrateVisual = vi.fn(async () => {});
  const audioPlay = vi.fn(async () => {});

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    stubMatchMedia(false);

    vi.doMock('@/services/haptics.service.js', () => ({
      getHapticsService: () => ({
        play: playHaptic,
        playForPersona,
      }),
    }));
    vi.doMock('@/services/glow-controller.service.js', () => ({
      getGlowController: () => ({
        startBreathing: glowStartBreathing,
        stopAnimation: vi.fn(),
        switchPersona: glowSwitchPersona,
        setSpeaking: vi.fn(),
        setListening: vi.fn(),
        setThinking: vi.fn(),
        celebrate: glowCelebrate,
      }),
    }));
    vi.doMock('@/ui/celebration.ui.js', () => ({
      getCelebrationUI: () => ({
        celebrate: celebrateVisual,
        streak: vi.fn(async () => {}),
        teamUnlock: vi.fn(async () => {}),
      }),
    }));
    vi.doMock('@/services/ferni-audio.service.js', () => ({
      getFerniAudioEngine: () => ({
        play: audioPlay,
      }),
    }));
  });

  afterEach(() => {
    vi.doUnmock('@/services/haptics.service.js');
    vi.doUnmock('@/services/glow-controller.service.js');
    vi.doUnmock('@/ui/celebration.ui.js');
    vi.doUnmock('@/services/ferni-audio.service.js');
  });

  it('plays persona-specific haptic signature on personaEntrance', async () => {
    const { RitualEngine } = await import('@/services/ritual-engine.service.js');
    const engine = new RitualEngine();
    await engine.personaEntrance('maya', 'Maya');

    expect(playForPersona).toHaveBeenCalledWith('signature', 'maya');
    expect(playHaptic).not.toHaveBeenCalledWith('warmWelcome');
  });

  it('respects prefers-reduced-motion by skipping haptics, animated glow, and celebration visuals', async () => {
    stubMatchMedia(true);
    const { RitualEngine } = await import('@/services/ritual-engine.service.js');
    const engine = new RitualEngine();

    await engine.bigWin('Shipped!');
    expect(playHaptic).not.toHaveBeenCalled();
    expect(glowCelebrate).not.toHaveBeenCalled();
    expect(celebrateVisual).not.toHaveBeenCalled();

    await engine.personaEntrance('peter', 'Peter');
    expect(playForPersona).not.toHaveBeenCalled();
    // Static persona switch still happens with 0ms duration
    expect(glowSwitchPersona).toHaveBeenCalledWith('peter', 0);
  });
});
