/**
 * Easter Eggs UI — Device motion (shake) and gyroscope tilt response
 *
 * @module easter-eggs/motion-and-tilt
 */

import { appState } from '../../state/app.state.js';
import { createShakeDetector } from '../shake-detector.js';

interface MotionAndTiltDeps {
  onShake: () => void;
  unlockAchievement: (id: string) => void;
  isAchievementUnlocked: (id: string) => boolean;
  recordActivity: () => void;
}

export class MotionAndTiltController {
  // Gravity left out, so a phone held still never counts (shake-detector.ts).
  private readonly shakeDetector = createShakeDetector();
  private tiltEnabled = false;
  private tiltAnimationId: number | null = null;

  constructor(private readonly deps: MotionAndTiltDeps) {}

  attach(): void {
    // Listen for shake gesture (mobile); iOS 13+ requires permission for DeviceMotion
    if (window.DeviceMotionEvent) {
      const requestMotionPermission = async () => {
        const DeviceMotionEventWithPermission = DeviceMotionEvent as unknown as {
          requestPermission?: () => Promise<'granted' | 'denied'>;
        };

        if (typeof DeviceMotionEventWithPermission.requestPermission === 'function') {
          try {
            const permission = await DeviceMotionEventWithPermission.requestPermission();
            if (permission === 'granted') {
              window.addEventListener('devicemotion', this.handleDeviceMotion);
              this.initTiltResponse();
            }
          } catch {
            // Permission denied or error - silently ignore
          }
        } else {
          window.addEventListener('devicemotion', this.handleDeviceMotion);
          this.initTiltResponse();
        }
      };

      // Request on first user interaction (required for iOS)
      document.addEventListener('click', () => void requestMotionPermission(), { once: true });
    }

    // Also try DeviceOrientation for tilt (separate from motion)
    if (window.DeviceOrientationEvent) {
      document.addEventListener(
        'click',
        () => {
          this.initTiltResponse();
        },
        { once: true }
      );
    }
  }

  dispose(): void {
    window.removeEventListener('devicemotion', this.handleDeviceMotion);

    if (this.tiltAnimationId) {
      cancelAnimationFrame(this.tiltAnimationId);
      this.tiltAnimationId = null;
    }

    this.tiltEnabled = false;
  }

  private readonly handleDeviceMotion = (e: DeviceMotionEvent): void => {
    if (!this.shakeDetector.onMotion(e)) return;
    // On a call the phone moves in a hand or a pocket: no surprise chime over the voices.
    // (Read the call state itself: nothing sets a `connected` class on <body>.)
    if (appState.get('connection') !== 'disconnected') return;
    this.deps.onShake();
  };

  private initTiltResponse(): void {
    if (this.tiltEnabled) return;
    if (!window.DeviceOrientationEvent) return;

    const handleOrientation = (e: DeviceOrientationEvent) => {
      const gamma = e.gamma ?? 0;

      if (Math.abs(gamma) < 10) {
        this.resetTiltPosition();
        return;
      }

      this.tiltEnabled = true;
      this.applyTiltEffect(gamma);
    };

    window.addEventListener('deviceorientation', handleOrientation);
  }

  private applyTiltEffect(gamma: number): void {
    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    if (Math.abs(gamma) > 25 && !this.deps.isAchievementUnlocked('tilt')) {
      this.deps.unlockAchievement('tilt');
    }

    const slideX = Math.max(-30, Math.min(30, gamma * 0.8));
    const tilt = gamma * 0.1;

    avatar.style.transition = 'transform 150ms ease-out';
    avatar.style.transform = `translateX(${slideX}px) rotate(${tilt}deg)`;

    this.deps.recordActivity();
  }

  private resetTiltPosition(): void {
    const avatar = document.querySelector('.avatar-container');
    if (avatar instanceof HTMLElement && this.tiltEnabled) {
      avatar.style.transition = 'transform 300ms ease-out';
      avatar.style.transform = '';
    }
  }
}
