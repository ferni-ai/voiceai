/**
 * Team Insights Panel DOM & Card Renderer
 *
 * Constructs the modal shell, constellation empty state, and chat-style
 * team insight cards while preserving verbatim markup and inline styles.
 *
 * @module team-insights/panel-views
 */

import { formatRelativeTime, t } from '../../i18n/index.js';
import { onePerWording } from '../../utils/one-per-wording.js';
import { bindTeamInsightCardActions } from '../team-insights-actions.js';
import { escapeHtml } from '../trust-dashboard-data.js';
import { TEAM_INSIGHTS_ICONS } from './icons.js';
import type {
  PersonaStyleEntry,
  TeamInsightsCssTokens,
  TeamInsightsPanelState,
} from './types.js';

export function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function buildEmptyConstellationHtml(tokens: TeamInsightsCssTokens): string {
  return `
          <!-- Hero: Constellation Visualization -->
          <div class="team-insights-empty__constellation">
            <div class="team-insights-empty__constellation-glow"></div>
            
            <!-- Central Ferni -->
            <div class="team-insights-empty__central" style="--persona-color: ${tokens.c1};">
              <div class="team-insights-empty__central-ring"></div>
              <div class="team-insights-empty__central-avatar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
              </div>
            </div>
            
            <!-- Orbiting Team Members -->
            <div class="team-insights-empty__orbit">
              <div class="team-insights-empty__orbiter" style="--angle: 0deg; --persona-color: ${tokens.c2};">
                <div class="team-insights-empty__orbiter-inner">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>
                </div>
                <span class="team-insights-empty__orbiter-name">Peter</span>
              </div>
              <div class="team-insights-empty__orbiter" style="--angle: 72deg; --persona-color: ${tokens.c3};">
                <div class="team-insights-empty__orbiter-inner">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4"/></svg>
                </div>
                <span class="team-insights-empty__orbiter-name">Maya</span>
              </div>
              <div class="team-insights-empty__orbiter" style="--angle: 144deg; --persona-color: ${tokens.c4};">
                <div class="team-insights-empty__orbiter-inner">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>
                </div>
                <span class="team-insights-empty__orbiter-name">Jordan</span>
              </div>
              <div class="team-insights-empty__orbiter" style="--angle: 216deg; --persona-color: ${tokens.c6};">
                <div class="team-insights-empty__orbiter-inner">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>
                </div>
                <span class="team-insights-empty__orbiter-name">Alex</span>
              </div>
              <div class="team-insights-empty__orbiter" style="--angle: 288deg; --persona-color: ${tokens.c5};">
                <div class="team-insights-empty__orbiter-inner">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2"/></svg>
                </div>
                <span class="team-insights-empty__orbiter-name">Nayan</span>
              </div>
            </div>
            
            <!-- Connection Lines -->
            <svg class="team-insights-empty__connections" viewBox="0 0 240 240">
              <defs>
                <linearGradient id="connectionGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" style="stop-color:${tokens.c1};stop-opacity:0.3"/>
                  <stop offset="50%" style="stop-color:${tokens.c1};stop-opacity:0.6"/>
                  <stop offset="100%" style="stop-color:${tokens.c1};stop-opacity:0.3"/>
                </linearGradient>
              </defs>
              <circle cx="120" cy="120" r="70" fill="none" stroke="url(#connectionGrad)" stroke-width="1" stroke-dasharray="4 4" class="team-insights-empty__orbit-path"/>
            </svg>
          </div>`;
}

export function createTeamInsightsPanelDom(
  tokens: TeamInsightsCssTokens,
  handlers: { onClose: () => void; onRefresh: () => void }
): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'team-insights-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'team-insights-title');
  panel.setAttribute('aria-hidden', 'true');

  panel.innerHTML = `
    <div class="team-insights-backdrop"></div>
    <div class="team-insights-content">
      <header class="team-insights-header">
        <div class="team-insights-header-left">
          <span class="team-insights-icon">${TEAM_INSIGHTS_ICONS.users}</span>
          <div>
            <p class="team-insights-eyebrow">${t('teamInsights.innerCircle')}</p>
            <h2 id="team-insights-title" class="team-insights-title">${t('teamInsights.whatWereThing')}</h2>
          </div>
        </div>
        <div class="team-insights-header-actions">
          <button class="team-insights-refresh" aria-label="${t('accessibility.refreshInsights')}">
            ${TEAM_INSIGHTS_ICONS.refresh}
          </button>
          <button class="team-insights-close" aria-label="${t('accessibility.closePanel')}">
            ${TEAM_INSIGHTS_ICONS.close}
          </button>
        </div>
      </header>
      
      <div class="team-insights-body">
        <div class="team-insights-loading">
          <div class="team-insights-spinner"></div>
          <p>${t('teamInsights.gatheringThoughts')}</p>
        </div>

        <div class="team-insights-error" style="display: none;">
          <p>${t('teamInsights.couldntGather')}</p>
        </div>
        
        <div class="team-insights-list" style="display: none;"></div>
        
        <div class="team-insights-empty" style="display: none;">${buildEmptyConstellationHtml(tokens)}
          
          <!-- Title & Message -->
          <div class="team-insights-empty__hero">
            <h3 class="team-insights-empty__title">${t('teamInsights.gettingToKnow')}</h3>
            <p class="team-insights-empty__message">
              ${t('teamInsights.emptyMessage')}
            </p>
          </div>
          
          <!-- What We're Curious About - Invitation to Share -->
          <div class="team-insights-empty__curious">
            <p class="team-insights-empty__curious-intro">${t('teamInsights.curiousIntro')}</p>
            <div class="team-insights-empty__curious-items">
              <div class="team-insights-empty__curious-item" style="--delay: 0ms;">
                <span class="team-insights-empty__curious-quote">${t('teamInsights.curiousDream')}</span>
                <span class="team-insights-empty__curious-why">${t('teamInsights.curiousDreamWhy')}</span>
              </div>
              <div class="team-insights-empty__curious-item" style="--delay: 80ms;">
                <span class="team-insights-empty__curious-quote">${t('teamInsights.curiousPeople')}</span>
                <span class="team-insights-empty__curious-why">${t('teamInsights.curiousPeopleWhy')}</span>
              </div>
              <div class="team-insights-empty__curious-item" style="--delay: 160ms;">
                <span class="team-insights-empty__curious-quote">${t('teamInsights.curiousGrowth')}</span>
                <span class="team-insights-empty__curious-why">${t('teamInsights.curiousGrowthWhy')}</span>
              </div>
            </div>
          </div>
          
          <!-- Promise & Action -->
          <div class="team-insights-empty__promise">
            <span class="team-insights-empty__promise-icon">${TEAM_INSIGHTS_ICONS.sparkles}</span>
            <span>${t('teamInsights.learnMore')}</span>
          </div>
          <div class="team-insights-empty__cta-wrap">
            <button type="button" class="team-insights-empty__cta" data-action="talk-to-ferni">
              ${t('teamInsights.talkToFerni')}
            </button>
          </div>
        </div>
      </div>
      
      <footer class="team-insights-footer">
        <p class="team-insights-footer-text">${t('teamInsights.friendsThinking')}</p>
      </footer>
    </div>
  `;

  const backdrop = panel.querySelector('.team-insights-backdrop') as HTMLElement;
  const closeBtn = panel.querySelector('.team-insights-close') as HTMLButtonElement;
  const refreshBtn = panel.querySelector('.team-insights-refresh') as HTMLButtonElement;

  backdrop?.addEventListener('click', () => handlers.onClose());
  closeBtn?.addEventListener('click', () => handlers.onClose());
  refreshBtn?.addEventListener('click', () => handlers.onRefresh());
  panel.querySelector('[data-action="talk-to-ferni"]')?.addEventListener('click', () => {
    handlers.onClose();
    window.dispatchEvent(
      new CustomEvent('ferni:start-conversation', {
        detail: { personaId: 'ferni' },
      })
    );
  });

  return panel;
}

export function renderTeamInsightsList(
  panelElement: HTMLElement | null,
  state: TeamInsightsPanelState,
  styles: {
    defaultStyle: PersonaStyleEntry;
    personaStyles: Record<string, PersonaStyleEntry>;
  },
  handlers: {
    onClose: () => void;
    onAcknowledged: (insightId: string) => void;
  }
): void {
  if (!panelElement) return;

  const listEl = panelElement.querySelector('.team-insights-list') as HTMLElement;
  const loadingEl = panelElement.querySelector('.team-insights-loading') as HTMLElement;
  const errorEl = panelElement.querySelector('.team-insights-error') as HTMLElement;
  const emptyEl = panelElement.querySelector('.team-insights-empty') as HTMLElement;

  loadingEl.style.display = 'none';
  errorEl.style.display = 'none';
  emptyEl.style.display = 'none';
  listEl.style.display = 'none';

  if (state.isLoading) {
    loadingEl.style.display = 'flex';
    return;
  }

  if (state.error) {
    errorEl.style.display = 'flex';
    return;
  }

  const shown = onePerWording([...state.insights, ...state.discoveries], (i) => i.content);
  if (shown.length === 0) {
    emptyEl.style.display = 'block';
    return;
  }

  listEl.style.display = 'flex';
  listEl.innerHTML = shown
    .map((insight, index) => {
      const style = styles.personaStyles[insight.source] ?? styles.defaultStyle;
      const priorityClass =
        insight.priority === 'high' || insight.priority === 'critical'
          ? 'insight-high-priority'
          : '';
      const newClass = insight.isNew ? 'insight-new' : '';
      const initial = insight.source.charAt(0).toUpperCase();

      const personaName = capitalize(insight.source);
      const talkPersonaId = insight.source === 'system' ? 'ferni' : insight.source;
      const talkLabel = t('teamInsights.talkToPersona', {
        name: insight.source === 'system' ? 'Ferni' : personaName,
      });

      return `
        <article class="team-insight-card ${priorityClass} ${newClass}" data-insight-id="${escapeHtml(insight.id)}" style="--stagger-delay: ${index * 60}ms;">
          <div class="insight-avatar" style="background: ${style.color};">
            <span class="insight-avatar-initial">${escapeHtml(initial)}</span>
            <span class="insight-avatar-pulse"></span>
          </div>
          <div class="insight-bubble">
            <div class="insight-header">
              <span class="insight-source-name">${escapeHtml(personaName)}</span>
              <time class="insight-time">${formatRelativeTime(new Date(insight.createdAt))}</time>
            </div>
            <p class="insight-content">${escapeHtml(t('teamInsights.quoted', { quote: insight.content }))}</p>
            ${insight.summary !== insight.content ? `<p class="insight-context">${escapeHtml(insight.summary)}</p>` : ''}
            <div class="insight-actions">
              <button type="button" class="insight-action-btn" data-insight-action="acknowledge" data-insight-id="${escapeHtml(insight.id)}">
                ${escapeHtml(t('teamInsights.acknowledge'))}
              </button>
              <button type="button" class="insight-action-btn insight-action-btn--talk" data-insight-action="talk" data-persona-id="${escapeHtml(talkPersonaId)}" data-insight-id="${escapeHtml(insight.id)}">
                ${escapeHtml(talkLabel)}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  bindTeamInsightCardActions(listEl, handlers);
}
