/**
 * Core teaser preview HTML templates (wellbeing, patterns, trust, life context, team).
 *
 * @module teaser-preview/content-core
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { contentIcon } from '../icons/content-icons.js';
import { TEASER_ICONS, type TeaserContent } from './types.js';

type CoreTeaserType =
  | 'wellbeing'
  | 'patterns'
  | 'trust_insights'
  | 'life_context'
  | 'team_insights';

function getWellbeingAndPatterns(): Pick<Record<CoreTeaserType, TeaserContent>, 'wellbeing' | 'patterns'> {
  return {
    wellbeing: {
      title: t('teaserPreview.wellbeing.title'),
      message: t('teaserPreview.wellbeing.message'),
      daysRequired: 7,
      previewHtml: `
      <div class="teaser-wellbeing">
        <div class="teaser-score-card">
          <div class="teaser-score-ring">
            <svg viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="40" fill="none" stroke="var(--color-border)" stroke-width="8"/>
              <circle cx="50" cy="50" r="40" fill="none" stroke="var(--persona-primary)" stroke-width="8" 
                      stroke-dasharray="220" stroke-dashoffset="55" stroke-linecap="round"/>
            </svg>
            <span class="teaser-score-value">7.5</span>
          </div>
          <span class="teaser-score-label">${t('teaserPreview.wellbeing.score')}</span>
        </div>
        <div class="teaser-metrics">
          <div class="teaser-metric">
            <span class="teaser-metric-icon" aria-hidden="true">${contentIcon('dumbbell', 16)}</span>
            <span class="teaser-metric-label">${t('wellbeing.energy')}</span>
            <div class="teaser-metric-bar"><div class="teaser-metric-fill" style="width: 72%"></div></div>
          </div>
          <div class="teaser-metric">
            <span class="teaser-metric-icon" aria-hidden="true">${contentIcon('smile', 16)}</span>
            <span class="teaser-metric-label">${t('wellbeing.mood')}</span>
            <div class="teaser-metric-bar"><div class="teaser-metric-fill" style="width: 85%"></div></div>
          </div>
          <div class="teaser-metric">
            <span class="teaser-metric-icon" aria-hidden="true">${contentIcon('lotus', 16)}</span>
            <span class="teaser-metric-label">${t('accessibility.calm')}</span>
            <div class="teaser-metric-bar"><div class="teaser-metric-fill" style="width: 68%"></div></div>
          </div>
        </div>
        <div class="teaser-trend">
          <svg viewBox="0 0 200 60" class="teaser-trend-chart">
            <path d="M0,45 Q25,50 50,35 T100,30 T150,20 T200,25" fill="none" 
                  stroke="var(--persona-primary)" stroke-width="2" opacity="0.8"/>
            <path d="M0,45 Q25,50 50,35 T100,30 T150,20 T200,25 L200,60 L0,60 Z" 
                  fill="var(--persona-tint)" opacity="0.3"/>
          </svg>
          <span class="teaser-trend-label">${t('teaserPreview.wellbeing.trend')}</span>
        </div>
      </div>
    `,
    },

    patterns: {
      title: t('teaserPreview.patterns.title'),
      message: t('teaserPreview.patterns.message'),
      daysRequired: 14,
      previewHtml: `
      <div class="teaser-patterns">
        <div class="teaser-pattern-card">
          <span class="teaser-pattern-type">${t('accessibility.emotional')}</span>
          <p class="teaser-pattern-insight">${t('teaserPreview.patterns.insightAnxious')}</p>
          <span class="teaser-pattern-frequency">${tp('teaserPreview.patterns.observed', 8)}</span>
        </div>
        <div class="teaser-pattern-card">
          <span class="teaser-pattern-type">${t('teaserPreview.patterns.behavioral')}</span>
          <p class="teaser-pattern-insight">${t('teaserPreview.patterns.insightRoutine')}</p>
          <span class="teaser-pattern-frequency">${tp('teaserPreview.patterns.observed', 5)}</span>
        </div>
        <div class="teaser-pattern-card teaser-pattern-card--faded">
          <span class="teaser-pattern-type">${t('accessibility.success')}</span>
          <p class="teaser-pattern-insight">${t('teaserPreview.patterns.insightReading')}</p>
          <span class="teaser-pattern-frequency">${tp('teaserPreview.patterns.observed', 3)}</span>
        </div>
      </div>
    `,
    },
  };
}

function getTrustLifeAndTeam(): Pick<
  Record<CoreTeaserType, TeaserContent>,
  'trust_insights' | 'life_context' | 'team_insights'
> {
  return {
    trust_insights: {
      title: t('teaserPreview.trust.title'),
      message: t('teaserPreview.trust.message'),
      daysRequired: 7,
      previewHtml: `
      <div class="teaser-trust">
        <div class="teaser-trust-stats">
          <div class="teaser-trust-stat">
            <span class="teaser-trust-stat-value">12</span>
            <span class="teaser-trust-stat-label">${t('teaserPreview.trust.growthMoments')}</span>
          </div>
          <div class="teaser-trust-stat">
            <span class="teaser-trust-stat-value">8</span>
            <span class="teaser-trust-stat-label">${t('teaserPreview.trust.winsCelebrated')}</span>
          </div>
          <div class="teaser-trust-stat">
            <span class="teaser-trust-stat-value">5</span>
            <span class="teaser-trust-stat-label">${t('teaserPreview.trust.boundariesHonored')}</span>
          </div>
        </div>
        <div class="teaser-trust-growth">
          <span class="teaser-trust-growth-title">${t('teaserPreview.trust.howYouveGrown')}</span>
          <div class="teaser-trust-tags">
            <span class="teaser-trust-tag">${t('teaserPreview.trust.tagEmotions')}</span>
            <span class="teaser-trust-tag">${t('teaserPreview.trust.tagBoundaries')}</span>
            <span class="teaser-trust-tag">${t('teaserPreview.trust.tagHelp')}</span>
          </div>
        </div>
      </div>
    `,
    },

    life_context: {
      title: t('teaserPreview.life.title'),
      message: t('teaserPreview.life.message'),
      daysRequired: 14,
      previewHtml: `
      <div class="teaser-life">
        <div class="teaser-life-domains">
          <div class="teaser-life-domain">
            <span class="teaser-life-domain-icon" aria-hidden="true">${contentIcon('briefcase', 20)}</span>
            <span class="teaser-life-domain-name">${t('yourPeople.groups.work')}</span>
            <div class="teaser-life-domain-level" style="--level: 65%">
              <div class="teaser-life-domain-fill"></div>
            </div>
            <span class="teaser-life-domain-status">${t('teaserPreview.life.moderateStress')}</span>
          </div>
          <div class="teaser-life-domain">
            <span class="teaser-life-domain-icon" aria-hidden="true">${contentIcon('heart', 20)}</span>
            <span class="teaser-life-domain-name">${t('lifeContext.domains.relationships')}</span>
            <div class="teaser-life-domain-level" style="--level: 82%">
              <div class="teaser-life-domain-fill"></div>
            </div>
            <span class="teaser-life-domain-status">${t('teaserPreview.life.feelingConnected')}</span>
          </div>
          <div class="teaser-life-domain">
            <span class="teaser-life-domain-icon" aria-hidden="true">${contentIcon('footprints', 20)}</span>
            <span class="teaser-life-domain-name">${t('trustDashboard.health')}</span>
            <div class="teaser-life-domain-level" style="--level: 70%">
              <div class="teaser-life-domain-fill"></div>
            </div>
            <span class="teaser-life-domain-status">${t('teaserPreview.life.roomToGrow')}</span>
          </div>
        </div>
        <div class="teaser-life-insight">
          <span class="teaser-life-insight-icon">${TEASER_ICONS.sparkle}</span>
          <p>${t('teaserPreview.life.insight')}</p>
        </div>
      </div>
    `,
    },

    team_insights: {
      title: t('teaserPreview.team.title'),
      message: t('teaserPreview.team.message'),
      daysRequired: 14,
      previewHtml: `
      <div class="teaser-team-insights">
        <div class="teaser-team-insight">
          <div class="teaser-team-avatar teaser-team-avatar--maya"></div>
          <div class="teaser-team-insight-content">
            <span class="teaser-team-name">${t('team.members.maya.name')}</span>
            <p>${t('teaserPreview.team.insightMaya')}</p>
          </div>
        </div>
        <div class="teaser-team-insight">
          <div class="teaser-team-avatar teaser-team-avatar--peter"></div>
          <div class="teaser-team-insight-content">
            <span class="teaser-team-name">${t('team.members.peter.name')}</span>
            <p>${t('teaserPreview.team.insightPeter')}</p>
          </div>
        </div>
        <div class="teaser-team-insight teaser-team-insight--faded">
          <div class="teaser-team-avatar teaser-team-avatar--nayan"></div>
          <div class="teaser-team-insight-content">
            <span class="teaser-team-name">${t('team.members.nayan.name')}</span>
            <p>${t('teaserPreview.team.insightNayan')}</p>
          </div>
        </div>
      </div>
    `,
    },
  };
}

export function getCoreTeaserContent(): Record<CoreTeaserType, TeaserContent> {
  return {
    ...getWellbeingAndPatterns(),
    ...getTrustLifeAndTeam(),
  };
}
