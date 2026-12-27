/**
 * EvalOps Dashboard Shell, Overview & Personas Views
 *
 * Pure HTML builders for the modal shell, loading/error states, Overview tab,
 * and Personas tab.
 *
 * @module evalops-dashboard/views-main
 */

import { t } from '../../i18n/index.js';
import { EVALOPS_ICONS, formatPersonaName } from './icons.js';
import type { DashboardState } from './types.js';

export function createDashboardHTML(state: DashboardState): string {
  return `
    <div class="evalops-backdrop"></div>
    <div class="evalops-modal">
      <header class="evalops-header">
        <div class="header-left">
          <span class="eyebrow">QUALITY ASSURANCE</span>
          <h2>EvalOps Dashboard</h2>
        </div>
        <div class="header-actions" role="button" tabindex="0">
          <button aria-label="Refresh" class="refresh-btn" title="${t('accessibility.refreshData')}">
            ${EVALOPS_ICONS.refresh}
          </button>
          <button class="close-btn" aria-label="${t('common.close')}">
            ${EVALOPS_ICONS.close}
          </button>
        </div>
      </header>
      
      <nav class="evalops-tabs">
        <button aria-label="Overview" class="tab-btn ${state.activeTab === 'overview' ? 'active' : ''}" data-tab="overview">
          ${EVALOPS_ICONS.chart}
          <span>Overview</span>
        </button>
        <button aria-label="Personas" class="tab-btn ${state.activeTab === 'personas' ? 'active' : ''}" data-tab="personas">
          ${EVALOPS_ICONS.user}
          <span>Personas</span>
        </button>
        <button aria-label="Scenarios" class="tab-btn ${state.activeTab === 'scenarios' ? 'active' : ''}" data-tab="scenarios">
          ${EVALOPS_ICONS.list}
          <span>Scenarios</span>
        </button>
        <button aria-label="Flagged" class="tab-btn ${state.activeTab === 'flagged' ? 'active' : ''}" data-tab="flagged">
          ${EVALOPS_ICONS.flag}
          <span>Flagged</span>
        </button>
        <button aria-label="Settings" class="tab-btn ${state.activeTab === 'config' ? 'active' : ''}" data-tab="config">
          ${EVALOPS_ICONS.settings}
          <span>Config</span>
        </button>
      </nav>
      
      <main class="evalops-content" id="evalops-content">
        <!-- Content rendered here -->
      </main>
      
      <footer class="evalops-footer">
        <span class="status-text">
          ${state.config.enabled ? 'Evaluation active' : 'Evaluation paused'}
          • ${state.config.sampleRate}% sample rate
          ${state.lastRefresh ? `• Last refresh: ${state.lastRefresh.toLocaleTimeString()}` : ''}
        </span>
      </footer>
    </div>
  `;
}

export function renderLoadingHtml(): string {
  return `
      <div class="evalops-loading">
        <div class="spinner"></div>
        <p>Loading evaluation data...</p>
      </div>
    `;
}

export function renderErrorHtml(error: string): string {
  return `
      <div class="evalops-error">
        ${EVALOPS_ICONS.alert}
        <p>${error}</p>
        <button aria-label="Try Again" class="retry-btn" onclick="window.evalopsDashboard?.refresh()">Try Again</button>
      </div>
    `;
}

export function renderOverviewTab(state: DashboardState): string {
  const avgScore =
    state.personaHealth.length > 0
      ? Math.round(
          state.personaHealth.reduce((sum, p) => sum + p.score, 0) / state.personaHealth.length
        )
      : 0;

  const passedScenarios = state.scenarioResults.filter((s) => s.passed).length;
  const totalScenarios = state.scenarioResults.length;
  const healthyPersonas = state.personaHealth.filter((p) => p.status === 'healthy').length;

  return `
    <div class="evalops-overview">
      <div class="overview-cards">
        <div class="overview-card">
          <div class="card-icon card-icon--primary">${EVALOPS_ICONS.chart}</div>
          <div class="card-content">
            <span class="card-value">${avgScore}%</span>
            <span class="card-label">Overall Health</span>
          </div>
          <div class="card-trend card-trend--${avgScore > 80 ? 'up' : 'down'}">
            ${avgScore > 80 ? EVALOPS_ICONS.trendUp : EVALOPS_ICONS.trendDown}
          </div>
        </div>
        
        <div class="overview-card">
          <div class="card-icon card-icon--success">${EVALOPS_ICONS.check}</div>
          <div class="card-content">
            <span class="card-value">${healthyPersonas}/${state.personaHealth.length}</span>
            <span class="card-label">Healthy Personas</span>
          </div>
        </div>
        
        <div class="overview-card">
          <div class="card-icon card-icon--info">${EVALOPS_ICONS.list}</div>
          <div class="card-content">
            <span class="card-value">${passedScenarios}/${totalScenarios}</span>
            <span class="card-label">Scenarios Passing</span>
          </div>
        </div>
        
        <div class="overview-card">
          <div class="card-icon card-icon--warning">${EVALOPS_ICONS.flag}</div>
          <div class="card-content">
            <span class="card-value">${state.flaggedResponses.length}</span>
            <span class="card-label">Flagged Responses</span>
          </div>
        </div>
      </div>
      
      <div class="overview-section">
        <h3>Persona Voice Health</h3>
        <div class="persona-health-grid">
          ${state.personaHealth
            .map(
              (p) => `
            <div class="persona-health-card persona-health-card--${p.status}">
              <div class="persona-avatar">${p.personaId.charAt(0).toUpperCase()}</div>
              <div class="persona-info">
                <span class="persona-name">${formatPersonaName(p.personaId)}</span>
                <div class="persona-score-bar">
                  <div class="score-fill" style="width: ${p.score}%"></div>
                </div>
                <span class="persona-score">${p.score}%</span>
              </div>
              <div class="persona-trend persona-trend--${p.trend}">
                ${p.trend === 'improving' ? EVALOPS_ICONS.trendUp : p.trend === 'declining' ? EVALOPS_ICONS.trendDown : '—'}
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
      
      <div class="overview-section">
        <h3>Quick Actions</h3>
        <div class="quick-actions" role="button" tabindex="0">
          <button aria-label="Play" class="action-btn" data-action="run-critical">
            ${EVALOPS_ICONS.play} Run Critical Tests
          </button>
          <button aria-label="Play" class="action-btn" data-action="run-full">
            ${EVALOPS_ICONS.play} Run Full Suite
          </button>
          <button aria-label="Download" class="action-btn" data-action="export">
            ${EVALOPS_ICONS.download} Export Report
          </button>
        </div>
      </div>
    </div>
  `;
}

export function renderPersonasTab(state: DashboardState): string {
  return `
    <div class="evalops-personas">
      <div class="personas-grid">
        ${state.personaHealth
          .map(
            (p) => `
          <div class="persona-detail-card">
            <div class="persona-header">
              <div class="persona-avatar persona-avatar--large">${p.personaId.charAt(0).toUpperCase()}</div>
              <div class="persona-title">
                <h4>${formatPersonaName(p.personaId)}</h4>
                <span class="persona-status persona-status--${p.status}">${p.status}</span>
              </div>
            </div>
            
            <div class="persona-metrics">
              <div class="metric">
                <span class="metric-label">Voice Score</span>
                <div class="metric-bar">
                  <div class="metric-fill" style="width: ${p.voiceConsistency}%"></div>
                </div>
                <span class="metric-value">${p.voiceConsistency}%</span>
              </div>
              <div class="metric">
                <span class="metric-label">Signature Usage</span>
                <span class="metric-value">${p.signatureUsage} phrases defined</span>
              </div>
              <div class="metric">
                <span class="metric-label">Anti-pattern Violations</span>
                <span class="metric-value ${p.antiPatternViolations > 0 ? 'metric-value--warning' : ''}">${p.antiPatternViolations}</span>
              </div>
            </div>
            
            <div class="persona-actions" role="button" tabindex="0">
              <button aria-label="Test Voice" class="persona-action-btn" data-action="test-voice" data-persona="${p.personaId}">
                ${EVALOPS_ICONS.mic} Test Voice
              </button>
              <button aria-label="Search" class="persona-action-btn" data-action="view-fingerprint" data-persona="${p.personaId}">
                ${EVALOPS_ICONS.search} View Fingerprint
              </button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}
