/** Inline detail renderer, session card helper, and detail styles for Conversation History. */

import { STAGGER } from '../config/animation-constants.js';
import { formatDate as formatLocaleDate, t } from '../i18n/index.js';
import { tp } from '../i18n/plural.js';
import { apiGet } from '../utils/api.js';
import { escapeHtml } from './trust-dashboard-data.js';

export async function fetchConversationSessionDetail(
  sessionId: string
): Promise<ConversationSessionDetail | null> {
  const detailRes = await apiGet<{
    conversation?: Partial<ConversationSessionDetail> & { topics?: string[] };
  } & Partial<ConversationSessionDetail> & { topics?: string[] }>(
    `/api/conversations/${encodeURIComponent(sessionId)}`
  );
  if (!detailRes.ok || !detailRes.data) return null;
  const item = detailRes.data.conversation ?? detailRes.data;
  return {
    id: item.id ?? sessionId,
    summary: item.summary,
    highlights: item.highlights,
    insights: item.insights,
    topicsDiscussed: item.topicsDiscussed ?? item.topics,
  };
}

export interface ConversationSession {
  id: string;
  date: string;
  personaId: string;
  personaName: string;
  duration: number; // minutes
  messageCount: number;
  mood?: 'sunny' | 'partly-cloudy' | 'cloudy' | 'rainy' | 'stormy';
  insights: string[];
  highlights: string[];
  topicsDiscussed: string[];
}

export interface ConversationHistoryData {
  sessions: ConversationSession[];
  totalSessions: number;
  totalMinutes: number;
  favoritePersona?: string;
  insightCount: number;
}

/**
 * The persona to name as "Most connected with", by display name, or null when
 * it says nothing: every session was with that one persona (a star on every
 * card and "Most connected with ferni", the raw id, on app.ferni.ai 12-22).
 */
export function favoriteToShow(data: ConversationHistoryData): string | null {
  const id = data.favoritePersona;
  if (!id || data.sessions.every((s) => s.personaId === id)) return null;
  // The server's own name for that persona, from a session with it. An id with
  // no session (or no name) shows nothing rather than a fallback persona's name.
  const name = data.sessions.find((s) => s.personaId === id)?.personaName.trim();
  return name ? name : null;
}

export interface ConversationSessionDetail {
  id: string;
  summary?: string;
  highlights?: string[];
  insights?: string[];
  topicsDiscussed?: string[];
}

export function escapeHistoryHtml(text: string): string {
  return escapeHtml(text);
}

export function formatHistoryDuration(minutes: number): string {
  if (minutes < 60) return t('conversationHistory.durationMinutes', { minutes });
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0
    ? t('conversationHistory.durationHoursMinutes', { hours, minutes: mins })
    : t('conversationHistory.durationHours', { hours });
}

export function formatHistoryDate(date: Date): string {
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return t('common.today');
  if (diffDays === 1) return t('common.yesterday');
  if (diffDays < 7) return t('common.daysAgo', { count: diffDays });
  return formatLocaleDate(date, { month: 'short', day: 'numeric' });
}

export function renderHistorySessionCard(
  session: ConversationSession,
  index: number,
  moodIcons: Record<string, string>,
  favoritePersona?: string
): string {
  const moodIcon = session.mood ? moodIcons[session.mood] || '' : '';
  const delay = index * STAGGER.NORMAL;
  const formattedDate = formatHistoryDate(new Date(session.date));
  const insightPreview = session.insights[0] || session.highlights?.[0] || t('conversationHistory.noInsights');
  const isFavorite = !!favoritePersona && session.personaId === favoritePersona;

  return `
    <article class="history__session ${isFavorite ? 'history__session--favorite' : ''}" data-session="${escapeHistoryHtml(session.id)}" style="--session-delay: ${delay}ms">
      <div class="history__session-header">
        <div class="history__session-persona ${isFavorite ? 'history__session-persona--favorite' : ''}" data-persona="${escapeHistoryHtml(session.personaId)}">
          ${escapeHistoryHtml(session.personaName.slice(0, 2).toUpperCase())}
          ${isFavorite ? `<span class="history__favorite-badge" title="${t('conversationHistory.yourFavorite')}">★</span>` : ''}
        </div>
        <div class="history__session-meta">
          <span class="history__session-name">${escapeHistoryHtml(session.personaName)}</span>
          <span class="history__session-date">${formattedDate}</span>
        </div>
        ${moodIcon ? `<div class="history__session-mood">${moodIcon}</div>` : ''}
      </div>
      <div class="history__session-body">
        <p class="history__session-insight">"${escapeHistoryHtml(insightPreview)}"</p>
        <div class="history__session-stats">
          <span>${t('conversationHistory.minutes', { count: session.duration })}</span>
          <span>·</span>
          <span>${tp('conversationHistory.messageCount', session.messageCount)}</span>
          ${session.insights.length > 0 ? `<span>·</span><span>${tp('conversationHistory.insightCount', session.insights.length)}</span>` : ''}
        </div>
      </div>
      ${session.topicsDiscussed.length > 0 ? `
        <div class="history__session-topics">
          ${session.topicsDiscussed.slice(0, 3).map((topic) => `<span class="history__topic">${escapeHistoryHtml(topic)}</span>`).join('')}
        </div>
      ` : ''}
    </article>
  `;
}

export interface RenderSessionDetailOptions {
  panel: HTMLElement;
  sessions: ConversationSession[];
  expandedSessionId: string | null;
  loadingDetailId: string | null;
  sessionDetails: Map<string, ConversationSessionDetail>;
  onContinue: (session: ConversationSession) => void;
}

export function renderExpandedSessionDetails(opts: RenderSessionDetailOptions): void {
  const { panel, sessions, expandedSessionId, loadingDetailId, sessionDetails, onContinue } = opts;
  const cards = [...panel.querySelectorAll<HTMLElement>('.history__session')];
  for (const session of sessions) {
    const card = cards.find((el) => el.getAttribute('data-session') === session.id);
    if (!card) continue;
    const isExpanded = expandedSessionId === session.id;
    card.classList.toggle('history__session--expanded', isExpanded);
    card.setAttribute('aria-expanded', String(isExpanded));

    const existing = card.querySelector('.history__session-detail');
    if (!isExpanded) {
      existing?.remove();
      continue;
    }

    const detail = sessionDetails.get(session.id);
    const isLoading = loadingDetailId === session.id;
    const summary = detail?.summary || session.highlights?.[0] || session.insights?.[0] || '';
    const highlights = detail?.highlights?.length ? detail.highlights : session.highlights ?? [];
    const insights = detail?.insights?.length ? detail.insights : session.insights ?? [];
    const topics = detail?.topicsDiscussed?.length ? detail.topicsDiscussed : session.topicsDiscussed ?? [];

    const detailEl = existing ?? document.createElement('div');
    detailEl.className = 'history__session-detail';
    detailEl.innerHTML = isLoading
      ? `<p class="history__detail-loading">${t('conversationHistory.loadingDetails')}</p>`
      : `
        ${summary ? `<div class="history__detail-block"><div class="history__detail-label">${t('conversationHistory.summaryLabel')}</div><p class="history__detail-text">${escapeHistoryHtml(summary)}</p></div>` : ''}
        ${highlights.length > 0 ? `<div class="history__detail-block"><div class="history__detail-label">${t('conversationHistory.highlightsLabel')}</div><ul class="history__detail-list">${highlights.map((h) => `<li>${escapeHistoryHtml(h)}</li>`).join('')}</ul></div>` : ''}
        ${insights.length > 0 ? `<div class="history__detail-block"><div class="history__detail-label">${t('accessibility.insights')}</div><ul class="history__detail-list">${insights.map((ins) => `<li>${escapeHistoryHtml(ins)}</li>`).join('')}</ul></div>` : ''}
        ${topics.length > 0 ? `<div class="history__detail-block"><div class="history__detail-label">${t('conversationHistory.topicsLabel')}</div><div class="history__session-topics">${topics.map((topic) => `<span class="history__topic">${escapeHistoryHtml(topic)}</span>`).join('')}</div></div>` : ''}
        <button type="button" class="history__continue-btn">${t('conversationHistory.continueConversation')}</button>
      `;

    detailEl.querySelector('.history__continue-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      onContinue(session);
    });

    if (!existing) card.appendChild(detailEl);
  }
}

export const HISTORY_DETAIL_STYLES = `
      .history__session-detail {
        margin-top: var(--space-3);
        padding-top: var(--space-3);
        border-top: 1px solid var(--color-border-subtle);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .history__detail-label {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-semibold);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider);
        color: var(--color-text-muted);
        margin-bottom: var(--space-1);
      }

      .history__detail-text,
      .history__detail-loading {
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0;
        line-height: var(--leading-relaxed);
      }

      .history__detail-list {
        margin: 0;
        padding-left: var(--space-4);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed);
      }

      .history__continue-btn {
        align-self: flex-start;
        min-height: var(--tap-target-min, 44px);
        padding: var(--space-2) var(--space-4);
        border: none;
        border-radius: var(--radius-full);
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        cursor: pointer;
        transition: opacity var(--duration-fast) var(--ease-standard);
      }

      .history__continue-btn:hover,
      .history__continue-btn:focus-visible {
        opacity: 0.9;
      }
`;
