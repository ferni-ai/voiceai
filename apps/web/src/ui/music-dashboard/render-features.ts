/**
 * Music Dashboard Feature Section Renderers
 *
 * Music sources (full & compact), daily challenge, time machine,
 * social stats, and shareable cards.
 *
 * @module music-dashboard/render-features
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { ICONS } from './icons.js';
import type { MusicalYouProfile } from './types.js';

const CHALLENGE_TYPE_KEYS: Record<string, string> = {
  'speed-round': 'musicDashboard.challengeTypes.speedRound',
  'theme-day': 'musicDashboard.challengeTypes.themeDay',
  wildcard: 'musicDashboard.challengeTypes.wildcard',
  throwback: 'musicDashboard.challengeTypes.throwback',
  'mood-match': 'musicDashboard.challengeTypes.moodMatch',
  'social-challenge': 'musicDashboard.challengeTypes.socialChallenge',
  reflection: 'musicDashboard.challengeTypes.reflection',
};

/** Compact version of music sources for the empty state */
export function renderMusicSourcesCompactView(profileData: MusicalYouProfile | null): string {
  const sources = profileData?.musicSources;
  const gamesPlayed = sources?.games?.gamesPlayed ?? 0;

  const appleMusicStatus = sources?.appleMusic?.connected
    ? `<span class="music-sources__status music-sources__status--connected">${ICONS.check} ${t('common.connected')}</span>`
    : `<button class="music-sources__connect-btn" data-action="connect-apple-music">${ICONS.link} ${t('common.connect')}</button>`;

  return `
      <section class="music-sources music-sources--compact">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.link}</span>
          ${t('musicDashboard.connect.title')}
        </h3>
        <p class="music-sources__intro">
          ${t('musicDashboard.connect.description')}
        </p>

        <div class="music-sources__grid">
          <div class="music-sources__item music-sources__item--games">
            <span class="music-sources__icon">${ICONS.gamepad}</span>
            <div class="music-sources__info">
              <span class="music-sources__name">${t('musicDashboard.connect.games')}</span>
              <span class="music-sources__detail">${tp('musicDashboard.sources.plays', gamesPlayed)}</span>
            </div>
            <span class="music-sources__status">${ICONS.check}</span>
          </div>

          <div class="music-sources__item music-sources__item--apple ${sources?.appleMusic?.connected ? 'music-sources__item--connected' : ''}">
            <span class="music-sources__icon music-sources__icon--apple">${ICONS.apple}</span>
            <div class="music-sources__info">
              <span class="music-sources__name">Apple Music</span>
              <span class="music-sources__detail">${sources?.appleMusic?.connected ? t('musicDashboard.sources.librarySynced') : t('musicDashboard.sources.useYourLibrary')}</span>
            </div>
            ${appleMusicStatus}
          </div>
        </div>
      </section>
    `;
}

export function renderMusicSourcesView(profileData: MusicalYouProfile | null): string {
  const sources = profileData?.musicSources;
  const gamesPlayed = sources?.games?.gamesPlayed ?? 0;

  const appleMusicStatus = sources?.appleMusic?.connected
    ? `<span class="music-sources__status music-sources__status--connected">${ICONS.check} ${tp('musicDashboard.sources.tracks', sources.appleMusic.trackCount ?? 0)}</span>`
    : `<button class="music-sources__connect-btn" data-action="connect-apple-music">${ICONS.link} ${t('common.connect')}</button>`;

  return `
      <section class="music-dashboard__section music-sources">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.music}</span>
          ${t('musicDashboard.sources.title')}
        </h3>
        
        <div class="music-sources__grid">
          <div class="music-sources__item music-sources__item--games">
            <span class="music-sources__icon">${ICONS.gamepad}</span>
            <div class="music-sources__info">
              <span class="music-sources__name">${t('musicDashboard.connect.games')}</span>
              <span class="music-sources__detail">${tp('musicDashboard.sources.plays', gamesPlayed)}</span>
            </div>
            <span class="music-sources__status music-sources__status--connected">${ICONS.check}</span>
          </div>
          
          <div class="music-sources__item music-sources__item--apple ${sources?.appleMusic?.connected ? 'music-sources__item--connected' : ''}">
            <span class="music-sources__icon music-sources__icon--apple">${ICONS.apple}</span>
            <div class="music-sources__info">
              <span class="music-sources__name">Apple Music</span>
              <span class="music-sources__detail">${sources?.appleMusic?.connected ? t('musicDashboard.sources.librarySynced') : t('connections.status.notConnected')}</span>
            </div>
            ${appleMusicStatus}
          </div>
        </div>
      </section>
    `;
}

export function renderDailyChallengeView(profileData: MusicalYouProfile | null): string {
  if (!profileData?.dailyChallenge) return '';

  const challenge = profileData.dailyChallenge;
  const stats = profileData.challengeStats;
  const typeKey = CHALLENGE_TYPE_KEYS[challenge.type];

  return `
      <section class="music-dashboard__section music-dashboard__daily-challenge">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.calendar}</span>
          ${t('musicDashboard.dailyChallenge.title')}
        </h3>
        <div class="music-dashboard__challenge-card">
          <div class="music-dashboard__challenge-header">
            <span class="music-dashboard__challenge-type">${typeKey ? t(typeKey) : challenge.type.replace('-', ' ')}</span>
            <span class="music-dashboard__challenge-xp">${t('musicDashboard.dailyChallenge.xpReward', { xp: challenge.xpReward })}</span>
          </div>
          <h4 class="music-dashboard__challenge-title">${challenge.title}</h4>
          <p class="music-dashboard__challenge-desc">${challenge.description}</p>
          <button class="music-dashboard__challenge-btn" data-challenge-id="${challenge.id}">
            ${ICONS.play} ${t('musicDashboard.dailyChallenge.start')}
          </button>
        </div>
        ${
          stats.currentStreak > 0
            ? `
          <div class="music-dashboard__streak-badge">
            ${ICONS.flame} ${tp('musicDashboard.dailyChallenge.dayStreak', stats.currentStreak)}
          </div>
        `
            : ''
        }
      </section>
    `;
}

export function renderTimeMachine(profileData: MusicalYouProfile | null): string {
  if (!profileData?.timeMachine || profileData.timeMachine.length === 0) return '';

  const entries = profileData.timeMachine.slice(0, 6);

  const entriesHtml = entries
    .map(
      (entry) => `
      <div class="music-dashboard__time-entry ${entry.milestone ? 'music-dashboard__time-entry--mastered' : ''}">
        <div class="music-dashboard__time-category">
          <span class="music-dashboard__time-icon">${entry.type === 'genre' ? ICONS.music : ICONS.clock}</span>
          <span class="music-dashboard__time-name">${entry.displayName}</span>
        </div>
        <div class="music-dashboard__time-bar">
          <div class="music-dashboard__time-fill" style="width: ${entry.currentAffinity}%"></div>
        </div>
        ${entry.milestone ? `<span class="music-dashboard__time-badge">${entry.milestone}</span>` : ''}
      </div>
    `
    )
    .join('');

  return `
      <section class="music-dashboard__section music-dashboard__time-machine">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.clock}</span>
          ${t('musicDashboard.timeMachine.title')}
        </h3>
        <p class="music-dashboard__time-intro">${t('musicDashboard.timeMachine.intro')}</p>
        <div class="music-dashboard__time-entries">${entriesHtml}</div>
      </section>
    `;
}

export function renderSocialStats(profileData: MusicalYouProfile | null): string {
  if (!profileData?.socialStats) return '';

  const stats = profileData.socialStats;
  const rank = profileData.leaderboardRank;

  // Don't show if no social activity
  if (stats.challengesSent === 0 && stats.challengesReceived === 0 && !rank) return '';

  return `
      <section class="music-dashboard__section music-dashboard__social">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.users}</span>
          ${t('musicDashboard.socialStats.title')}
        </h3>
        <div class="music-dashboard__social-grid">
          ${
            rank
              ? `
            <div class="music-dashboard__social-stat music-dashboard__social-stat--rank">
              <span class="music-dashboard__social-value">#${rank.rank}</span>
              <span class="music-dashboard__social-label">${t('musicDashboard.socialStats.leaderboard')}</span>
              ${
                rank.change !== 0
                  ? `
                <span class="music-dashboard__social-change ${rank.change > 0 ? 'up' : 'down'}">
                  ${rank.change > 0 ? '↑' : '↓'} ${Math.abs(rank.change)}
                </span>
              `
                  : ''
              }
            </div>
          `
              : ''
          }
          <div class="music-dashboard__social-stat">
            <span class="music-dashboard__social-value">${stats.challengesWon}</span>
            <span class="music-dashboard__social-label">${t('musicDashboard.socialStats.challengesWon')}</span>
          </div>
          <div class="music-dashboard__social-stat">
            <span class="music-dashboard__social-value">${stats.challengesSent}</span>
            <span class="music-dashboard__social-label">${t('musicDashboard.socialStats.sent')}</span>
          </div>
          <div class="music-dashboard__social-stat">
            <span class="music-dashboard__social-value">${stats.challengesReceived}</span>
            <span class="music-dashboard__social-label">${t('musicDashboard.socialStats.received')}</span>
          </div>
        </div>
        <button class="music-dashboard__leaderboard-btn">
          ${ICONS.trophy} ${t('musicDashboard.socialStats.viewLeaderboard')}
        </button>
      </section>
    `;
}

export function renderShareableCards(): string {
  return `
      <section class="music-dashboard__section music-dashboard__share">
        <h3 class="music-dashboard__section-title">
          <span class="music-dashboard__section-icon">${ICONS.share}</span>
          ${t('musicDashboard.share.title')}
        </h3>
        <p class="music-dashboard__share-intro">${t('musicDashboard.share.description')}</p>
        <div class="music-dashboard__share-buttons" role="button" tabindex="0">
          <button class="music-dashboard__share-btn" data-card-type="musical-dna">
            ${ICONS.sparkles} ${t('accessibility.musicalDnaCard')}
          </button>
          <button class="music-dashboard__share-btn" data-card-type="desert-island">
            ${ICONS.heart} ${t('accessibility.desertIslandCard')}
          </button>
        </div>
      </section>
    `;
}
