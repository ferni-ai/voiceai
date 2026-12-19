/**
 * Teaser Preview System
 *
 * Thin facade orchestrating forward-looking preview cards for empty states
 * and delegating content templates and verbatim styles to ./teaser-preview/.
 *
 * @module @ferni/teaser-preview
 */

import { DURATION, EASING } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { tp } from '../i18n/plural.js';
import { relationshipStageService } from '../services/relationship-stage.service.js';
import { createLogger } from '../utils/logger.js';
import { getCoreTeaserContent } from './teaser-preview/content-core.js';
import { getExtendedTeaserContent } from './teaser-preview/content-extended.js';
import { getTeaserBaseStyles } from './teaser-preview/styles-base.js';
import { getTeaserMoreStyles } from './teaser-preview/styles-more.js';
import { getTeaserSectionStyles } from './teaser-preview/styles-sections.js';
import {
  TEASER_ICONS,
  type TeaserConfig,
  type TeaserContent,
  type TeaserCssTokens,
  type TeaserType,
} from './teaser-preview/types.js';

export type { TeaserConfig, TeaserType };

const log = createLogger('TeaserPreviewUI');

const TEASER_CSS_TOKENS: TeaserCssTokens = {
  cBgElevated: 'var(--color-background-elevated, #FFFDFB)',
  cBorder08: 'rgba(0,0,0,0.08)',
  cTint10: 'rgba(74, 103, 65, 0.1)',
  cTextPrimary: 'var(--color-text-primary, #2C2520)',
  cTextSecondary: 'var(--color-text-secondary, #5a4a3a)',
  cBgSubtle03: 'rgba(0,0,0,0.03)',
  cTextMuted: 'var(--color-text-muted, #7a6a5a)',
  cBorder05: 'rgba(0,0,0,0.05)',
  cBgSubtle02: 'rgba(0,0,0,0.02)',
  cBorder10: 'rgba(0,0,0,0.1)',
  cPersonaPrimary: 'var(--persona-primary, #4a6741)',
  cTint05: 'rgba(74, 103, 65, 0.05)',
  cMaya: 'var(--color-maya, #a67a6a)',
  cPeter: 'var(--color-peter, #3a6b73)',
  cNayan: 'var(--color-nayan, #b8956a)',
  cMixedBg: 'rgba(180, 149, 106, 0.15)',
  cMixedText: '#9a7a52',
  cCheckBg: 'rgba(58, 107, 115, 0.1)',
  cJordan: 'var(--color-jordan, #c4856a)',
  fs065: '0.65rem',
  fs070: '0.7rem',
  fs075: '0.75rem',
  fs080: '0.8rem',
  fs085: '0.85rem',
  fs090: '0.9rem',
  fs100: '1rem',
  fs110: '1.1rem',
  fs125: '1.25rem',
  fs150: '1.5rem',
  reducedTransition: 'none !important',
};

function getTeaserContent(): Record<TeaserType, TeaserContent> {
  return {
    ...getCoreTeaserContent(),
    ...getExtendedTeaserContent(),
  };
}

export class TeaserPreviewUI {
  private styleInjected = false;

  create(config: TeaserConfig): HTMLElement {
    const content = getTeaserContent()[config.type];
    if (!content) {
      log.warn(`Unknown teaser type: ${config.type}`);
      return document.createElement('div');
    }

    const metrics = relationshipStageService.getMetrics();
    const daysToGo = Math.max(0, content.daysRequired - metrics.daysSinceFirstMeeting);
    const isUnlocked = daysToGo === 0;

    const element = document.createElement('div');
    element.className = `teaser-preview teaser-preview--${config.type}`;
    element.setAttribute('role', 'region');
    element.setAttribute('aria-label', t('teaserPreview.ariaLabel', { title: content.title }));

    element.innerHTML = `
      <div class="teaser-header">
        <div class="teaser-badge">
          <span class="teaser-badge-icon">${TEASER_ICONS.eye}</span>
          <span class="teaser-badge-text">${t('accessibility.preview')}</span>
        </div>
        <h3 class="teaser-title">${content.title}</h3>
        <p class="teaser-message">${config.customMessage || content.message}</p>
        ${
          !isUnlocked
            ? `
          <div class="teaser-unlock-hint">
            <span class="teaser-unlock-icon">${TEASER_ICONS.sparkle}</span>
            <span class="teaser-unlock-text">
              ${daysToGo === 1 ? t('teaserPreview.unlockTomorrow') : tp('teaserPreview.unlockDays', daysToGo)}
            </span>
          </div>
        `
            : ''
        }
      </div>
      <div class="teaser-content ${isUnlocked ? '' : 'teaser-content--preview'}">
        ${content.previewHtml}
      </div>
      <div class="teaser-footer">
        <p class="teaser-cta">${t('predictions.keepTalking')}</p>
      </div>
    `;

    this.injectStyles();
    this.animateIn(element);

    return element;
  }

  showIn(container: HTMLElement, config: TeaserConfig): HTMLElement {
    container.innerHTML = '';
    const teaser = this.create(config);
    container.appendChild(teaser);
    return teaser;
  }

  wellbeing(): HTMLElement {
    return this.create({ type: 'wellbeing' });
  }

  patterns(): HTMLElement {
    return this.create({ type: 'patterns' });
  }

  trustInsights(): HTMLElement {
    return this.create({ type: 'trust_insights' });
  }

  lifeContext(): HTMLElement {
    return this.create({ type: 'life_context' });
  }

  teamInsights(): HTMLElement {
    return this.create({ type: 'team_insights' });
  }

  memories(): HTMLElement {
    return this.create({ type: 'memories' });
  }

  yourPeople(): HTMLElement {
    return this.create({ type: 'your_people' });
  }

  growthAnalytics(): HTMLElement {
    return this.create({ type: 'growth_analytics' });
  }

  habits(): HTMLElement {
    return this.create({ type: 'habits' });
  }

  private animateIn(element: HTMLElement): void {
    element.style.opacity = '0';
    element.style.transform = 'translateY(10px)';

    requestAnimationFrame(() => {
      element.style.transition = `opacity ${DURATION.SLOW}ms ${EASING.GENTLE}, transform ${DURATION.SLOW}ms ${EASING.GENTLE}`;
      element.style.opacity = '1';
      element.style.transform = 'translateY(0)';
    });

    const cards = element.querySelectorAll(
      '.teaser-pattern-card, .teaser-memory-card, .teaser-person-card, .teaser-habit-card, .teaser-team-insight'
    );
    cards.forEach((card, i) => {
      const el = card as HTMLElement;
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';

      setTimeout(() => {
        el.style.transition = `opacity ${DURATION.NORMAL}ms ${EASING.SPRING}, transform ${DURATION.NORMAL}ms ${EASING.SPRING}`;
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
      }, DURATION.SLOW + i * 80);
    });
  }

  private injectStyles(): void {
    if (this.styleInjected || document.getElementById('teaser-preview-styles')) return;
    this.styleInjected = true;

    const style = document.createElement('style');
    style.id = 'teaser-preview-styles';
    style.textContent = `${getTeaserBaseStyles(TEASER_CSS_TOKENS)}${getTeaserSectionStyles(TEASER_CSS_TOKENS)}${getTeaserMoreStyles(TEASER_CSS_TOKENS)}`;
    document.head.appendChild(style);
  }
}

let instance: TeaserPreviewUI | null = null;

export function getTeaserPreviewUI(): TeaserPreviewUI {
  instance ??= new TeaserPreviewUI();
  return instance;
}

export const teaserPreview = {
  get ui() {
    return getTeaserPreviewUI();
  },
  wellbeing: () => getTeaserPreviewUI().wellbeing(),
  patterns: () => getTeaserPreviewUI().patterns(),
  trustInsights: () => getTeaserPreviewUI().trustInsights(),
  lifeContext: () => getTeaserPreviewUI().lifeContext(),
  teamInsights: () => getTeaserPreviewUI().teamInsights(),
  memories: () => getTeaserPreviewUI().memories(),
  yourPeople: () => getTeaserPreviewUI().yourPeople(),
  growthAnalytics: () => getTeaserPreviewUI().growthAnalytics(),
  habits: () => getTeaserPreviewUI().habits(),
};

export default teaserPreview;
