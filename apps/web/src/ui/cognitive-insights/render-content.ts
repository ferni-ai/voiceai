/**
 * Cognitive Insights Content Renderers
 *
 * Pure HTML builders for memory groups, superhuman insights, and
 * categorized learning patterns.
 *
 * @module cognitive-insights/render-content
 */

import { formatDate, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { escapeHtml, ICONS, STAGGER_DELAYS } from '../engagement-components.js';
import {
  MEMORY_ICONS,
  PATTERN_CATEGORY_CONFIG,
  SUPERHUMAN_TONE_ICONS,
  SUPERHUMAN_TYPE_LABEL_KEYS,
  TYPE_LABEL_KEYS,
} from './icons-and-categories.js';
import type {
  CognitiveInsightsData,
  CognitiveMemory,
  LearningPattern,
  SuperhumanInsight,
} from './types.js';

export function renderCognitiveContentHtml(data: CognitiveInsightsData): string {
  const groupedMemories = groupMemoriesByType(data.memories);

  return `
      <div class="cognitive-insights__score">
        <span class="cognitive-insights__score-detail">${tp('cognitive.conversationsCount', data.totalInteractions)}</span>
      </div>

      <!-- Memory Sections -->
      <div class="cognitive-insights__sections">
        ${Object.entries(groupedMemories)
          .map(([type, memories]) => renderMemorySection(type, memories))
          .join('')}
      </div>

      ${
        data.superhumanInsights && data.superhumanInsights.length > 0
          ? `
        <!-- Superhuman Insights - Proactive Memory -->
        <div class="cognitive-insights__superhuman">
          <div class="cognitive-insights__superhuman-header">
            <span class="cognitive-insights__superhuman-icon">${MEMORY_ICONS['growth_celebration']}</span>
            <h3 class="cognitive-insights__superhuman-title">${t('cognitive.thingsIWantToRemember')}</h3>
            <span class="cognitive-insights__superhuman-badge">${t('cognitive.proactive')}</span>
          </div>
          <p class="cognitive-insights__superhuman-intro">${t('cognitive.superhumanIntro')}</p>
          <div class="cognitive-insights__superhuman-list">
            ${data.superhumanInsights.map((insight) => renderSuperhumanInsight(insight)).join('')}
          </div>
        </div>
      `
          : ''
      }

      ${
        data.patterns.length > 0
          ? `
        <!-- Patterns -->
        <div class="cognitive-insights__patterns">
          <div class="cognitive-insights__patterns-header">
            <span class="cognitive-insights__patterns-icon">${MEMORY_ICONS['pattern']}</span>
            <h3 class="cognitive-insights__patterns-title">${t('cognitive.patternsIveNoticed')}</h3>
          </div>
          <p class="cognitive-insights__patterns-intro">${t('cognitive.patternsIntro')}</p>
          ${renderPatternsByCategory(data.patterns)}
        </div>
      `
          : `
        <!-- Empty Patterns with encouragement -->
        <div class="cognitive-insights__patterns cognitive-insights__patterns--empty">
          <div class="cognitive-insights__patterns-header">
            <span class="cognitive-insights__patterns-icon">${MEMORY_ICONS['pattern']}</span>
            <h3 class="cognitive-insights__patterns-title">${t('cognitive.patternsIveNoticed')}</h3>
          </div>
          <div class="cognitive-insights__patterns-empty">
            <p>${t('cognitive.asContinueTalking')}</p>
            <span class="cognitive-insights__patterns-hint">${t('cognitive.keepSharing')}</span>
          </div>
        </div>
      `
      }
    `;
}

function groupMemoriesByType(memories: CognitiveMemory[]): Record<string, CognitiveMemory[]> {
  const result: Record<string, CognitiveMemory[]> = {};
  for (const mem of memories) {
    const arr = result[mem.type];
    if (!arr) {
      result[mem.type] = [mem];
    } else {
      arr.push(mem);
    }
  }
  return result;
}

function renderMemorySection(type: string, memories: CognitiveMemory[]): string {
  const icon = MEMORY_ICONS[type] ?? MEMORY_ICONS['fact'];
  const labelKey = TYPE_LABEL_KEYS[type];
  const title = labelKey ? t(labelKey) : type;

  return `
      <section class="cognitive-insights__section">
        <div class="cognitive-insights__section-header">
          <span class="cognitive-insights__section-icon">${icon}</span>
          <h3>${escapeHtml(title)}</h3>
          <span class="cognitive-insights__section-count">${memories.length}</span>
        </div>
        <ul class="cognitive-insights__memories">
          ${memories.map((m, i) => renderMemory(m, i)).join('')}
        </ul>
      </section>
    `;
}

function renderMemory(memory: CognitiveMemory, index: number): string {
  const learned = memory.learnedAt ? new Date(memory.learnedAt) : null;
  const dateStr = learned ? formatDate(learned, { month: 'short', day: 'numeric' }) : '';
  const delay = index * STAGGER_DELAYS.MICRO;

  return `
      <li class="cognitive-insights__memory" style="animation-delay: ${delay}ms">
        <div class="cognitive-insights__memory-content">
          <p>${escapeHtml(memory.content)}</p>
          <div class="cognitive-insights__memory-meta">
            ${dateStr ? `<span>${dateStr}</span>` : ''}
          </div>
        </div>
        <button class="cognitive-insights__memory-delete" data-id="${escapeHtml(memory.id)}" aria-label="${t('accessibility.forgetThis')}">
          ${ICONS.close}
        </button>
      </li>
    `;
}

function renderPattern(pattern: LearningPattern): string {
  const confidence = pattern.frequency >= 5 ? 'high' : pattern.frequency >= 3 ? 'medium' : 'low';
  const confidenceLabelKeys = {
    high: 'cognitive.patternStrong',
    medium: 'cognitive.patternEmerging',
    low: 'cognitive.patternEarly',
  } as const;

  return `
      <div class="cognitive-insights__pattern cognitive-insights__pattern--${confidence}">
        <div class="cognitive-insights__pattern-content">
          <p class="cognitive-insights__pattern-text">${escapeHtml(pattern.pattern)}</p>
          ${
            pattern.examples.length > 0
              ? `
            <div class="cognitive-insights__pattern-examples">
              ${pattern.examples
                .slice(0, 2)
                .map(
                  (ex) => `
                <span class="cognitive-insights__pattern-example">"${escapeHtml(ex)}"</span>
              `
                )
                .join('')}
            </div>
          `
              : ''
          }
        </div>
        <div class="cognitive-insights__pattern-meta">
          <span class="cognitive-insights__pattern-confidence">${t(confidenceLabelKeys[confidence])}</span>
          <span class="cognitive-insights__pattern-freq">${t('cognitive.observedTimes', { count: pattern.frequency })}</span>
        </div>
      </div>
    `;
}

function renderSuperhumanInsight(insight: SuperhumanInsight): string {
  const icon = MEMORY_ICONS[insight.type] ?? MEMORY_ICONS['growth_celebration'];
  const priorityClass =
    insight.priority === 'high'
      ? 'superhuman-insight--high'
      : insight.priority === 'medium'
        ? 'superhuman-insight--medium'
        : '';

  return `
      <div class="cognitive-insights__superhuman-insight ${priorityClass}">
        <div class="cognitive-insights__superhuman-insight-icon">
          ${icon}
        </div>
        <div class="cognitive-insights__superhuman-insight-content">
          <div class="cognitive-insights__superhuman-insight-header">
            <span class="cognitive-insights__superhuman-insight-type">${SUPERHUMAN_TYPE_LABEL_KEYS[insight.type] ? t(SUPERHUMAN_TYPE_LABEL_KEYS[insight.type]!) : insight.type}</span>
            <span class="cognitive-insights__superhuman-insight-tone">${SUPERHUMAN_TONE_ICONS[insight.tone] ?? ''}</span>
          </div>
          <p class="cognitive-insights__superhuman-insight-phrase">${escapeHtml(insight.naturalPhrase)}</p>
        </div>
      </div>
    `;
}

function renderPatternsByCategory(patterns: LearningPattern[]): string {
  const grouped: Record<string, LearningPattern[]> = {};
  const uncategorized: LearningPattern[] = [];

  for (const pattern of patterns) {
    const cat = pattern.category ?? 'general';
    if (PATTERN_CATEGORY_CONFIG[cat]) {
      const arr = grouped[cat];
      if (!arr) {
        grouped[cat] = [pattern];
      } else {
        arr.push(pattern);
      }
    } else {
      uncategorized.push(pattern);
    }
  }

  const sortedCategories = Object.entries(grouped).sort((a, b) => {
    const orderA = PATTERN_CATEGORY_CONFIG[a[0]]?.order ?? 99;
    const orderB = PATTERN_CATEGORY_CONFIG[b[0]]?.order ?? 99;
    return orderA - orderB;
  });

  let html = '<div class="cognitive-insights__patterns-grouped">';

  for (const [category, categoryPatterns] of sortedCategories) {
    const config = PATTERN_CATEGORY_CONFIG[category];
    if (!config) continue;

    html += `
        <div class="cognitive-insights__pattern-category">
          <div class="cognitive-insights__pattern-category-header">
            <span class="cognitive-insights__pattern-category-icon">${config.icon}</span>
            <h4 class="cognitive-insights__pattern-category-title">${escapeHtml(t(config.labelKey))}</h4>
          </div>
          <div class="cognitive-insights__patterns-list">
            ${categoryPatterns.map((p) => renderPattern(p)).join('')}
          </div>
        </div>
      `;
  }

  if (uncategorized.length > 0) {
    html += `
        <div class="cognitive-insights__pattern-category">
          <div class="cognitive-insights__pattern-category-header">
            <span class="cognitive-insights__pattern-category-icon">${MEMORY_ICONS['pattern']}</span>
            <h4 class="cognitive-insights__pattern-category-title">${t('cognitive.otherObservations')}</h4>
          </div>
          <div class="cognitive-insights__patterns-list">
            ${uncategorized.map((p) => renderPattern(p)).join('')}
          </div>
        </div>
      `;
  }

  html += '</div>';
  return html;
}
