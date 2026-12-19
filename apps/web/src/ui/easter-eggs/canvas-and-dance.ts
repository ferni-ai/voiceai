/**
 * Easter Eggs UI — Matrix rain canvas, zen dance party, secret banners & HMR cleanup
 *
 * @module easter-eggs/canvas-and-dance
 */

import { getMatrixCanvasCssText } from './styles.js';
import type { EasterEggsCssTokens, TrackedTimeoutFn } from './types.js';

export class CanvasAndDanceController {
  private matrixCanvas: HTMLCanvasElement | null = null;
  private matrixAnimationId: number | null = null;
  private dancePartyMode = false;
  private danceAnimationId: number | null = null;

  constructor(
    private readonly tokens: EasterEggsCssTokens,
    private readonly trackedTimeout: TrackedTimeoutFn
  ) {}

  /**
   * Clean up any orphaned elements from HMR reloads
   */
  cleanupOrphanedElements(): void {
    document.querySelectorAll('.disco-ball').forEach((el) => el.remove());
    document.querySelectorAll('.disco-floor').forEach((el) => el.remove());
    document.querySelectorAll('.matrix-canvas').forEach((el) => el.remove());
    document.querySelectorAll('.dance-party-container').forEach((el) => el.remove());
    document.querySelectorAll('.easter-egg-achievement-badge').forEach((el) => el.remove());
  }

  startMatrixRain(isMatrixModeActive: () => boolean): void {
    this.matrixCanvas = document.createElement('canvas');
    this.matrixCanvas.id = 'matrixCanvas';
    this.matrixCanvas.style.cssText = getMatrixCanvasCssText();

    document.body.insertBefore(this.matrixCanvas, document.body.firstChild);

    const ctx = this.matrixCanvas.getContext('2d')!;
    this.matrixCanvas.width = window.innerWidth;
    this.matrixCanvas.height = window.innerHeight;

    const columns = Math.floor(this.matrixCanvas.width / 20);
    const drops: number[] = new Array<number>(columns).fill(1);
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$¥£€@#%&*';

    const drawMatrix = (): void => {
      if (!ctx || !this.matrixCanvas) return;

      ctx.fillStyle = this.tokens.matrixBg;
      ctx.fillRect(0, 0, this.matrixCanvas.width, this.matrixCanvas.height);

      ctx.fillStyle = this.tokens.matrixFg;
      ctx.font = '15px monospace';

      for (let i = 0; i < drops.length; i++) {
        const dropValue = drops[i] ?? 1;
        const char = chars[Math.floor(Math.random() * chars.length)] ?? 'A';
        ctx.fillText(char, i * 20, dropValue * 20);

        if (dropValue * 20 > this.matrixCanvas.height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i] = dropValue + 1;
      }

      if (isMatrixModeActive()) {
        this.matrixAnimationId = requestAnimationFrame(drawMatrix);
      }
    };

    drawMatrix();
  }

  stopMatrixRain(): void {
    if (this.matrixAnimationId) {
      cancelAnimationFrame(this.matrixAnimationId);
      this.matrixAnimationId = null;
    }

    if (this.matrixCanvas) {
      this.matrixCanvas.remove();
      this.matrixCanvas = null;
    }
  }

  showSecretMessage(title: string, subtitle: string): void {
    const message = document.createElement('div');
    message.className = 'secret-message';
    message.innerHTML = `
    <div class="secret-title">${title}</div>
    <div class="secret-subtitle">${subtitle}</div>
  `;

    document.body.appendChild(message);

    requestAnimationFrame(() => {
      message.classList.add('visible');
    });

    this.trackedTimeout(() => {
      message.classList.remove('visible');
      this.trackedTimeout(() => message.remove(), 500);
    }, 3000);
  }

  /**
   * Start a zen-inspired celebration.
   * Creates a harmonious, synchronized breathing effect across all elements.
   */
  startDanceParty(): void {
    if (this.dancePartyMode) return;
    this.dancePartyMode = true;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const avatar = document.querySelector('.avatar-container');
    const teamMembers = document.querySelectorAll('.team-member');
    const connectButton = document.querySelector('.btn-connect');
    const waveformBars = document.querySelectorAll('.waveform-bar');

    let phase = 0;

    const zenCelebration = () => {
      if (!this.dancePartyMode) return;

      phase += 0.02;

      if (avatar instanceof HTMLElement) {
        const breathe = Math.sin(phase) * 3;
        const sway = Math.sin(phase * 0.5) * 2;
        const tilt = Math.sin(phase * 0.7) * 0.5;
        avatar.style.transform = `
        translateY(${breathe}px) 
        translateX(${sway}px) 
        rotate(${tilt}deg)
      `;
      }

      teamMembers.forEach((member, i) => {
        if (member instanceof HTMLElement) {
          const offset = i * 0.3;
          const wave = Math.sin(phase + offset) * 2;
          member.style.transform = `translateY(${wave}px)`;
        }
      });

      if (connectButton instanceof HTMLElement) {
        const warmth = 1 + Math.sin(phase) * 0.015;
        connectButton.style.transform = `scale(${warmth})`;
      }

      waveformBars.forEach((bar, i) => {
        if (bar instanceof HTMLElement) {
          const height = 12 + Math.sin(phase + i * 0.15) * 8;
          bar.style.height = `${height}px`;
        }
      });

      this.danceAnimationId = requestAnimationFrame(zenCelebration);
    };

    this.danceAnimationId = requestAnimationFrame(zenCelebration);
  }

  stopDanceParty(): void {
    this.dancePartyMode = false;

    if (this.danceAnimationId) {
      cancelAnimationFrame(this.danceAnimationId);
      this.danceAnimationId = null;
    }

    const avatar = document.querySelector('.avatar-container');
    const teamMembers = document.querySelectorAll('.team-member');
    const connectButton = document.querySelector('.btn-connect');

    if (avatar instanceof HTMLElement) {
      avatar.style.transform = '';
    }

    teamMembers.forEach((member) => {
      if (member instanceof HTMLElement) {
        member.style.transform = '';
      }
    });

    if (connectButton instanceof HTMLElement) {
      connectButton.style.transform = '';
    }
  }
}
