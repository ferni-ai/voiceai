/**
 * Easter Eggs UI — Random personality quirks and late-night sleepy behavior
 *
 * @module easter-eggs/quirks-and-sleep
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { TrackedTimeoutFn } from './types.js';

function quirkCuriousLook(): void {
  const avatar = document.querySelector('.avatar-container');
  if (!avatar || !(avatar instanceof HTMLElement)) return;

  avatar.animate(
    [
      { transform: 'rotate(0deg)', offset: 0 },
      { transform: 'rotate(-5deg) translateX(-3px)', offset: 0.2 },
      { transform: 'rotate(-5deg) translateX(-3px)', offset: 0.4 },
      { transform: 'rotate(5deg) translateX(3px)', offset: 0.6 },
      { transform: 'rotate(5deg) translateX(3px)', offset: 0.8 },
      { transform: 'rotate(0deg)', offset: 1 },
    ],
    {
      duration: DURATION.AMBIENT_FAST * 0.66, // ~2000ms quirk
      easing: EASING.EASE_IN_OUT,
    }
  );
}

function quirkSleepyYawn(): void {
  const avatar = document.querySelector('.avatar-container');
  if (!avatar || !(avatar instanceof HTMLElement)) return;

  avatar.animate(
    [
      { transform: 'scale(1)', offset: 0 },
      { transform: 'scale(1.05, 0.95) translateY(-3px)', offset: 0.2 },
      { transform: 'scale(1.08, 0.92) translateY(-5px)', offset: 0.4 },
      { transform: 'scale(1.06, 0.94) translateY(-4px)', offset: 0.6 },
      { transform: 'scale(0.98, 1.02) translateY(2px)', offset: 0.8 },
      { transform: 'scale(1)', offset: 1 },
    ],
    {
      duration: DURATION.AMBIENT_FAST * 0.83, // ~2500ms quirk
      easing: EASING.EASE_IN_OUT,
    }
  );
}

function quirkHappyBounce(): void {
  const avatar = document.querySelector('.avatar-container');
  if (!avatar || !(avatar instanceof HTMLElement)) return;

  avatar.animate(
    [
      { transform: 'translateY(0)', offset: 0 },
      { transform: 'translateY(-8px)', offset: 0.15 },
      { transform: 'translateY(2px)', offset: 0.35 },
      { transform: 'translateY(-4px)', offset: 0.55 },
      { transform: 'translateY(1px)', offset: 0.75 },
      { transform: 'translateY(0)', offset: 1 },
    ],
    {
      duration: DURATION.CELEBRATION,
      easing: EASING.SPRING,
    }
  );
}

function quirkLookAround(): void {
  const avatar = document.querySelector('.avatar-container');
  if (!avatar || !(avatar instanceof HTMLElement)) return;

  avatar.animate(
    [
      { transform: 'translateX(0) rotate(0deg)', offset: 0 },
      { transform: 'translateX(-5px) rotate(-2deg)', offset: 0.25 },
      { transform: 'translateX(0) rotate(0deg)', offset: 0.5 },
      { transform: 'translateX(5px) rotate(2deg)', offset: 0.75 },
      { transform: 'translateX(0) rotate(0deg)', offset: 1 },
    ],
    {
      duration: DURATION.GLACIAL,
      easing: EASING.EASE_IN_OUT,
    }
  );
}

function quirkBirdWatching(): void {
  const avatar = document.querySelector('.avatar-container');
  if (!avatar || !(avatar instanceof HTMLElement)) return;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  avatar.animate(
    [
      { transform: 'translateY(0) rotate(0)', offset: 0 },
      { transform: 'translateY(-3px) rotate(-5deg)', offset: 0.15 },
      { transform: 'translateY(-5px) rotate(-3deg)', offset: 0.3 },
      { transform: 'translateY(-4px) rotate(0deg)', offset: 0.45 },
      { transform: 'translateY(-3px) rotate(3deg)', offset: 0.6 },
      { transform: 'translateY(-2px) rotate(5deg)', offset: 0.75 },
      { transform: 'translateY(0) rotate(0)', offset: 1 },
    ],
    {
      duration: DURATION.GLACIAL * 1.5,
      easing: EASING.EASE_IN_OUT,
    }
  );
}

export class QuirksAndSleepController {
  private lastQuirkTime = 0;
  private quirkTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private sleepyModeActive = false;
  private sleepyCheckInterval: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly trackedTimeout: TrackedTimeoutFn) {}

  start(): void {
    this.scheduleRandomQuirk();
    this.checkSleepyMode();
    this.sleepyCheckInterval = setInterval(() => this.checkSleepyMode(), 60000);
  }

  readonly triggerSleepyBehavior = (): void => {
    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    avatar.animate(
      [
        { transform: 'scale(1) translateY(0)', offset: 0 },
        { transform: 'scale(0.98) translateY(3px)', offset: 0.3 },
        { transform: 'scale(0.96) translateY(8px)', offset: 0.5 },
        { transform: 'scale(0.96) translateY(8px)', offset: 0.6 },
        { transform: 'scale(1.02) translateY(-5px)', offset: 0.7 },
        { transform: 'scale(1) translateY(0)', offset: 1 },
      ],
      {
        duration: DURATION.GLACIAL * 1.5,
        easing: EASING.EASE_IN_OUT,
      }
    );
  };

  dispose(): void {
    if (this.quirkTimeoutId) {
      clearTimeout(this.quirkTimeoutId);
      this.quirkTimeoutId = null;
    }

    if (this.sleepyCheckInterval) {
      clearInterval(this.sleepyCheckInterval);
      this.sleepyCheckInterval = null;
    }

    this.sleepyModeActive = false;
  }

  private checkSleepyMode(): void {
    const hour = new Date().getHours();
    const shouldBeSleepy = hour >= 0 && hour < 5;

    if (shouldBeSleepy && !this.sleepyModeActive) {
      this.sleepyModeActive = true;
    } else if (!shouldBeSleepy && this.sleepyModeActive) {
      this.sleepyModeActive = false;
    }
  }

  private triggerRandomQuirk(): void {
    const isConnected = document.body.classList.contains('connected');
    if (isConnected) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const now = performance.now();
    if (now - this.lastQuirkTime < 10000) return;
    this.lastQuirkTime = now;

    let quirks = [quirkCuriousLook, quirkHappyBounce, quirkLookAround, quirkBirdWatching];

    if (this.sleepyModeActive) {
      quirks = [
        quirkSleepyYawn,
        quirkSleepyYawn,
        this.triggerSleepyBehavior,
        quirkCuriousLook,
        quirkLookAround,
      ];
    } else {
      quirks.push(quirkSleepyYawn);
    }

    const randomQuirk = quirks[Math.floor(Math.random() * quirks.length)];
    randomQuirk?.();
  }

  private scheduleRandomQuirk(): void {
    const delay = 30000 + Math.random() * 90000;

    this.quirkTimeoutId = this.trackedTimeout(() => {
      this.triggerRandomQuirk();
      this.scheduleRandomQuirk();
    }, delay);
  }
}
