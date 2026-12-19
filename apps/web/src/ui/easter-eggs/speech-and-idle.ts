/**
 * Easter Eggs UI — Speech reactions (thank you, laughter, sighs) & idle daydreaming
 *
 * @module easter-eggs/speech-and-idle
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { celebrationsUI } from '../celebrations.ui.js';
import { soundUI } from '../sound.ui.js';

const IDLE_THRESHOLD = 45000; // 45 seconds to start daydreaming
const DAYDREAM_DURATION = 4000; // How long the daydream animation lasts

interface TranscriptEventDetail {
  type?: string;
  text?: unknown;
  isFinal?: boolean;
}

interface AudioLevelEventDetail {
  isSpeaking?: boolean;
}

export class SpeechAndIdleController {
  private lastActivityTime = Date.now();
  private isDaydreaming = false;
  private idleCheckInterval: ReturnType<typeof setInterval> | null = null;
  private lastLaughTime = 0;
  private lastSighTime = 0;
  private lastThankYouTime = 0;

  attach(): void {
    document.addEventListener('click', this.recordActivity);
    document.addEventListener('touchstart', this.recordActivity, { passive: true });
    document.addEventListener('keydown', this.recordActivity);

    this.idleCheckInterval = setInterval(() => this.checkIdleState(), 5000);

    window.addEventListener('ferni:transcript', this.handleTranscriptForReactions as EventListener);
    window.addEventListener(
      'ferni:user-audio-level',
      this.handleAudioLevelForReactions as EventListener
    );
  }

  dispose(): void {
    document.removeEventListener('click', this.recordActivity);
    document.removeEventListener('touchstart', this.recordActivity);
    document.removeEventListener('keydown', this.recordActivity);

    window.removeEventListener(
      'ferni:transcript',
      this.handleTranscriptForReactions as EventListener
    );
    window.removeEventListener(
      'ferni:user-audio-level',
      this.handleAudioLevelForReactions as EventListener
    );

    if (this.idleCheckInterval) {
      clearInterval(this.idleCheckInterval);
      this.idleCheckInterval = null;
    }

    this.isDaydreaming = false;
  }

  readonly recordActivity = (): void => {
    this.lastActivityTime = Date.now();

    if (this.isDaydreaming) {
      this.snapOutOfDaydream();
    }
  };

  triggerThankYouBeam(): void {
    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    this.recordActivity();

    celebrationsUI.warmthGlow({ intensity: 'warm' });

    avatar.animate(
      [
        { transform: 'scale(1)', offset: 0 },
        { transform: 'scale(1.08) translateY(-3px)', offset: 0.2 },
        { transform: 'scale(1.05) rotate(-2deg)', offset: 0.4 },
        { transform: 'scale(1.05) rotate(2deg)', offset: 0.6 },
        { transform: 'scale(1.02)', offset: 0.8 },
        { transform: 'scale(1)', offset: 1 },
      ],
      {
        duration: DURATION.DRAMATIC,
        easing: EASING.SPRING,
      }
    );
  }

  triggerLaughterEcho(): void {
    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    const now = Date.now();
    if (now - this.lastLaughTime < 3000) return;
    this.lastLaughTime = now;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    this.recordActivity();

    avatar.animate(
      [
        { transform: 'scale(1) rotate(0)', offset: 0 },
        { transform: 'scale(1.06) translateY(-4px) rotate(-2deg)', offset: 0.15 },
        { transform: 'scale(0.98) translateY(2px) rotate(1deg)', offset: 0.3 },
        { transform: 'scale(1.04) translateY(-3px) rotate(-1deg)', offset: 0.45 },
        { transform: 'scale(0.99) translateY(1px) rotate(0.5deg)', offset: 0.6 },
        { transform: 'scale(1.02) translateY(-1px)', offset: 0.75 },
        { transform: 'scale(1)', offset: 1 },
      ],
      {
        duration: DURATION.CELEBRATION,
        easing: EASING.SPRING,
      }
    );
  }

  triggerSighEmpathy(): void {
    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    const now = Date.now();
    if (now - this.lastSighTime < 5000) return;
    this.lastSighTime = now;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    this.recordActivity();

    avatar.animate(
      [
        { transform: 'scale(1) translateY(0)', offset: 0 },
        { transform: 'scale(1.02) translateY(-5px) rotate(-2deg)', offset: 0.3 },
        { transform: 'scale(1.02) translateY(-5px) rotate(-2deg)', offset: 0.6 },
        { transform: 'scale(1) translateY(0) rotate(0)', offset: 1 },
      ],
      {
        duration: DURATION.GLACIAL,
        easing: EASING.GENTLE,
      }
    );
  }

  private readonly handleTranscriptForReactions = (
    e: CustomEvent<TranscriptEventDetail>
  ): void => {
    const { type, text: transcript, isFinal } = e.detail ?? {};
    if (type !== 'user' || !isFinal || !transcript || typeof transcript !== 'string') return;

    const text = transcript.toLowerCase();
    const now = Date.now();

    if (
      (text.includes('thank you') || text.includes('thanks') || text.includes('appreciate')) &&
      now - this.lastThankYouTime > 5000
    ) {
      this.lastThankYouTime = now;
      this.triggerThankYouBeam();
    }
  };

  private readonly handleAudioLevelForReactions = (
    e: CustomEvent<AudioLevelEventDetail>
  ): void => {
    const { isSpeaking } = e.detail ?? {};
    if (!isSpeaking) return;
  };

  private checkIdleState(): void {
    const now = Date.now();
    const idleTime = now - this.lastActivityTime;

    const isConnected = document.body.classList.contains('connected');
    if (isConnected) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    if (idleTime > IDLE_THRESHOLD && !this.isDaydreaming) {
      this.startDaydreaming();
    }
  }

  private startDaydreaming(): void {
    this.isDaydreaming = true;

    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    avatar.animate(
      [
        { transform: 'translateX(0) rotate(0)', offset: 0 },
        { transform: 'translateX(8px) rotate(5deg) scale(0.98)', offset: 0.3 },
        { transform: 'translateX(10px) rotate(6deg) scale(0.97)', offset: 0.5 },
        { transform: 'translateX(10px) rotate(6deg) scale(0.97)', offset: 0.8 },
        { transform: 'translateX(8px) rotate(5deg) scale(0.98)', offset: 1 },
      ],
      {
        duration: DAYDREAM_DURATION,
        easing: EASING.EASE_IN_OUT,
        fill: 'forwards',
      }
    );
  }

  private snapOutOfDaydream(): void {
    this.isDaydreaming = false;

    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    avatar.animate(
      [
        { transform: 'translateX(10px) rotate(6deg) scale(0.97)', offset: 0 },
        { transform: 'translateX(-5px) rotate(-3deg) scale(1.05)', offset: 0.2 },
        { transform: 'translateX(3px) rotate(2deg) scale(0.98)', offset: 0.4 },
        { transform: 'translateX(-1px) rotate(-0.5deg) scale(1.01)', offset: 0.7 },
        { transform: 'translateX(0) rotate(0) scale(1)', offset: 1 },
      ],
      {
        duration: DURATION.DELIBERATE,
        easing: EASING.SPRING,
      }
    );

    soundUI.play('click');
  }
}
