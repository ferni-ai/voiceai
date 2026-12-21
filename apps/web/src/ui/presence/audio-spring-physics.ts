/**
 * Audio-Envelope 2nd-Order Spring Physics Presence (`audioSpringPresence`).
 *
 * Drives smooth, physically grounded CSS custom properties on the avatar
 * container (`--presence-spring-scale`, `--presence-spring-glow`,
 * `--presence-inhale`) from live speech RMS envelope and speaking onset/settle
 * transitions:
 * - Speaking onset triggers a subtle micro-inhale impulse before the first word.
 * - Active speech couples body scale and halo glow via two damped springs.
 * - Barge-in / speaking stop settles cleanly to neutral with zero abrupt snap.
 * - Respects `avatarMotionAllowed('voicePulse')` (immediately freezes to calm
 *   neutral under `prefers-reduced-motion: reduce` or crisis face hold).
 *
 * @module ui/presence/audio-spring-physics
 */

import { isMotionFlagOn } from '../../config/motion-flags.js';
import { avatarMotionAllowed } from '../avatar-motion/motion-allowed.js';

interface SpringChannel {
  position: number;
  velocity: number;
  target: number;
  readonly stiffness: number;
  readonly damping: number;
}

export interface AudioSpringSnapshot {
  readonly scale: number;
  readonly glow: number;
  readonly inhale: number;
  readonly settled: boolean;
}

const MAX_DT_SECONDS = 0.05;
const SUBSTEP_SECONDS = 1 / 120;
const SETTLE_EPSILON = 0.0005;
const MAX_SCALE_DELTA = 0.032;
const INHALE_IMPULSE_VELOCITY = 0.24;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function stepChannel(channel: SpringChannel, dt: number): void {
  const force = -channel.stiffness * (channel.position - channel.target);
  const dampingForce = -channel.damping * channel.velocity;
  const accel = force + dampingForce;
  channel.velocity += accel * dt;
  channel.position += channel.velocity * dt;
}

function isChannelSettled(channel: SpringChannel): boolean {
  return (
    Math.abs(channel.position - channel.target) < SETTLE_EPSILON &&
    Math.abs(channel.velocity) < SETTLE_EPSILON
  );
}

/** Deterministic 2nd-order damped-spring kinematics controller for avatar voice presence. */
export class AudioSpringPresenceController {
  private readonly scaleSpring: SpringChannel = {
    position: 0,
    velocity: 0,
    target: 0,
    stiffness: 220,
    damping: 26,
  };

  private readonly glowSpring: SpringChannel = {
    position: 0,
    velocity: 0,
    target: 0,
    stiffness: 140,
    damping: 22,
  };

  private readonly inhaleSpring: SpringChannel = {
    position: 0,
    velocity: 0,
    target: 0,
    stiffness: 180,
    damping: 24,
  };

  private speaking = false;

  onSpeakingChange(speaking: boolean): void {
    if (this.speaking === speaking) return;
    this.speaking = speaking;
    if (speaking) {
      this.inhaleSpring.velocity += INHALE_IMPULSE_VELOCITY;
    } else {
      this.scaleSpring.target = 0;
      this.glowSpring.target = 0;
      this.inhaleSpring.target = 0;
    }
  }

  onVoiceVolume(rms: number): void {
    const level = this.speaking ? clampUnit(rms) : 0;
    this.scaleSpring.target = level * MAX_SCALE_DELTA;
    this.glowSpring.target = level;
  }

  step(dtSeconds: number): AudioSpringSnapshot {
    const clamped = Math.max(0, Math.min(MAX_DT_SECONDS, dtSeconds));
    let remaining = clamped;
    while (remaining > 0) {
      const h = Math.min(SUBSTEP_SECONDS, remaining);
      stepChannel(this.scaleSpring, h);
      stepChannel(this.glowSpring, h);
      stepChannel(this.inhaleSpring, h);
      remaining -= h;
    }
    return this.snapshot();
  }

  freezeNeutral(): AudioSpringSnapshot {
    this.speaking = false;
    for (const ch of [this.scaleSpring, this.glowSpring, this.inhaleSpring]) {
      ch.position = 0;
      ch.velocity = 0;
      ch.target = 0;
    }
    return this.snapshot();
  }

  snapshot(): AudioSpringSnapshot {
    const settled =
      isChannelSettled(this.scaleSpring) &&
      isChannelSettled(this.glowSpring) &&
      isChannelSettled(this.inhaleSpring);
    const scaleOffset = Math.max(
      -MAX_SCALE_DELTA,
      Math.min(MAX_SCALE_DELTA, this.scaleSpring.position)
    );
    const glow = clampUnit(this.glowSpring.position);
    const inhale = Math.max(0, Math.min(1, this.inhaleSpring.position));
    return {
      scale: Number((1 + scaleOffset).toFixed(4)),
      glow: Number(glow.toFixed(4)),
      inhale: Number(inhale.toFixed(4)),
      settled,
    };
  }
}

let controller: AudioSpringPresenceController | null = null;
let targetElement: HTMLElement | null = null;
let rafId: number | null = null;
let lastFrameMs: number | null = null;

function applyToTarget(snap: AudioSpringSnapshot): void {
  if (!targetElement) return;
  targetElement.style.setProperty('--presence-spring-scale', String(snap.scale));
  targetElement.style.setProperty('--presence-spring-glow', String(snap.glow));
  targetElement.style.setProperty('--presence-inhale', String(snap.inhale));
}

function clearTargetProperties(el: HTMLElement | null): void {
  if (!el) return;
  el.style.removeProperty('--presence-spring-scale');
  el.style.removeProperty('--presence-spring-glow');
  el.style.removeProperty('--presence-inhale');
}

function stopLoop(): void {
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
  }
  rafId = null;
  lastFrameMs = null;
}

function canAnimate(): boolean {
  return isMotionFlagOn('audioSpringPresence') && avatarMotionAllowed('voicePulse');
}

function tick(nowMs: number): void {
  rafId = null;
  if (!controller || !targetElement) return;
  if (!canAnimate()) {
    applyToTarget(controller.freezeNeutral());
    return;
  }
  const dt = lastFrameMs === null ? 1 / 60 : (nowMs - lastFrameMs) / 1000;
  lastFrameMs = nowMs;
  const snap = controller.step(dt);
  applyToTarget(snap);
  if (!snap.settled && typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(tick);
  }
}

function ensureRunning(): void {
  if (rafId !== null || typeof requestAnimationFrame !== 'function') return;
  lastFrameMs = null;
  rafId = requestAnimationFrame(tick);
}

/** Attach audio-envelope spring physics to the avatar container when enabled. */
export function initAudioSpringPresence(target: HTMLElement | null): void {
  disposeAudioSpringPresence();
  targetElement = target;
  controller = new AudioSpringPresenceController();
}

/** Feed live speech RMS envelope `[0, 1]` into the spring presence system. */
export function updateAudioSpringVolume(rms: number): void {
  if (!controller || !targetElement) return;
  if (!canAnimate()) {
    stopLoop();
    if (isMotionFlagOn('audioSpringPresence')) applyToTarget(controller.freezeNeutral());
    return;
  }
  controller.onVoiceVolume(rms);
  ensureRunning();
}

/** Notify speaking state transitions (triggers micro-inhale on start, smooth settle on stop). */
export function onAudioSpringSpeakingChange(speaking: boolean): void {
  if (!controller || !targetElement) return;
  if (!canAnimate()) {
    stopLoop();
    if (isMotionFlagOn('audioSpringPresence')) applyToTarget(controller.freezeNeutral());
    return;
  }
  controller.onSpeakingChange(speaking);
  ensureRunning();
}

/** Immediately freeze springs to calm neutral when a crisis hold begins. */
export function settleAudioSpringForHold(): void {
  stopLoop();
  if (!controller) return;
  const snap = controller.freezeNeutral();
  if (isMotionFlagOn('audioSpringPresence')) applyToTarget(snap);
}

/** Dispose RAF handle and clean up CSS custom properties on teardown. */
export function disposeAudioSpringPresence(): void {
  stopLoop();
  clearTargetProperties(targetElement);
  targetElement = null;
  controller = null;
}
