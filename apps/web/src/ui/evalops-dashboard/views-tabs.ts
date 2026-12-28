/**
 * EvalOps Dashboard Scenarios, Flagged & Config Views
 *
 * Pure HTML builders for the Scenarios, Flagged Responses, and Config tabs.
 *
 * @module evalops-dashboard/views-tabs
 */

import { t } from '../../i18n/index.js';
import { EVALOPS_ICONS, formatPersonaName } from './icons.js';
import type { DashboardState } from './types.js';

export function renderScenariosTab(state: DashboardState): string {
  const categories = Array.from(new Set(state.scenarioResults.map((s) => s.category)));

  return `
    <div class="evalops-scenarios">
      <div class="scenarios-summary">
        <span>${state.scenarioResults.filter((s) => s.passed).length} passing</span>
        <span class="divider">•</span>
        <span>${state.scenarioResults.filter((s) => !s.passed).length} failing</span>
        <span class="divider">•</span>
        <span>${categories.length} categories</span>
      </div>
      
      <div class="scenarios-list">
        ${categories
          .map(
            (cat) => `
          <div class="scenario-category">
            <h4>${cat.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}</h4>
            <div class="scenario-items">
              ${state.scenarioResults
                .filter((s) => s.category === cat)
                .map(
                  (s) => `
                <div class="scenario-item scenario-item--${s.passed ? 'passed' : 'failed'}">
                  <span class="scenario-status">${s.passed ? EVALOPS_ICONS.check : EVALOPS_ICONS.alert}</span>
                  <span class="scenario-name">${s.name}</span>
                  <span class="scenario-score">${s.score}%</span>
                  <button aria-label="Play" class="scenario-run-btn" data-scenario="${s.scenarioId}" title="${t('titles.runScenario')}">
                    ${EVALOPS_ICONS.play}
                  </button>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `
          )
          .join('')}
      </div>
      
      <div class="scenarios-actions" role="button" tabindex="0">
        <button aria-label="Play" class="action-btn action-btn--primary" data-action="run-all-scenarios">
          ${EVALOPS_ICONS.play} Run All Scenarios
        </button>
      </div>
    </div>
  `;
}

export function renderFlaggedTab(state: DashboardState): string {
  if (state.flaggedResponses.length === 0) {
    return `
      <div class="evalops-empty">
        ${EVALOPS_ICONS.check}
        <h4>No Flagged Responses</h4>
        <p>All evaluated responses are within acceptable quality thresholds.</p>
      </div>
    `;
  }

  return `
    <div class="evalops-flagged">
      ${state.flaggedResponses
        .map(
          (f) => `
        <div class="flagged-item">
          <div class="flagged-header">
            <span class="flagged-persona">${formatPersonaName(f.personaId)}</span>
            <span class="flagged-score">${f.overallScore}%</span>
            <span class="flagged-time">${new Date(f.timestamp).toLocaleString()}</span>
          </div>
          <div class="flagged-reasons">
            ${f.flagReasons.map((r) => `<span class="flag-reason">${r}</span>`).join('')}
          </div>
          <div class="flagged-content">
            <div class="content-block">
              <strong>Caller:</strong> ${f.userMessage.slice(0, 100)}...
            </div>
            <div class="content-block">
              <strong>Response:</strong> ${f.aiResponse.slice(0, 150)}...
            </div>
          </div>
          <div class="flagged-actions" role="button" tabindex="0">
            <button aria-label="View Full" class="flagged-action" data-action="view-full" data-id="${f.id}">View Full</button>
            <button aria-label="Mark Reviewed" class="flagged-action" data-action="mark-reviewed" data-id="${f.id}">Mark Reviewed</button>
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function renderConfigTab(state: DashboardState): string {
  return `
    <div class="evalops-config">
      <div class="config-section">
        <h3>Evaluation Control</h3>
        
        <div class="config-row">
          <div class="config-label">
            <span class="label-text">Enable Evaluation</span>
            <span class="label-desc">Sample conversations for quality evaluation</span>
          </div>
          <label class="toggle">
            <input type="checkbox" ${state.config.enabled ? 'checked' : ''} data-config="enabled">
            <span class="toggle-slider" role="button" tabindex="0"></span>
          </label>
        </div>
        
        <div class="config-row">
          <div class="config-label">
            <span class="label-text">Sample Rate</span>
            <span class="label-desc">Percentage of conversations to evaluate</span>
          </div>
          <div class="config-input">
            <input type="range" min="1" max="100" value="${state.config.sampleRate}" data-config="sampleRate">
            <span class="range-value">${state.config.sampleRate}%</span>
          </div>
        </div>
        
        <div class="config-row">
          <div class="config-label">
            <span class="label-text">Evaluator Model</span>
            <span class="label-desc">LLM used for response evaluation</span>
          </div>
          <select class="config-select" data-config="evaluatorModel">
            <option value="claude-3-5-sonnet" ${state.config.evaluatorModel === 'claude-3-5-sonnet' ? 'selected' : ''}>Claude 3.5 Sonnet</option>
            <option value="claude-3-opus" ${state.config.evaluatorModel === 'claude-3-opus' ? 'selected' : ''}>Claude 3 Opus</option>
            <option value="gpt-4o" ${state.config.evaluatorModel === 'gpt-4o' ? 'selected' : ''}>GPT-4o</option>
          </select>
        </div>
      </div>
      
      <div class="config-section">
        <h3>Limits</h3>
        
        <div class="config-row">
          <div class="config-label">
            <span class="label-text">Min per Persona/Day</span>
            <span class="label-desc">Minimum evaluations per persona daily</span>
          </div>
          <input type="number" class="config-number" value="${state.config.minPerPersonaPerDay}" data-config="minPerPersonaPerDay">
        </div>
        
        <div class="config-row">
          <div class="config-label">
            <span class="label-text">Max per Day</span>
            <span class="label-desc">Maximum total evaluations daily (cost control)</span>
          </div>
          <input type="number" class="config-number" value="${state.config.maxPerDay}" data-config="maxPerDay">
        </div>
      </div>
      
      <div class="config-section">
        <h3>Auto-Evaluate Triggers</h3>
        <p class="config-desc">Always evaluate when these conditions are met:</p>
        
        <div class="config-checkboxes">
          <label class="checkbox-label">
            <input type="checkbox" checked disabled>
            <span>Reported issue</span>
          </label>
          <label class="checkbox-label">
            <input type="checkbox" checked disabled>
            <span>Long conversation (15+ turns)</span>
          </label>
          <label class="checkbox-label">
            <input type="checkbox" checked disabled>
            <span>High emotional intensity</span>
          </label>
          <label class="checkbox-label">
            <input type="checkbox" checked disabled>
            <span>Newcomer (first conversation)</span>
          </label>
        </div>
      </div>
    </div>
  `;
}
