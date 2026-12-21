import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setMotionFlagOverride } from '../../src/config/motion-flags.js';
import { holdCrisisFace, releaseCrisisFace } from '../../src/ui/face/crisis-face-hold.js';
import {
  AudioSpringPresenceController,
  disposeAudioSpringPresence,
  initAudioSpringPresence,
  onAudioSpringSpeakingChange,
  settleAudioSpringForHold,
  updateAudioSpringVolume,
} from '../../src/ui/presence/audio-spring-physics.js';

function stubReducedMotion(reduced: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe('AudioSpringPresenceController', () => {
  it('triggers a micro-inhale impulse on speaking onset and responds smoothly to RMS volume', () => {
    const ctrl = new AudioSpringPresenceController();
    ctrl.onSpeakingChange(true);
    const onset = ctrl.step(0.04);
    expect(onset.inhale).toBeGreaterThan(0);

    ctrl.onVoiceVolume(0.8);
    let peakScale = 1;
    let peakGlow = 0;
    for (let i = 0; i < 30; i++) {
      const snap = ctrl.step(1 / 60);
      peakScale = Math.max(peakScale, snap.scale);
      peakGlow = Math.max(peakGlow, snap.glow);
    }
    expect(peakScale).toBeGreaterThan(1.015);
    expect(peakScale).toBeLessThanOrEqual(1.032);
    expect(peakGlow).toBeGreaterThan(0.5);

    ctrl.onSpeakingChange(false);
    let finalSnap = ctrl.snapshot();
    for (let i = 0; i < 90; i++) {
      finalSnap = ctrl.step(1 / 60);
    }
    expect(finalSnap.scale).toBeCloseTo(1, 3);
    expect(finalSnap.glow).toBeCloseTo(0, 3);
    expect(finalSnap.settled).toBe(true);
  });

  it('freezes immediately to neutral when freezeNeutral is called', () => {
    const ctrl = new AudioSpringPresenceController();
    ctrl.onSpeakingChange(true);
    ctrl.onVoiceVolume(0.9);
    ctrl.step(0.05);
    const neutral = ctrl.freezeNeutral();
    expect(neutral).toEqual({ scale: 1, glow: 0, inhale: 0, settled: true });
  });
});

describe('audio-spring-physics DOM & safety lifecycle', () => {
  let container: HTMLDivElement;
  let rafQueue: FrameRequestCallback[];

  beforeEach(() => {
    rafQueue = [];
    stubReducedMotion(false);
    releaseCrisisFace();
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    disposeAudioSpringPresence();
    container.remove();
    releaseCrisisFace();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is a complete no-op when audioSpringPresence flag is off', () => {
    initAudioSpringPresence(container);
    onAudioSpringSpeakingChange(true);
    updateAudioSpringVolume(0.8);
    expect(rafQueue).toHaveLength(0);
    expect(container.style.getPropertyValue('--presence-spring-scale')).toBe('');
  });

  it('writes spring CSS variables when enabled and freezes to neutral on crisis hold', () => {
    setMotionFlagOverride('audioSpringPresence', 'on');
    initAudioSpringPresence(container);
    onAudioSpringSpeakingChange(true);
    updateAudioSpringVolume(0.75);
    expect(rafQueue.length).toBeGreaterThan(0);

    const first = rafQueue.shift();
    first?.(16);
    const second = rafQueue.shift();
    second?.(48);
    expect(Number(container.style.getPropertyValue('--presence-spring-scale'))).toBeGreaterThan(1);

    holdCrisisFace();
    settleAudioSpringForHold();
    expect(container.style.getPropertyValue('--presence-spring-scale')).toBe('1');
    expect(container.style.getPropertyValue('--presence-spring-glow')).toBe('0');
    expect(container.style.getPropertyValue('--presence-inhale')).toBe('0');
  });

  it('freezes to neutral under prefers-reduced-motion: reduce', () => {
    setMotionFlagOverride('audioSpringPresence', 'on');
    stubReducedMotion(true);
    initAudioSpringPresence(container);
    onAudioSpringSpeakingChange(true);
    updateAudioSpringVolume(0.9);
    expect(rafQueue).toHaveLength(0);
    expect(container.style.getPropertyValue('--presence-spring-scale')).toBe('1');
    expect(container.style.getPropertyValue('--presence-spring-glow')).toBe('0');
  });
});
