/**
 * The Sanctuary - Immersive Guided Practices Experience
 *
 * Thin facade orchestrating the Sanctuary modal and delegating data loading,
 * content rendering, animations, and verbatim styles to ./sanctuary/.
 *
 * @module @ferni/ui/sanctuary
 */

import { t } from '../i18n/index.js';
import { connectionService } from '../services/connection.service.js';
import { createLogger } from '../utils/logger.js';
import { practiceExperienceUI } from './practice-experience.ui.js';
import { animateSanctuaryIn, animateSanctuaryOut } from './sanctuary/animations.js';
import { loadSanctuaryData } from './sanctuary/data.js';
import { renderSanctuaryContent } from './sanctuary/render.js';
import { getSanctuaryLayoutStyles } from './sanctuary/styles-layout.js';
import { getSanctuaryPracticeStyles } from './sanctuary/styles-practices.js';
import { getSanctuaryThemeStyles } from './sanctuary/styles-themes.js';
import type {
  BetterThanHumanInsight,
  GuidedPractice,
  Inspiration,
  SanctuaryCssTokens,
  SanctuaryData,
} from './sanctuary/types.js';

export type { BetterThanHumanInsight, GuidedPractice, Inspiration, SanctuaryData };

const log = createLogger('Sanctuary');

const SANCTUARY_CSS_TOKENS: SanctuaryCssTokens = {
  cBackdrop: 'var(--color-utility-backdrop, rgba(20, 16, 14, 0.85))',
  cBgElevated: 'var(--color-bg-elevated, #fffdfb)',
  cWarm02: 'var(--color-tonal-surface1, rgba(44, 37, 32, 0.02))',
  cWarm04: 'var(--color-tonal-surface2, rgba(44, 37, 32, 0.04))',
  cWarm04Hover: 'var(--color-tonal-surfaceHover, rgba(44, 37, 32, 0.04))',
  cWarm05: 'var(--color-border-subtle, rgba(44, 37, 32, 0.05))',
  cWarm08: 'var(--color-tonal-surface3, rgba(44, 37, 32, 0.08))',
  cWarm10: 'var(--color-border-medium, rgba(44, 37, 32, 0.1))',
  cTextPrimary: 'var(--color-text-primary, #2c2520)',
  cTextSecondary: 'var(--color-text-secondary, #5c544a)',
  cTextMuted: 'var(--color-text-muted, #756a5e)',
  cAccent: 'var(--color-accent-primary, #3D5A45)',
  cAccent04: 'var(--color-accent-subtle, rgba(61, 90, 69, 0.04))',
  cAccent08: 'var(--color-accent-subtle, rgba(61, 90, 69, 0.08))',
  cAccent15: 'var(--color-accent-glow, rgba(61, 90, 69, 0.15))',
  cAccentHover: 'var(--color-accent-hover, #4a6b52)',
  cFerni: 'var(--color-ferni, #4a6741)',
  cFerni04: 'var(--color-accent-subtle, rgba(74, 103, 65, 0.04))',
  cDarkElevated: 'var(--color-bg-elevated, #352e28)',
  cDarkSurface03: 'var(--color-tonal-surface1-background, rgba(245, 242, 237, 0.03))',
  cDarkSurface04: 'var(--color-tonal-surface1-background, rgba(245, 242, 237, 0.04))',
  cDarkBorder08: 'var(--color-border-subtle, rgba(215, 185, 145, 0.08))',
  cDarkGold08: 'rgba(212, 168, 74, 0.08)',
  cDarkGold20: 'rgba(212, 168, 74, 0.2)',
  shContent:
    '\n          0 32px 64px rgba(0, 0, 0, 0.25),\n          0 0 0 1px var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  shRecHover: '0 8px 24px var(--color-accent-glow, rgba(61, 90, 69, 0.15))',
  d02: '0.2s',
  d03: '0.3s',
  d05: '0.5s',
  fs10: '10px',
  fs11: '11px',
  fs12: '12px',
  fs13: '13px',
  fs14: '14px',
  fs16: '16px',
};

class SanctuaryUI {
  private container: HTMLElement | null = null;
  private isOpen = false;
  private data: SanctuaryData | null = null;
  private personaId = 'ferni';
  private onPracticeSelected?: (practice: GuidedPractice) => void;

  constructor() {
    this.cleanupOrphaned();
  }

  private cleanupOrphaned(): void {
    document.querySelectorAll('.sanctuary-overlay').forEach((el) => el.remove());
    document.querySelectorAll('#sanctuary-styles').forEach((el) => el.remove());
  }

  setOnPracticeSelected(callback: (practice: GuidedPractice) => void): void {
    this.onPracticeSelected = callback;
  }

  setPersonaId(personaId: string): void {
    this.personaId = personaId;
  }

  async open(): Promise<void> {
    if (this.isOpen) return;
    this.isOpen = true;
    log.debug('Opening Sanctuary');

    this.injectStyles();
    this.data = await loadSanctuaryData(this.personaId);
    this.createUI();
    await animateSanctuaryIn(this.container);
  }

  async close(): Promise<void> {
    const container = this.container;
    if (!this.isOpen || !container) return;
    this.isOpen = false;
    await animateSanctuaryOut(container);
    container.remove();
    if (this.container === container) this.container = null;
  }

  private createUI(): void {
    if (!this.data) return;

    this.container = document.createElement('div');
    this.container.className = 'sanctuary-overlay';
    this.container.setAttribute('role', 'dialog');
    this.container.setAttribute('aria-modal', 'true');
    this.container.setAttribute('aria-label', t('sanctuary.dialogLabel'));

    const content = document.createElement('div');
    content.className = 'sanctuary-content';
    content.innerHTML = this.renderContent();

    this.container.appendChild(content);
    document.body.appendChild(this.container);
    this.bindEvents();
  }

  private renderContent(): string {
    if (!this.data) return '';
    return renderSanctuaryContent(this.data);
  }

  private bindEvents(): void {
    if (!this.container) return;

    this.container.querySelector('.sanctuary-close')?.addEventListener('click', () => {
      void this.close();
    });

    this.container.addEventListener('click', (e) => {
      if (e.target === this.container) void this.close();
    });

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.isOpen) {
        void this.close();
        document.removeEventListener('keydown', handleEscape);
      }
    };
    document.addEventListener('keydown', handleEscape);

    this.container.querySelectorAll('[data-practice-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const practiceId = card.getAttribute('data-practice-id');
        const prompt = card.getAttribute('data-prompt');
        if (practiceId && prompt) this.selectPractice(practiceId, prompt);
      });
    });
  }

  private selectPractice(practiceId: string, prompt: string): void {
    const practice = this.data?.practices.find((p) => p.id === practiceId);
    if (!practice) {
      log.warn('Practice not found', { practiceId });
      return;
    }

    const isVoiceConnected = connectionService.getRoomState().isConnected;
    log.info('Practice selected', {
      practiceId,
      name: practice.name,
      voiceConnected: isVoiceConnected,
    });

    void this.close();

    if (isVoiceConnected) {
      this.onPracticeSelected?.(practice);
      window.dispatchEvent(
        new CustomEvent('ferni:start-practice', { detail: { practiceId, prompt, practice } })
      );
    } else {
      log.info('Launching self-directed practice', { name: practice.name });
      practiceExperienceUI.startPractice({
        id: practice.id,
        name: practice.name,
        description: practice.description,
        category: practice.category,
        prompt: practice.prompt,
        icon: practice.icon,
      });
    }
  }

  private injectStyles(): void {
    if (document.getElementById('sanctuary-styles')) return;
    const style = document.createElement('style');
    style.id = 'sanctuary-styles';
    style.textContent = `${getSanctuaryLayoutStyles(SANCTUARY_CSS_TOKENS)}\n${getSanctuaryPracticeStyles(SANCTUARY_CSS_TOKENS)}\n${getSanctuaryThemeStyles(SANCTUARY_CSS_TOKENS)}`;
    document.head.appendChild(style);
  }
}

let sanctuaryInstance: SanctuaryUI | null = null;

export function getSanctuaryUI(): SanctuaryUI {
  sanctuaryInstance ??= new SanctuaryUI();
  return sanctuaryInstance;
}

export const sanctuaryUI = {
  open: () => getSanctuaryUI().open(),
  close: () => getSanctuaryUI().close(),
  setPersonaId: (id: string) => getSanctuaryUI().setPersonaId(id),
  setOnPracticeSelected: (cb: (practice: GuidedPractice) => void) =>
    getSanctuaryUI().setOnPracticeSelected(cb),
};
