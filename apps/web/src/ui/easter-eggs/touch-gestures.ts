/**
 * Easter Eggs UI — Long-press petting and pull-to-stretch touch gestures
 *
 * @module easter-eggs/touch-gestures
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { soundUI } from '../sound.ui.js';
import { getPettingStylesText } from './styles.js';
import type { EasterEggsCssTokens, TrackedTimeoutFn } from './types.js';

const LONG_PRESS_DURATION = 500; // ms to trigger petting

interface TouchGesturesDeps {
  tokens: EasterEggsCssTokens;
  trackedTimeout: TrackedTimeoutFn;
  unlockAchievement: (id: string) => void;
  recordActivity: () => void;
  isEyePokeActive: () => boolean;
}

export class TouchGesturesController {
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private isPetting = false;
  private pullStartY = 0;
  private isPulling = false;
  private currentStretch = 0;

  constructor(private readonly deps: TouchGesturesDeps) {}

  attach(avatarContainer: Element | null): void {
    avatarContainer?.addEventListener('mousedown', this.handlePressStart as EventListener);
    avatarContainer?.addEventListener('touchstart', this.handlePressStart as EventListener, {
      passive: true,
    });
    avatarContainer?.addEventListener('mouseup', this.handlePressEnd);
    avatarContainer?.addEventListener('mouseleave', this.handlePressEnd);
    avatarContainer?.addEventListener('touchend', this.handlePressEnd);
    avatarContainer?.addEventListener('touchcancel', this.handlePressEnd);

    avatarContainer?.addEventListener('touchstart', this.handlePullStart as EventListener, {
      passive: true,
    });
    avatarContainer?.addEventListener('touchmove', this.handlePullMove as EventListener, {
      passive: false,
    });
    avatarContainer?.addEventListener('touchend', this.handlePullEnd);
  }

  dispose(avatarContainer: Element | null): void {
    avatarContainer?.removeEventListener('mousedown', this.handlePressStart as EventListener);
    avatarContainer?.removeEventListener('touchstart', this.handlePressStart as EventListener);
    avatarContainer?.removeEventListener('mouseup', this.handlePressEnd);
    avatarContainer?.removeEventListener('mouseleave', this.handlePressEnd);
    avatarContainer?.removeEventListener('touchend', this.handlePressEnd);
    avatarContainer?.removeEventListener('touchcancel', this.handlePressEnd);

    avatarContainer?.removeEventListener('touchstart', this.handlePullStart as EventListener);
    avatarContainer?.removeEventListener('touchmove', this.handlePullMove as EventListener);
    avatarContainer?.removeEventListener('touchend', this.handlePullEnd);

    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    this.isPetting = false;
    this.isPulling = false;
  }

  private readonly handlePressStart = (_e: MouseEvent | TouchEvent): void => {
    if (this.deps.isEyePokeActive() || this.isPulling) return;

    this.deps.recordActivity();

    this.longPressTimer = this.deps.trackedTimeout(() => {
      this.startPetting();
    }, LONG_PRESS_DURATION);
  };

  private readonly handlePressEnd = (): void => {
    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }

    if (this.isPetting) {
      this.endPetting();
    }
  };

  private startPetting(): void {
    this.isPetting = true;
    this.deps.unlockAchievement('petting');

    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    avatar.style.transition = 'transform 300ms ease-out';
    avatar.style.transform = 'scale(1.05) translateY(-3px)';
    avatar.classList.add('being-petted');

    if (!document.getElementById('petting-styles')) {
      const style = document.createElement('style');
      style.id = 'petting-styles';
      style.textContent = getPettingStylesText(this.deps.tokens);
      document.head.appendChild(style);
    }

    soundUI.play('success');
  }

  private endPetting(): void {
    this.isPetting = false;

    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    avatar.classList.remove('being-petted');

    avatar.animate(
      [
        { transform: 'scale(1.05) translateY(-3px)' },
        { transform: 'scale(1) translateX(-4px) rotate(-3deg)' },
        { transform: 'scale(1) translateX(4px) rotate(3deg)' },
        { transform: 'scale(1) translateX(-2px) rotate(-1deg)' },
        { transform: 'scale(1) translateX(0) rotate(0)' },
      ],
      {
        duration: DURATION.CELEBRATION,
        easing: EASING.SPRING,
      }
    );

    avatar.style.transition = '';
    avatar.style.transform = '';
  }

  private readonly handlePullStart = (e: TouchEvent): void => {
    if (this.isPetting || this.deps.isEyePokeActive()) return;

    const touch = e.touches[0];
    if (touch) {
      this.pullStartY = touch.clientY;
      this.isPulling = false;
      this.currentStretch = 0;
    }
  };

  private readonly handlePullMove = (e: TouchEvent): void => {
    if (this.pullStartY === 0) return;

    const touch = e.touches[0];
    if (!touch) return;

    const deltaY = touch.clientY - this.pullStartY;

    if (deltaY > 20) {
      this.isPulling = true;
      this.deps.recordActivity();
      e.preventDefault();

      this.currentStretch = Math.min(60, deltaY * 0.5);

      const avatar = document.querySelector('.avatar-container');
      if (avatar instanceof HTMLElement) {
        const scaleY = 1 + this.currentStretch / 100;
        const scaleX = 1 - this.currentStretch / 300;
        avatar.style.transform = `scaleX(${scaleX}) scaleY(${scaleY}) translateY(${this.currentStretch / 3}px)`;
        avatar.style.transition = 'none';
      }
    }
  };

  private readonly handlePullEnd = (): void => {
    if (!this.isPulling) {
      this.pullStartY = 0;
      return;
    }

    this.isPulling = false;
    this.pullStartY = 0;

    const avatar = document.querySelector('.avatar-container');
    if (!avatar || !(avatar instanceof HTMLElement)) return;

    if (this.currentStretch > 30) {
      this.deps.unlockAchievement('stretch');
      soundUI.play('click');

      avatar.animate(
        [
          { transform: avatar.style.transform },
          { transform: 'scaleX(1.15) scaleY(0.85) translateY(5px)', offset: 0.2 },
          { transform: 'scaleX(0.95) scaleY(1.08) translateY(-8px)', offset: 0.4 },
          { transform: 'scaleX(1.03) scaleY(0.97) translateY(2px)', offset: 0.7 },
          { transform: 'scale(1) translateY(0)', offset: 1 },
        ],
        {
          duration: DURATION.DRAMATIC,
          easing: EASING.SPRING,
        }
      );
    }

    avatar.style.transform = '';
    avatar.style.transition = '';
    this.currentStretch = 0;
  };
}
