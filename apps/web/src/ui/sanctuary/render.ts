/**
 * Sanctuary Content Renderers
 *
 * @module ui/sanctuary/render
 */

import { t } from '../../i18n/index.js';
import { escapeHtml } from '../engagement-components.js';
import { CATEGORY_CONFIG, INSIGHT_ICONS } from './constants.js';
import type {
  BetterThanHumanInsight,
  GuidedPractice,
  Inspiration,
  PracticeCategory,
  SanctuaryData,
} from './types.js';

function renderInsight(insight: BetterThanHumanInsight, index: number): string {
  const icon = INSIGHT_ICONS[insight.icon] ?? INSIGHT_ICONS['observation'];
  const delay = index * 100;

  return `
      <div class="sanctuary-insight" style="animation-delay: ${delay}ms">
        <div class="sanctuary-insight-icon">${icon}</div>
        <div class="sanctuary-insight-content">
          <h3 class="sanctuary-insight-title">${escapeHtml(insight.title)}</h3>
          <p class="sanctuary-insight-desc">${escapeHtml(insight.description)}</p>
        </div>
      </div>
    `;
}

function renderInspiration(inspiration: Inspiration): string {
  return `
      <blockquote class="sanctuary-quote ${inspiration.type}">
        <p class="sanctuary-quote-text">${escapeHtml(inspiration.content)}</p>
        ${inspiration.source ? `<cite class="sanctuary-quote-source">— ${escapeHtml(inspiration.source)}</cite>` : ''}
      </blockquote>
    `;
}

function renderRecommendedPractice(practice: GuidedPractice): string {
  const category = CATEGORY_CONFIG[practice.category];

  return `
      <section class="sanctuary-recommended">
        <div class="sanctuary-recommended-badge">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
          </svg>
          <span>${t('sanctuary.suggestedForNow')}</span>
        </div>
        
        <button 
          class="sanctuary-practice-card sanctuary-practice-card--recommended"
          data-practice-id="${escapeHtml(practice.id)}"
          data-prompt="${escapeHtml(practice.prompt)}"
        >
          <div class="sanctuary-practice-icon" style="background: ${category.color}">
            ${category.icon}
          </div>
          
          <div class="sanctuary-practice-content">
            <h3 class="sanctuary-practice-name">${escapeHtml(practice.name)}</h3>
            <p class="sanctuary-practice-desc">${escapeHtml(practice.description)}</p>
            ${practice.recommendedReason ? `<span class="sanctuary-practice-reason">${escapeHtml(practice.recommendedReason)}</span>` : ''}
          </div>
          
          <div class="sanctuary-practice-meta">
            ${practice.duration ? `<span class="sanctuary-practice-duration">${escapeHtml(practice.duration)}</span>` : ''}
            <span class="sanctuary-practice-start">${t('sanctuary.begin')}</span>
          </div>
        </button>
      </section>
    `;
}

function renderPracticeCard(practice: GuidedPractice): string {
  return `
      <button 
        class="sanctuary-practice-item"
        data-practice-id="${escapeHtml(practice.id)}"
        data-prompt="${escapeHtml(practice.prompt)}"
      >
        <div class="sanctuary-practice-item-content">
          <span class="sanctuary-practice-item-name">${escapeHtml(practice.name)}</span>
          <span class="sanctuary-practice-item-desc">${escapeHtml(practice.description)}</span>
        </div>
        ${practice.duration ? `<span class="sanctuary-practice-item-duration">${escapeHtml(practice.duration)}</span>` : ''}
      </button>
    `;
}

function renderPracticeCategory(category: PracticeCategory, practices: GuidedPractice[]): string {
  if (practices.length === 0) return '';

  const config = CATEGORY_CONFIG[category];

  return `
      <div class="sanctuary-category">
        <div class="sanctuary-category-header">
          <div class="sanctuary-category-icon" style="color: ${config.color}">
            ${config.icon}
          </div>
          <div class="sanctuary-category-info">
            <h3 class="sanctuary-category-name">${escapeHtml(t(config.nameKey))}</h3>
            <p class="sanctuary-category-desc">${escapeHtml(t(config.descriptionKey))}</p>
          </div>
        </div>
        
        <div class="sanctuary-practice-list">
          ${practices.map((p) => renderPracticeCard(p)).join('')}
        </div>
      </div>
    `;
}

function groupPracticesByCategory(
  practices: GuidedPractice[]
): Record<PracticeCategory, GuidedPractice[]> {
  const grouped: Record<PracticeCategory, GuidedPractice[]> = {
    ground: [],
    reflect: [],
    explore: [],
    connect: [],
    grow: [],
  };

  practices.forEach((p) => {
    if (!p.recommended) grouped[p.category].push(p);
  });

  return grouped;
}

export function renderSanctuaryContent(data: SanctuaryData): string {
  const { greeting, timeContext, insights, practices, inspirations } = data;
  const practicesByCategory = groupPracticesByCategory(practices);
  const recommendedPractice = practices.find((p) => p.recommended);

  return `
      <!-- Header -->
      <header class="sanctuary-header">
        <button class="sanctuary-close" aria-label="${t('common.close')}">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
          </svg>
        </button>
        
        <div class="sanctuary-greeting">
          <span class="sanctuary-time">${escapeHtml(timeContext.dayOfWeek)}</span>
          <h1 class="sanctuary-title">${escapeHtml(greeting)}</h1>
        </div>
      </header>

      <!-- Main Content Grid -->
      <div class="sanctuary-grid">
        
        <!-- Left Column: Insights + Inspiration -->
        <aside class="sanctuary-sidebar">

          <!-- Better Than Human Insights -->
          <section class="sanctuary-section sanctuary-insights">
            <div class="sanctuary-section-header">
              <span class="sanctuary-eyebrow">${t('sanctuary.sectionEyebrow.insights')}</span>
              <h2 class="sanctuary-section-title">${t('sanctuary.sectionTitle.insights')}</h2>
            </div>

            <div class="sanctuary-insight-list">
              ${insights.map((insight, i) => renderInsight(insight, i)).join('')}
            </div>
          </section>

          <!-- Inspiration -->
          <section class="sanctuary-section sanctuary-inspiration">
            <div class="sanctuary-section-header">
              <span class="sanctuary-eyebrow">${t('sanctuary.sectionEyebrow.inspiration')}</span>
            </div>

            ${inspirations.slice(0, 2).map((insp) => renderInspiration(insp)).join('')}
          </section>
        </aside>

        <!-- Right Column: Practices -->
        <main class="sanctuary-main">

          <!-- Recommended Practice (if any) -->
          ${recommendedPractice ? renderRecommendedPractice(recommendedPractice) : ''}

          <!-- All Practices by Category -->
          <section class="sanctuary-section sanctuary-practices">
            <div class="sanctuary-section-header">
              <span class="sanctuary-eyebrow">${t('sanctuary.sectionEyebrow.practices')}</span>
              <h2 class="sanctuary-section-title">${t('sanctuary.sectionTitle.practices')}</h2>
            </div>
            
            <div class="sanctuary-categories">
              ${Object.entries(practicesByCategory)
                .map(([category, categoryPractices]) =>
                  renderPracticeCategory(category as PracticeCategory, categoryPractices)
                )
                .join('')}
            </div>
          </section>
        </main>
      </div>

      <!-- Ambient Background -->
      <div class="sanctuary-ambient">
        <div class="sanctuary-gradient"></div>
        <div class="sanctuary-particles"></div>
      </div>
    `;
}
