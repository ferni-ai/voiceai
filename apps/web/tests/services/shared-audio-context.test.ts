import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSharedAudioContext,
  resetSharedAudioContextForTests,
  resumeSharedAudioContext,
} from '../../src/services/shared-audio-context';
import { ambientSounds } from '../../src/services/ambient-sounds.service';
import { audioService } from '../../src/services/audio.service';

class MockAudioContext {
  state: AudioContextState = 'running';
  destination = {};
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  createGain = vi.fn(() => ({
    gain: { value: 1 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createAnalyser = vi.fn(() => ({
    fftSize: 256,
    smoothingTimeConstant: 0.8,
    frequencyBinCount: 128,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getByteFrequencyData: vi.fn(),
    getByteTimeDomainData: vi.fn(),
  }));
  createMediaStreamSource = vi.fn(() => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createMediaElementSource = vi.fn(() => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
}

describe('shared-audio-context', () => {
  const originalAudioContext = window.AudioContext;
  let instances: MockAudioContext[];

  beforeEach(() => {
    instances = [];
    resetSharedAudioContextForTests();
    const Ctor = vi.fn(function (this: MockAudioContext) {
      const ctx = new MockAudioContext();
      instances.push(ctx);
      return ctx;
    });
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: Ctor,
    });
  });

  afterEach(() => {
    resetSharedAudioContextForTests();
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
  });

  it('returns the same singleton AudioContext across callers until closed', () => {
    const first = getSharedAudioContext();
    const second = getSharedAudioContext();

    expect(first).toBe(second);
    expect(instances).toHaveLength(1);
  });

  it('recreates the context if an external caller closed it', async () => {
    const first = getSharedAudioContext();
    await first.close();

    const next = getSharedAudioContext();
    expect(next).not.toBe(first);
    expect(instances).toHaveLength(2);
  });

  it('resumes a suspended shared context safely', async () => {
    const ctx = getSharedAudioContext();
    instances[0].state = 'suspended';

    await resumeSharedAudioContext();
    expect(instances[0].resume).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('running');
  });

  it('does not close the shared AudioContext when sibling services dispose', () => {
    const shared = getSharedAudioContext();
    const audioEl = document.createElement('audio');
    audioService.attachAudioElementVisualization(audioEl, () => {});

    ambientSounds.dispose();
    audioService.dispose();

    expect(instances[0].close).not.toHaveBeenCalled();
    expect(shared.state).toBe('running');
    expect(getSharedAudioContext()).toBe(shared);
  });
});
