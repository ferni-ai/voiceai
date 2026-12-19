/**
 * Winter Solstice Moment - "The Shortest Day, The Longest Warmth"
 *
 * Thin facade orchestrating lifecycle and delegating SVG scene creation,
 * personalized reflections, GSAP timeline choreography, and styles to ./winter-solstice/.
 *
 * @module ui/winter-solstice
 */

import { DURATION, prefersReducedMotion } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { gsap } from '../utils/gsap-setup.js';
import { createLogger } from '../utils/logger.js';
import { generateReflection } from './winter-solstice/content-and-stars.js';
import { createSceneSVG } from './winter-solstice/scene-svg.js';
import { getWinterSolsticeStyles } from './winter-solstice/styles.js';
import { runSolsticeSequence } from './winter-solstice/timeline.js';
import type {
  SolsticeContext,
  WinterSolsticeCssTokens,
} from './winter-solstice/types.js';

export type { SolsticeContext };

const log = createLogger('WinterSolstice');
const toSeconds = (ms: number) => ms / 1000;

const WINTER_SOLSTICE_CSS_TOKENS: WinterSolsticeCssTokens = {
  cSkyTop: '#0d1b2a',
  cSkyMid: '#1b263b',
  cHorizon: '#2c3e50',
  cDawnTop: '#1a2a3a',
  cDawnMid: '#2d4a5a',
  cDawnHorizon: '#d4a574',
  cMountainFar: '#1e2832',
  cMountainMid: '#2c3e4a',
  cMountainNear: '#3d4f5f',
  cSunCore: '#f8e8c8',
  cSunMid: '#f4d9a5',
  cSunOuter: '#e8c088',
  cStar: '#f0f4ff',
  cStarLabel: 'rgba(240, 244, 255, 0.9)',
  cConstellation: 'rgba(240, 244, 255, 0.4)',
  cFog: '#c4b8a8',
  cSnow: '#ffffff',
  tSky: 'fill 3s ease-in-out',
  sTitle: '0 2px 20px rgba(0, 0, 0, 0.5)',
  cCloseBg: 'rgba(255, 255, 255, 0.2)',
  sOrb: '0 0 30px var(--orb-color)',
  cOrbSheen: 'rgba(255,255,255,0.2)',
  fsOrbInitial: '1.25rem',
  sOrbInitial: '0 1px 2px rgba(0, 0, 0, 0.3)',
  fsStaticTitle: '2rem',
  cStaticBtnBg: 'rgba(255, 255, 255, 0.15)',
  cStaticBtnBorder: 'rgba(255, 255, 255, 0.3)',
  cStaticBtnHover: 'rgba(255, 255, 255, 0.25)',
  fsOrbInitialMobile: '1rem',
};

class WinterSolsticeMomentUI {
  private container: HTMLElement | null = null;
  private scene: HTMLElement | null = null;
  private masterTimeline: gsap.core.Timeline | null = null;
  private isPlaying = false;
  private context: SolsticeContext = {};

  async play(context: SolsticeContext = {}): Promise<void> {
    if (this.isPlaying) return;

    if (prefersReducedMotion()) {
      log.info('Skipping solstice animation (reduced motion)');
      this.showStaticVersion(context);
      return;
    }

    this.isPlaying = true;
    this.context = context;

    this.cleanup();
    this.createScene();
    this.injectStyles();

    const content = generateReflection(context);
    if (this.container && this.scene) {
      this.masterTimeline = runSolsticeSequence(
        this.container,
        this.scene,
        this.context,
        content,
        () => log.info('Solstice sequence complete')
      );
    }
  }

  private createScene(): void {
    this.container = document.createElement('div');
    this.container.className = 'solstice-container';
    this.container.setAttribute('role', 'dialog');
    this.container.setAttribute('aria-label', t('solsticeMoment.ariaLabel'));

    this.scene = document.createElement('div');
    this.scene.className = 'solstice-scene-wrapper';
    this.scene.innerHTML = createSceneSVG();

    const textOverlay = document.createElement('div');
    textOverlay.className = 'solstice-text-overlay';
    textOverlay.innerHTML = `
      <div class="solstice-content">
        <h1 class="solstice-title"></h1>
        <p class="solstice-subtitle"></p>
        <div class="solstice-reflection"></div>
        <div class="solstice-promise"></div>
        <button class="solstice-close" aria-label="${t('accessibility.close')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
          </svg>
        </button>
      </div>
    `;

    const teamGathering = document.createElement('div');
    teamGathering.className = 'solstice-team-gathering';

    this.container.appendChild(this.scene);
    this.container.appendChild(textOverlay);
    this.container.appendChild(teamGathering);
    document.body.appendChild(this.container);

    const closeBtn = this.container.querySelector('.solstice-close');
    closeBtn?.addEventListener('click', () => this.close());

    const escHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.close();
        document.removeEventListener('keydown', escHandler);
      }
    };
    document.addEventListener('keydown', escHandler);
  }

  private showStaticVersion(context: SolsticeContext): void {
    const content = generateReflection(context);

    this.container = document.createElement('div');
    this.container.className = 'solstice-container solstice-static';
    this.container.innerHTML = `
      <div class="solstice-static-content">
        <h1>${content.title}</h1>
        <p class="subtitle">${content.subtitle}</p>
        <p class="reflection">${content.reflection}</p>
        <p class="promise">${content.promise}</p>
        <button class="solstice-close-static">${t('common.close')}</button>
      </div>
    `;

    document.body.appendChild(this.container);

    this.container.querySelector('.solstice-close-static')?.addEventListener('click', () => {
      this.close();
    });
  }

  close(): void {
    if (!this.container) return;

    gsap.to(this.container, {
      opacity: 0,
      duration: toSeconds(DURATION.SLOW),
      onComplete: () => this.cleanup(),
    });
  }

  private cleanup(): void {
    this.masterTimeline?.kill();
    this.masterTimeline = null;
    this.container?.remove();
    this.container = null;
    this.scene = null;
    this.isPlaying = false;

    document.getElementById('solstice-styles')?.remove();
  }

  private injectStyles(): void {
    if (document.getElementById('solstice-styles')) return;

    const style = document.createElement('style');
    style.id = 'solstice-styles';
    // @design-tokens-ignore - Seasonal theme defines its own CSS custom properties
    style.textContent = getWinterSolsticeStyles(WINTER_SOLSTICE_CSS_TOKENS);

    document.head.appendChild(style);
  }
}

export const winterSolsticeMoment = new WinterSolsticeMomentUI();

export function isWinterSolsticeSeason(): boolean {
  const now = new Date();
  const month = now.getMonth();
  const day = now.getDate();

  return (month === 11 && day >= 15) || (month === 0 && day === 1);
}

export function isWinterSolsticeDay(): boolean {
  const now = new Date();
  return now.getMonth() === 11 && now.getDate() === 21;
}

if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).winterSolsticeMoment = winterSolsticeMoment;
}
