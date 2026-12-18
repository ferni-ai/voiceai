/**
 * Trust Section
 *
 * Trust system analytics and monitoring for the admin portal.
 * Brand-compliant implementation using Lucide icons.
 *
 * @module TrustSection
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { createLogger } from '../../utils/logger.js';
import { isUnavailable, loadJson, renderUnavailable, type Unavailable } from '../../utils/unavailable.js';
import { getAdminHeadersAsync } from '../admin-api.js';
import {
  ICON_CHART,
  ICON_CROWN,
  ICON_DATABASE,
  ICON_HANDOFF,
  ICON_HISTORY,
  ICON_TEAM,
  ICON_TRUST,
  iconSm,
} from '../icons.js';

const log = createLogger('TrustSection');

interface TrustMetrics {
  totalProfiles: number;
  avgTrustScore: number;
  activeRelationships: number;
  milestonesReached: number;
}

interface TrustEvent {
  id: string;
  type: string;
  action: string;
  description: string;
  timestamp: string;
}

/**
 * Render the trust analytics section
 */
function renderTrustUnavailable(label: string, reason: string, asCard = false): string {
  const cls = asCard ? 'admin-card trust-unavailable' : 'trust-unavailable';
  return `<div class="${cls}" role="alert">${renderUnavailable(`${label} ${reason}`)}<button type="button" class="admin-btn" data-action="retry-section">Retry</button></div>`;
}

function renderTrustMetrics(metrics: TrustMetrics | Unavailable): string {
  if (isUnavailable(metrics)) return renderTrustUnavailable('Trust metrics', metrics.unavailable, true);
  return `
    <div class="admin-grid trust-stats">
      <div class="admin-card trust-stat"><div class="trust-stat-icon">${iconSm(ICON_TEAM)}</div><div class="trust-stat-value">${metrics.totalProfiles}</div><div class="trust-stat-label">Trust Profiles</div></div>
      <div class="admin-card trust-stat"><div class="trust-stat-icon">${iconSm(ICON_TRUST)}</div><div class="trust-stat-value">${metrics.avgTrustScore}%</div><div class="trust-stat-label">Avg Trust Score</div></div>
      <div class="admin-card trust-stat"><div class="trust-stat-icon">${iconSm(ICON_HANDOFF)}</div><div class="trust-stat-value">${metrics.activeRelationships}</div><div class="trust-stat-label">Active Relationships</div></div>
      <div class="admin-card trust-stat"><div class="trust-stat-icon">${iconSm(ICON_CROWN)}</div><div class="trust-stat-value">${metrics.milestonesReached}</div><div class="trust-stat-label">Milestones Reached</div></div>
    </div>`;
}

function renderTrustSystems(systems: TrustSystem[] | Unavailable): string {
  if (isUnavailable(systems)) return renderTrustUnavailable('Trust systems', systems.unavailable);
  if (systems.length === 0) {
    return `<div class="empty-state"><span class="admin-icon">${iconSm(ICON_DATABASE)}</span><h3>No Trust Systems Reported</h3><p>No active trust systems have been registered yet.</p></div>`;
  }
  return `<div class="systems-grid">${systems.map((s) => renderTrustSystem(s.id, s.name, s.description, s.active)).join('')}</div>`;
}

function renderWarmthStatsBlock(warmthStats: WarmthStats | Unavailable): string {
  if (isUnavailable(warmthStats)) return renderTrustUnavailable('Warmth stats', warmthStats.unavailable);
  return `
    <div class="warmth-stats">
      <div class="warmth-stat"><span class="warmth-stat-label">Avg Warmth (Everyone)</span><span class="warmth-stat-value">${warmthStats.avgWarmth > 0 ? warmthStats.avgWarmth.toFixed(2) : '—'}</span></div>
      <div class="warmth-stat"><span class="warmth-stat-label">People at Max Warmth</span><span class="warmth-stat-value">${warmthStats.usersAtMaxWarmth}</span></div>
      <div class="warmth-stat"><span class="warmth-stat-label">Warmth Increases Today</span><span class="warmth-stat-value">${warmthStats.warmthIncreasesToday > 0 ? `+${warmthStats.warmthIncreasesToday}` : '0'}</span></div>
    </div>`;
}

export async function render(): Promise<string> {
  log.debug('Rendering trust section');
  const [metrics, events, stages, systems, warmthStats] = await Promise.all([
    fetchTrustMetrics(),
    fetchTrustEvents(),
    fetchStageDistribution(),
    fetchTrustSystems(),
    fetchWarmthStats(),
  ]);
  const metricsHtml = renderTrustMetrics(metrics);
  const systemsHtml = renderTrustSystems(systems);
  const stagesHtml = isUnavailable(stages)
    ? renderTrustUnavailable('Stage distribution', stages.unavailable)
    : `<div class="stages-chart">${stages.map((s) => renderStageBar(s.name, s.percent, getStageColor(s.stage))).join('')}</div>`;
  const warmthStatsHtml = renderWarmthStatsBlock(warmthStats);
  const eventsCountBadge = !isUnavailable(events) && events.length > 0 ? `<span class="events-count">${events.length}</span>` : '';
  const eventsHtml = isUnavailable(events)
    ? renderTrustUnavailable('Recent trust events', events.unavailable)
    : events.length > 0
      ? events.map((e) => renderTrustEvent(ICON_TRUST, e.description, e.timestamp)).join('')
      : renderNoEvents();

  return `
    <div class="trust-section">
      <!-- Quick Stats -->
      ${metricsHtml}

      <!-- Trust Systems -->
      <div class="admin-card trust-systems">
        <h2 class="admin-section-title">
          <span class="admin-icon">${iconSm(ICON_DATABASE)}</span>
          Trust Systems
        </h2>
        ${systemsHtml}
      </div>

      <!-- Relationship Stages -->
      <div class="admin-card trust-stages">
        <h2 class="admin-section-title">
          <span class="admin-icon">${iconSm(ICON_CHART)}</span>
          Relationship Stage Distribution
        </h2>
        ${stagesHtml}
      </div>

      <!-- Relationship Warmth Visualization -->
      <div class="admin-card trust-warmth">
        <h2 class="admin-section-title">
          <span class="admin-icon">${iconSm(ICON_TRUST)}</span>
          Relationship Warmth
          <span class="badge badge--new">Avatar Soul</span>
        </h2>
        <p class="warmth-desc">Visual representation of deepening relationships - reflected in avatar's default warmth</p>
        
        <div class="warmth-visualization">
          <div class="warmth-stages">
            ${renderWarmthStage('New User', 0.3, 'New relationships start cool and calm')}
            ${renderWarmthStage('Building Trust', 0.5, 'Warmth increases with each meaningful interaction')}
            ${renderWarmthStage('Established', 0.7, 'Avatar becomes noticeably warmer')}
            ${renderWarmthStage('Deep Partnership', 0.9, 'Maximum warmth - trusted inner circle')}
          </div>
        </div>

        ${warmthStatsHtml}
      </div>

      <!-- Recent Trust Events -->
      <div class="admin-card trust-events">
        <h2 class="admin-section-title">
          <span class="admin-icon">${iconSm(ICON_HISTORY)}</span>
          Recent Trust Events
          ${eventsCountBadge}
        </h2>
        <div class="events-list">
          ${eventsHtml}
        </div>
      </div>
    </div>

    <style>
      .trust-section {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 1rem);
      }

      .trust-stats {
        grid-template-columns: repeat(4, 1fr);
      }

      @media (max-width: 1024px) {
        .trust-stats {
          grid-template-columns: repeat(2, 1fr);
        }
      }

      .trust-stat {
        text-align: center;
        padding: var(--space-5, 1.25rem);
      }

      .trust-stat-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        margin-bottom: var(--space-2, 0.5rem);
        color: var(--persona-primary, #4a6741);
      }

      .trust-stat-icon svg {
        width: 24px;
        height: 24px;
      }

      .trust-stat-value {
        font-size: 2rem;
        font-weight: 700;
        font-family: var(--font-mono, 'JetBrains Mono', monospace);
        color: var(--persona-primary, #4a6741);
      }

      .trust-stat-label {
        font-size: 0.75rem;
        color: var(--color-text-secondary, #a89a8c);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-top: var(--space-1, 0.25rem);
      }

      .systems-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
        gap: var(--space-3, 0.75rem);
      }

      .system-item {
        display: flex;
        align-items: center;
        gap: var(--space-3, 0.75rem);
        padding: var(--space-4, 1rem);
        background: var(--admin-surface-subtle, rgba(255, 255, 255, 0.03));
        border-radius: var(--radius-md, 8px);
        border-left: 3px solid var(--system-color, var(--color-text-muted, #756A5E));
        transition: background var(--duration-fast, ${DURATION.FAST}ms) var(--ease-standard, ${EASING.STANDARD});
      }

      .system-item:hover {
        background: var(--admin-surface-hover, rgba(255, 255, 255, 0.05));
      }

      @media (prefers-reduced-motion: reduce) {
        .system-item {
          transition: none;
        }
      }

      .system-item--active {
        --system-color: var(--persona-primary, #4a6741);
      }

      .system-info {
        flex: 1;
      }

      .system-name {
        font-weight: 600;
        font-size: 0.9375rem;
      }

      .system-desc {
        font-size: 0.75rem;
        color: var(--color-text-secondary, #a89a8c);
      }

      .system-status {
        font-size: 0.625rem;
        font-weight: 600;
        padding: 0.125rem 0.5rem;
        border-radius: var(--radius-full, 9999px);
      }

      .system-status--active {
        background: var(--persona-primary, #4a6741);
        color: white;
      }

      .system-status--inactive {
        background: var(--admin-surface-active, rgba(255, 255, 255, 0.1));
        color: var(--color-text-secondary, #a89a8c);
      }

      .stages-chart {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 0.75rem);
      }

      .stage-item {
        display: flex;
        align-items: center;
        gap: var(--space-3, 0.75rem);
      }

      .stage-name {
        min-width: min(140px, 100%);
        font-size: 0.875rem;
        font-weight: 500;
      }

      .stage-bar-bg {
        flex: 1;
        height: 24px;
        background: var(--admin-surface-subtle, rgba(255, 255, 255, 0.05));
        border-radius: var(--radius-md, 8px);
        overflow: hidden;
      }

      .stage-bar-fill {
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        padding-right: var(--space-2, 0.5rem);
        border-radius: var(--radius-md, 8px);
        transition: width var(--duration-deliberate, ${DURATION.DELIBERATE}ms) var(--ease-standard, ${EASING.STANDARD});
      }

      @media (prefers-reduced-motion: reduce) {
        .stage-bar-fill {
          transition: none;
        }
      }

      .stage-percent {
        font-size: 0.75rem;
        font-weight: 600;
        color: white;
      }

      .events-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 0.5rem);
      }

      .event-item {
        display: flex;
        align-items: center;
        gap: var(--space-3, 0.75rem);
        padding: var(--space-3, 0.75rem);
        background: var(--admin-surface-subtle, rgba(255, 255, 255, 0.02));
        border-radius: var(--radius-md, 8px);
      }

      .event-icon {
        display: flex;
        align-items: center;
        color: var(--persona-primary, #4a6741);
      }

      .event-icon svg {
        width: 16px;
        height: 16px;
      }

      .event-text {
        flex: 1;
        font-size: 0.875rem;
      }

      .event-time {
        font-size: 0.75rem;
        color: var(--color-text-muted, #756A5E);
      }

      .events-count {
        font-size: 0.75rem;
        font-weight: 600;
        padding: 0.125rem 0.5rem;
        background: var(--persona-primary, #4a6741);
        color: white;
        border-radius: var(--radius-full, 9999px);
        margin-left: auto;
      }

      .no-events {
        text-align: center;
        padding: var(--space-6, 1.5rem);
        color: var(--color-text-secondary, #a89a8c);
      }

      .no-events-hint {
        font-size: 0.75rem;
        margin-top: var(--space-2, 0.5rem);
        color: var(--color-text-muted, #756A5E);
      }

      /* Relationship Warmth Section */
      .trust-warmth {
        background: linear-gradient(135deg, rgba(74, 103, 65, 0.1), rgba(196, 162, 101, 0.05));
        border: 1px solid rgba(74, 103, 65, 0.2);
      }

      .trust-warmth .admin-section-title {
        display: flex;
        align-items: center;
        gap: var(--space-2, 0.5rem);
      }

      .badge--new {
        background: var(--persona-primary, #4a6741);
        color: white;
        padding: 0.125rem 0.5rem;
        border-radius: var(--radius-full, 9999px);
        font-size: 0.625rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-left: auto;
      }

      .warmth-desc {
        color: var(--color-text-muted, #756A5E);
        font-size: 0.875rem;
        margin-bottom: var(--space-4, 1rem);
      }

      .warmth-visualization {
        display: flex;
        gap: var(--space-6, 1.5rem);
        margin-bottom: var(--space-4, 1rem);
      }

      @media (max-width: 900px) {
        .warmth-visualization {
          flex-direction: column;
        }
      }

      .warmth-stages {
        flex: 1;
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: var(--space-3, 0.75rem);
      }

      .warmth-stage {
        padding: var(--space-3, 0.75rem);
        background: rgba(0, 0, 0, 0.2);
        border-radius: var(--radius-md, 8px);
        text-align: center;
      }

      .warmth-stage-avatar {
        width: 50px;
        height: 50px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: bold;
        color: white;
        margin: 0 auto var(--space-2, 0.5rem);
        transition: transform 0.3s ease, opacity 0.3s ease;
      }

      .warmth-stage-info {
        display: flex;
        justify-content: center;
        align-items: baseline;
        gap: var(--space-2, 0.5rem);
        margin-bottom: var(--space-1, 0.25rem);
      }

      .warmth-stage-name {
        font-weight: 600;
        font-size: 0.85rem;
      }

      .warmth-stage-value {
        font-family: var(--font-mono, 'JetBrains Mono', monospace);
        font-size: 0.75rem;
        color: var(--persona-primary, #4a6741);
      }

      .warmth-stage-desc {
        font-size: 0.7rem;
        color: var(--color-text-muted, #756A5E);
        line-height: 1.3;
      }

      .warmth-stats {
        display: flex;
        gap: var(--space-4, 1rem);
        padding: var(--space-3, 0.75rem);
        background: rgba(0, 0, 0, 0.15);
        border-radius: var(--radius-md, 8px);
      }

      .warmth-stat {
        flex: 1;
        text-align: center;
      }

      .warmth-stat-label {
        font-size: 0.7rem;
        color: var(--color-text-muted, #756A5E);
        display: block;
        margin-bottom: var(--space-1, 0.25rem);
      }

      .warmth-stat-value {
        font-size: 1.25rem;
        font-weight: 700;
        font-family: var(--font-mono, 'JetBrains Mono', monospace);
        color: var(--persona-primary, #4a6741);
      }

      .trust-unavailable {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        padding: var(--space-4);
      }
    </style>
  `;
}

function renderTrustSystem(id: string, name: string, desc: string, active: boolean): string {
  return `
    <div class="system-item ${active ? 'system-item--active' : ''}" data-system="${id}">
      <div class="system-info">
        <div class="system-name">${name}</div>
        <div class="system-desc">${desc}</div>
      </div>
      <span class="system-status ${active ? 'system-status--active' : 'system-status--inactive'}">
        ${active ? 'ACTIVE' : 'INACTIVE'}
      </span>
    </div>
  `;
}

function renderStageBar(name: string, percent: number, color: string): string {
  return `
    <div class="stage-item">
      <span class="stage-name">${name}</span>
      <div class="stage-bar-bg">
        <div class="stage-bar-fill" style="width: ${percent}%; background: ${color};">
          <span class="stage-percent">${percent}%</span>
        </div>
      </div>
    </div>
  `;
}

function renderTrustEvent(icon: string, text: string, time: string): string {
  return `
    <div class="event-item">
      <span class="event-icon">${iconSm(icon)}</span>
      <span class="event-text">${text}</span>
      <span class="event-time">${time}</span>
    </div>
  `;
}

async function fetchTrustMetrics(): Promise<TrustMetrics | Unavailable> {
  const headers = await getAdminHeadersAsync();
  const data = await loadJson<Partial<TrustMetrics>>(
    fetch('/api/trust/analytics/metrics', { headers }),
    'trust metrics'
  );
  if (isUnavailable(data)) return data;

  return {
    totalProfiles: data.totalProfiles ?? 0,
    avgTrustScore: data.avgTrustScore ?? 0,
    activeRelationships: data.activeRelationships ?? 0,
    milestonesReached: data.milestonesReached ?? 0,
  };
}

async function fetchTrustEvents(): Promise<TrustEvent[] | Unavailable> {
  const headers = await getAdminHeadersAsync();
  const data = await loadJson<{ activity?: TrustEvent[] }>(
    fetch('/api/v1/admin/dashboard/activity/trust', { headers }),
    'trust events'
  );
  if (isUnavailable(data)) return data;
  return data.activity ?? [];
}

interface StageData {
  stage: string;
  name: string;
  count: number;
  percent: number;
}

async function fetchStageDistribution(): Promise<StageData[] | Unavailable> {
  const headers = await getAdminHeadersAsync();
  const data = await loadJson<{ stages?: StageData[] }>(
    fetch('/api/trust/analytics/stages', { headers }),
    'stage distribution'
  );
  if (isUnavailable(data)) return data;
  return data.stages ?? [];
}

interface TrustSystem {
  id: string;
  name: string;
  description: string;
  active: boolean;
  lastEvent?: string;
}

interface WarmthStats {
  avgWarmth: number;
  usersAtMaxWarmth: number;
  warmthIncreasesToday: number;
}

async function fetchTrustSystems(): Promise<TrustSystem[] | Unavailable> {
  const headers = await getAdminHeadersAsync();
  const data = await loadJson<{ systems?: TrustSystem[] }>(
    fetch('/api/trust/analytics/systems', { headers }),
    'trust systems'
  );
  if (isUnavailable(data)) return data;
  return data.systems ?? [];
}

function getStageColor(stage: string): string {
  const colors: Record<string, string> = {
    new: 'var(--color-text-secondary, #a89a8c)',
    building: 'var(--persona-jack, #9a7b5a)',
    established: 'var(--persona-primary, #4a6741)',
    deep: 'var(--persona-peter, #3a6b73)',
    flourishing: 'var(--color-accent, #C4A265)',
  };
  return colors[stage] ?? 'var(--color-text-secondary, #a89a8c)';
}

async function fetchWarmthStats(): Promise<WarmthStats | Unavailable> {
  const headers = await getAdminHeadersAsync();
  return loadJson<WarmthStats>(
    fetch('/api/trust/analytics/warmth', { headers }),
    'warmth stats'
  );
}

function renderNoEvents(): string {
  return `
    <div class="no-events">
      <p>No recent trust events</p>
      <p class="no-events-hint">Events will appear here as trust milestones are reached</p>
    </div>
  `;
}

function renderWarmthStage(name: string, warmth: number, desc: string): string {
  const hue = 120 - warmth * 75; // Green to warm gold
  const saturation = 20 + warmth * 20;
  const lightness = 33 + warmth * 12;
  const glowOpacity = 0.3 + warmth * 0.4;
  
  return `
    <div class="warmth-stage">
      <div class="warmth-stage-avatar" style="
        background: linear-gradient(180deg, hsl(${hue}, ${saturation}%, ${lightness}%), hsl(${hue}, ${saturation + 2}%, ${lightness - 5}%));
        box-shadow: 0 0 ${15 + warmth * 15}px hsla(${hue}, ${saturation}%, ${lightness}%, ${glowOpacity});
      ">F</div>
      <div class="warmth-stage-info">
        <div class="warmth-stage-name">${name}</div>
        <div class="warmth-stage-value">${warmth.toFixed(1)}</div>
      </div>
      <div class="warmth-stage-desc">${desc}</div>
    </div>
  `;
}

export default { render };
