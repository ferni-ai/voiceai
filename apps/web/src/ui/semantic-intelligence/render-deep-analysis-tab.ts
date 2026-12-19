/**
 * Renderer for the Deep Analysis tab.
 *
 * @module ui/semantic-intelligence/render-deep-analysis-tab
 */

import { formatRelativeDate } from './formatters.js';
import { ICONS } from './icons.js';
import { renderEmptyTeaser, renderLoadingState } from './render-states.js';
import type {
  DeepAnalysisHypothesis,
  DeepAnalysisInsight,
  DeepAnalysisOutreach,
  DeepAnalysisResult,
} from './types.js';

function renderDeepInsightsSection(insights: DeepAnalysisInsight[]): string {
  if (insights.length === 0) return '';
  return `
    <div class="semantic-deep-section">
      <h4 class="semantic-deep-section__title">
        <span class="semantic-deep-section__icon">${ICONS.brain}</span>
        What I've noticed
      </h4>
      <div class="semantic-deep-insights">
        ${insights
          .slice(0, 5)
          .map(
            (insight, i) => `
          <div class="semantic-deep-insight" style="animation-delay: ${i * 60}ms">
            <div class="semantic-deep-insight__confidence">
              <div class="semantic-deep-insight__confidence-bar" style="width: ${Math.round(insight.confidence * 100)}%"></div>
              <span class="semantic-deep-insight__confidence-label">${Math.round(insight.confidence * 100)}%</span>
            </div>
            <p class="semantic-deep-insight__observation">${insight.observation}</p>
            <p class="semantic-deep-insight__significance">${insight.significance}</p>
            ${
              insight.evidence.length > 0
                ? `
              <div class="semantic-deep-insight__evidence">
                ${insight.evidence
                  .slice(0, 2)
                  .map((e) => `<span class="semantic-deep-insight__evidence-item">${e}</span>`)
                  .join('')}
              </div>
            `
                : ''
            }
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderDeepHypothesesSection(hypotheses: DeepAnalysisHypothesis[]): string {
  if (hypotheses.length === 0) return '';
  return `
    <div class="semantic-deep-section">
      <h4 class="semantic-deep-section__title">
        <span class="semantic-deep-section__icon">${ICONS.trendingUp}</span>
        What I anticipate
      </h4>
      <div class="semantic-deep-hypotheses">
        ${hypotheses
          .slice(0, 3)
          .map(
            (hyp, i) => `
          <div class="semantic-deep-hypothesis" style="animation-delay: ${i * 60}ms">
            <div class="semantic-deep-hypothesis__header">
              <span class="semantic-deep-hypothesis__probability">${Math.round(hyp.probability * 100)}% likely</span>
              <span class="semantic-deep-hypothesis__timeframe">${hyp.timeframe.replace('_', ' ')}</span>
            </div>
            <p class="semantic-deep-hypothesis__prediction">${hyp.prediction}</p>
            <p class="semantic-deep-hypothesis__reasoning">${hyp.reasoning}</p>
            ${
              hyp.testableSignals.length > 0
                ? `
              <div class="semantic-deep-hypothesis__signals">
                <span class="semantic-deep-hypothesis__signals-label">Watch for:</span>
                ${hyp.testableSignals
                  .slice(0, 2)
                  .map((s) => `<span class="semantic-deep-hypothesis__signal">${s}</span>`)
                  .join('')}
              </div>
            `
                : ''
            }
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderDeepOutreachSection(outreachSuggestions: DeepAnalysisOutreach[]): string {
  if (outreachSuggestions.length === 0) return '';
  const sorted = [...outreachSuggestions].sort((a, b) => b.priority - a.priority).slice(0, 3);
  return `
    <div class="semantic-deep-section">
      <h4 class="semantic-deep-section__title">
        <span class="semantic-deep-section__icon">${ICONS.bellRing}</span>
        Good moments to reach out
      </h4>
      <div class="semantic-deep-outreach">
        ${sorted
          .map(
            (sug, i) => `
          <div class="semantic-deep-outreach-card" style="animation-delay: ${i * 60}ms">
            <p class="semantic-deep-outreach-card__message">${sug.message}</p>
            <div class="semantic-deep-outreach-card__meta">
              <span class="semantic-deep-outreach-card__timing">${sug.timing}</span>
              <span class="semantic-deep-outreach-card__rationale">${sug.rationale}</span>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderDeepGuidanceSection(coachingGuidance: string[]): string {
  if (coachingGuidance.length === 0) return '';
  return `
    <div class="semantic-deep-section">
      <h4 class="semantic-deep-section__title">
        <span class="semantic-deep-section__icon">${ICONS.compass}</span>
        How I approach you
      </h4>
      <div class="semantic-deep-guidance">
        ${coachingGuidance
          .slice(0, 4)
          .map(
            (g) => `
          <div class="semantic-deep-guidance-item">
            <span class="semantic-deep-guidance-item__bullet">${ICONS.chevronRight}</span>
            <span class="semantic-deep-guidance-item__text">${g}</span>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderDeepAnalysisTab(
  deepAnalysis: DeepAnalysisResult | null,
  isLoading: boolean
): string {
  if (isLoading) {
    return renderLoadingState('Gathering deep insights from our conversations...');
  }

  if (!deepAnalysis?.hasAnalysis) {
    return renderEmptyTeaser('deepanalysis');
  }

  const { insights, hypotheses, outreachSuggestions, coachingGuidance, analysisTimestamp } =
    deepAnalysis;

  return `
    <div class="semantic-deep-hero">
      <div class="semantic-deep-hero__icon">${ICONS.sparkles}</div>
      <div class="semantic-deep-hero__content">
        <h3 class="semantic-deep-hero__title">Deep Analysis</h3>
        <p class="semantic-deep-hero__subtitle">
          Pattern mining across our conversations
        </p>
        ${
          analysisTimestamp
            ? `
          <span class="semantic-deep-hero__timestamp">
            Updated ${formatRelativeDate(analysisTimestamp)}
          </span>
        `
            : ''
        }
      </div>
    </div>

    ${renderDeepInsightsSection(insights)}
    ${renderDeepHypothesesSection(hypotheses)}
    ${renderDeepOutreachSection(outreachSuggestions)}
    ${renderDeepGuidanceSection(coachingGuidance)}
  `;
}
