/**
 * Life Context Dashboard Section Renderers
 *
 * @module life-context-dashboard/render-sections
 */

import { t } from '../../i18n/index.js';
import {
  DOMAIN_CONFIG,
  formatPatternName,
  formatPercentage,
  getScoreClass,
  getStressLevel,
  ICONS,
  type CrossDomainPattern,
  type DomainStressIndicator,
  type LifeContextSnapshot,
  type SynthesisTrigger,
  type TriggerCategoryConfigItem,
} from './types.js';

export function renderScores(data: LifeContextSnapshot): string {
  const loadClass = getScoreClass(data.overallLoadScore, true); // Higher load = worse
  const wellbeingClass = getScoreClass(data.wellbeingScore); // Higher wellbeing = better

  return `
    <div class="life-context-scores">
      <div class="life-context-score-card">
        <div class="life-context-score-card__value life-context-score-card__value--${loadClass}">
          ${formatPercentage(data.overallLoadScore)}
        </div>
        <div class="life-context-score-card__label">${t('lifeContext.scores.load', "How Much You're Carrying")}</div>
        <div class="life-context-score-card__bar">
          <div class="life-context-score-card__bar-fill" style="width: ${data.overallLoadScore * 100}%; background: var(--color-${loadClass === 'good' ? 'ferni' : loadClass === 'warning' ? 'jordan' : 'maya'})"></div>
        </div>
      </div>
      <div class="life-context-score-card">
        <div class="life-context-score-card__value life-context-score-card__value--${wellbeingClass}">
          ${formatPercentage(data.wellbeingScore)}
        </div>
        <div class="life-context-score-card__label">${t('lifeContext.scores.wellbeing', "How You're Doing")}</div>
        <div class="life-context-score-card__bar">
          <div class="life-context-score-card__bar-fill" style="width: ${data.wellbeingScore * 100}%; background: var(--color-${wellbeingClass === 'good' ? 'ferni' : wellbeingClass === 'warning' ? 'jordan' : 'maya'})"></div>
        </div>
      </div>
    </div>
  `;
}

function renderDomainCard(indicator: DomainStressIndicator): string {
  const config = DOMAIN_CONFIG[indicator.domain] ?? {
    nameKey: 'lifeContext.domains.sleep',
    icon: 'layers',
    color: 'var(--color-ferni)',
    persona: 'Ferni',
  };
  const level = getStressLevel(indicator.stressLevel);
  const levelLabel = t(
    `lifeContext.levels.${level}`,
    level === 'high' ? 'Needs attention' : level === 'medium' ? 'Worth watching' : 'Looking good'
  );

  return `
    <div class="life-context-domain-card" style="--domain-color: ${config.color}">
      <div class="life-context-domain-card__header">
        <div class="life-context-domain-card__name">
          <span class="life-context-domain-card__icon" style="color: ${config.color}">
            ${ICONS[config.icon] ?? ICONS.layers}
          </span>
          ${t(config.nameKey)}
        </div>
        <span class="life-context-domain-card__level life-context-domain-card__level--${level}">
          ${levelLabel}
        </span>
      </div>
      <div class="life-context-domain-card__reason">${indicator.reason}</div>
      <div class="life-context-domain-card__persona">${t('lifeContext.noticedBy', { name: config.persona }, 'noticed by {name}')}</div>
    </div>
  `;
}

export function renderDomains(indicators: DomainStressIndicator[]): string {
  if (indicators.length === 0) {
    return `
      <div class="life-context-domains">
        <div class="life-context-section-title">${t('lifeContext.sections.areas')}</div>
        <div class="life-context-empty">
          <div class="life-context-empty__message">${t('lifeContext.balanced')}</div>
        </div>
      </div>
    `;
  }

  const sorted = [...indicators].sort((a, b) => b.stressLevel - a.stressLevel);

  return `
    <div class="life-context-domains">
      <div class="life-context-section-title">${t('lifeContext.sections.areas')}</div>
      <div class="life-context-domain-grid">
        ${sorted.map((i) => renderDomainCard(i)).join('')}
      </div>
    </div>
  `;
}

function renderPattern(pattern: CrossDomainPattern): string {
  const severityLabel = t(`lifeContext.severity.${pattern.severity}`, pattern.severity);

  return `
    <div class="life-context-pattern">
      <div class="life-context-pattern__header">
        <span class="life-context-pattern__name">${formatPatternName(pattern.pattern)}</span>
        <span class="life-context-pattern__severity life-context-pattern__severity--${pattern.severity}">
          ${severityLabel}
        </span>
      </div>
      <div class="life-context-pattern__insight">${pattern.insight}</div>
      <div class="life-context-pattern__domains">
        ${pattern.domains.map((d) => `<span class="life-context-pattern__domain-tag">${DOMAIN_CONFIG[d] ? t(DOMAIN_CONFIG[d].nameKey) : d}</span>`).join('')}
      </div>
    </div>
  `;
}

export function renderPatterns(patterns: CrossDomainPattern[]): string {
  if (patterns.length === 0) {
    return '';
  }

  return `
    <div class="life-context-patterns">
      <div class="life-context-section-title">${t('lifeContext.sections.patterns', "Patterns I'm Noticing")}</div>
      ${patterns.map((p) => renderPattern(p)).join('')}
    </div>
  `;
}

function renderTrigger(
  trigger: SynthesisTrigger,
  triggerCategoryConfig: Record<string, TriggerCategoryConfigItem>
): string {
  const categoryConfig = triggerCategoryConfig[trigger.category] ?? {
    labelKey: 'lifeContext.triggerCategories.support',
    color: 'var(--color-ferni)',
    bgColor: 'var(--persona-tint)',
  };

  const priorityLabel = t(`lifeContext.priority.${trigger.priority}`, trigger.priority);

  return `
    <div class="life-context-trigger" role="button" tabindex="0" style="border-color: ${categoryConfig.color}; background: ${categoryConfig.bgColor}">
      <div class="life-context-trigger__header" role="button" tabindex="0">
        <span class="life-context-trigger__category" role="button" tabindex="0" style="background: ${categoryConfig.color}; color: white">
          ${t(categoryConfig.labelKey)}
        </span>
        <span class="life-context-trigger__priority" role="button" tabindex="0">${priorityLabel}</span>
      </div>
      <div class="life-context-trigger__message" role="button" tabindex="0">${trigger.message}</div>
      <div class="life-context-trigger__response" role="button" tabindex="0">"${trigger.suggestedResponse}"</div>
      ${trigger.recommendedPersona ? `<div class="life-context-trigger__persona" role="button" tabindex="0">${t('lifeContext.personaHint', { name: trigger.recommendedPersona })}</div>` : ''}
    </div>
  `;
}

export function renderTriggers(
  triggers: SynthesisTrigger[] | undefined,
  triggerCategoryConfig: Record<string, TriggerCategoryConfigItem>
): string {
  if (!triggers || triggers.length === 0) {
    return '';
  }

  const priorityOrder = { urgent: 0, high: 1, medium: 2, low: 3 };
  const sorted = [...triggers].sort(
    (a, b) => (priorityOrder[a.priority] || 3) - (priorityOrder[b.priority] || 3)
  );

  return `
    <div class="life-context-triggers" role="button" tabindex="0">
      <div class="life-context-section-title">${t('lifeContext.sections.thoughts')}</div>
      ${sorted.map((trig) => renderTrigger(trig, triggerCategoryConfig)).join('')}
    </div>
  `;
}
