/**
 * Easter Eggs UI — Keyboard secret codes, triple-click wiggle & shake surprise
 *
 * @module easter-eggs/secret-triggers
 */

import { celebrationsUI } from '../celebrations.ui.js';
import { soundUI } from '../sound.ui.js';
import type { CanvasAndDanceController } from './canvas-and-dance.js';
import type { SecretCode, TrackedTimeoutFn } from './types.js';

const KONAMI_CODE = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
];
const DISCO_CODE = ['d', 'i', 's', 'c', 'o'];
const MATRIX_CODE = ['m', 'a', 't', 'r', 'i', 'x'];
const RAINBOW_CODE = ['r', 'a', 'i', 'n', 'b', 'o', 'w'];
const TRIPLE_CLICK_TIMEOUT = 400;

interface SecretTriggersDeps {
  canvasAndDance: CanvasAndDanceController;
  trackedTimeout: TrackedTimeoutFn;
  unlockAchievement: (id: string) => void;
}

export class SecretTriggersController {
  private keySequence: string[] = [];
  private lastKeyTime = 0;
  private clickPattern: number[] = [];
  private lastClickTime = 0;
  private discoMode = false;
  private matrixMode = false;

  constructor(private readonly deps: SecretTriggersDeps) {}

  readonly handleKeyDown = (e: KeyboardEvent): void => {
    const now = Date.now();

    if (now - this.lastKeyTime > 2000) {
      this.keySequence = [];
    }

    this.lastKeyTime = now;
    this.keySequence.push(e.key);

    if (this.keySequence.length > 12) {
      this.keySequence.shift();
    }

    this.checkCodes();
  };

  readonly handleAvatarClick = (): void => {
    const now = Date.now();

    if (now - this.lastClickTime > TRIPLE_CLICK_TIMEOUT) {
      this.clickPattern = [];
    }

    this.lastClickTime = now;
    this.clickPattern.push(now);

    if (this.clickPattern.length >= 3) {
      const first = this.clickPattern[0];
      const third = this.clickPattern[2];
      if (first !== undefined && third !== undefined) {
        const timeDiff = third - first;
        if (timeDiff < TRIPLE_CLICK_TIMEOUT * 2) {
          this.triggerSecretWiggle();
          this.clickPattern = [];
        }
      }
    }

    if (this.clickPattern.length > 3) {
      this.clickPattern.shift();
    }
  };

  triggerKonamiCode(): void {
    this.deps.unlockAchievement('konami');

    soundUI.play('celebrate');
    celebrationsUI.warmthGlow({ intensity: 'warm' });
    celebrationsUI.gentleBounce();

    this.deps.canvasAndDance.showSecretMessage('Konami Code', 'Dance party activated!');
    this.deps.canvasAndDance.startDanceParty();

    document.body.classList.add('konami-mode');
    this.deps.trackedTimeout(() => {
      document.body.classList.remove('konami-mode');
      this.deps.canvasAndDance.stopDanceParty();
    }, 8000);
  }

  triggerShakeSurprise(): void {
    this.deps.unlockAchievement('shake');
    soundUI.play('celebrate');
    celebrationsUI.warmthGlow({ intensity: 'warm' });
    celebrationsUI.gentleBounce();

    if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([100, 50, 100]);
      } catch {
        // Vibration not supported
      }
    }
  }

  dispose(): void {
    this.deps.canvasAndDance.stopMatrixRain();
    this.deps.canvasAndDance.stopDanceParty();
    this.discoMode = false;
    this.matrixMode = false;
    document.body.classList.remove('disco-mode', 'rainbow-mode', 'konami-mode');
  }

  private toggleDiscoMode(): void {
    this.discoMode = !this.discoMode;

    if (this.discoMode) {
      this.deps.unlockAchievement('disco');
      soundUI.play('celebrate');
      document.body.classList.add('disco-mode');
      this.deps.canvasAndDance.showSecretMessage('Disco Mode', 'Lights on.');
    } else {
      document.body.classList.remove('disco-mode');
    }
  }

  private toggleMatrixMode(): void {
    this.matrixMode = !this.matrixMode;

    if (this.matrixMode) {
      this.deps.unlockAchievement('matrix');
      this.deps.canvasAndDance.startMatrixRain(() => this.matrixMode);
      this.deps.canvasAndDance.showSecretMessage('Matrix Mode', 'Follow the white rabbit.');
    } else {
      this.deps.canvasAndDance.stopMatrixRain();
    }
  }

  private triggerRainbowMode(): void {
    this.deps.unlockAchievement('rainbow');
    soundUI.play('success');
    document.body.classList.add('rainbow-mode');

    this.deps.canvasAndDance.showSecretMessage('Rainbow Mode', 'Full spectrum.');

    this.deps.trackedTimeout(() => {
      document.body.classList.remove('rainbow-mode');
    }, 10000);
  }

  private triggerSecretWiggle(): void {
    this.deps.unlockAchievement('triple-click');
    const avatar = document.querySelector('.avatar-container');
    if (avatar) {
      avatar.classList.add('secret-wiggle');
      soundUI.play('success');
      this.deps.trackedTimeout(() => {
        avatar.classList.remove('secret-wiggle');
      }, 1000);
    }
  }

  private triggerEasterEgg(code: SecretCode): void {
    switch (code) {
      case 'konami':
        this.triggerKonamiCode();
        break;
      case 'disco':
        this.toggleDiscoMode();
        break;
      case 'matrix':
        this.toggleMatrixMode();
        break;
      case 'rainbow':
        this.triggerRainbowMode();
        break;
    }
  }

  private checkCodes(): void {
    const sequence = this.keySequence.join(',');

    if (sequence.endsWith(KONAMI_CODE.join(','))) {
      this.triggerEasterEgg('konami');
      this.keySequence = [];
    } else if (sequence.endsWith(DISCO_CODE.join(','))) {
      this.triggerEasterEgg('disco');
      this.keySequence = [];
    } else if (sequence.endsWith(MATRIX_CODE.join(','))) {
      this.triggerEasterEgg('matrix');
      this.keySequence = [];
    } else if (sequence.endsWith(RAINBOW_CODE.join(','))) {
      this.triggerEasterEgg('rainbow');
      this.keySequence = [];
    }
  }
}
