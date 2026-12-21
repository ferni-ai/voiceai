/**
 * Creative You Dashboard View Builders
 *
 * Pure HTML template builders for the dashboard shell, loading skeletons,
 * error state, daily video/podcast picks, Creative DNA card, and learning tracks.
 *
 * @module creative-you-dashboard/dashboard-views
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { formatDuration, ICONS, MOOD_COLORS, MOOD_LABEL_KEYS } from './constants.js';
import type {
  CreativeDNA,
  CreativeYouCssTokens,
  LearningTrack,
  PodcastRecommendation,
  VideoRecommendation,
} from './types.js';

export function buildLoadingSectionsHtml(): string {
  return `
      <section class="dashboard-section daily-picks">
        <h3>${ICONS.lightbulb} ${t('creativeYou.todaysPicks')}</h3>
        <div class="picks-grid">
          <div class="pick-card video-pick" data-loading="true">
            <div class="pick-loading">${t('creativeYou.loadingPicks')}</div>
          </div>
          <div class="pick-card podcast-pick" data-loading="true">
            <div class="pick-loading">${t('creativeYou.loadingPicks')}</div>
          </div>
        </div>
      </section>
      <section class="dashboard-section creative-dna-section">
        <h3>${ICONS.brain} ${t('creativeYou.yourDNA')}</h3>
        <div class="dna-card" data-loading="true">
          <div class="pick-loading">${t('creativeYou.loadingProfile')}</div>
        </div>
      </section>
      <section class="dashboard-section learning-tracks-section">
        <h3>${ICONS.book} ${t('creativeYou.learningTracks')}</h3>
        <div class="tracks-list" data-loading="true">
          <div class="pick-loading">${t('creativeYou.loadingTracks')}</div>
        </div>
      </section>
    `;
}

export function buildDashboardShellHtml(): string {
  return `
      <div class="creative-dashboard-backdrop"></div>
      <div class="creative-dashboard-content">
        <header class="creative-dashboard-header">
          <div class="header-left">
            <span class="eyebrow">${t('creativeYou.eyebrow')}</span>
            <h2>${t('creativeYou.title')}</h2>
            <p class="welcome-message">${t('creativeYou.welcome')}</p>
          </div>
          <button class="close-btn" aria-label="${t('common.close')}">
            ${ICONS.close}
          </button>
        </header>

        <div class="creative-dashboard-body">${buildLoadingSectionsHtml()}</div>
      </div>
    `;
}

export function buildLoadErrorHtml(tokens: CreativeYouCssTokens): string {
  return `
      <div class="creative-dashboard-error" style="text-align: center; padding: var(--space-8, 32px); color: ${tokens.mutedFallback};">
        ${t('creativeYou.loadError')} <button type="button" style="color: var(--color-ferni-on-surface); background: none; border: none; cursor: pointer; text-decoration: underline;">${t('creativeYou.tryAgain')}</button>
      </div>
    `;
}

export function buildVideoPickHtml(dailyVideo: VideoRecommendation | null): string {
  if (!dailyVideo) {
    return `
        <div class="empty-pick">
          <div class="empty-icon">${ICONS.video}</div>
          <p>${t('creativeYou.noPicks')}</p>
        </div>
      `;
  }

  const video = dailyVideo.video;
  const moodColor = MOOD_COLORS[dailyVideo.mood] ?? MOOD_COLORS.learn;
  const superhumanTouch = dailyVideo.superhumanTouch;

  return `
      <div class="pick-type" style="background: ${moodColor}">
        ${ICONS.video} ${t('creativeYou.video')}
      </div>
      <div class="pick-thumbnail" style="background-image: url('${video.thumbnailUrl}')">
        <div class="play-overlay">
          ${ICONS.play}
        </div>
        <span class="duration">${formatDuration(video.durationSeconds)}</span>
      </div>
      <div class="pick-info">
        <h4>${video.title}</h4>
        <p class="channel">${video.channelTitle}</p>
        <p class="reason">${dailyVideo.reason}</p>
        ${superhumanTouch ? `<p class="ferni-remembers"><span class="memory-icon">${ICONS.brain}</span> ${superhumanTouch}</p>` : ''}
        <span class="mood-badge" style="background: ${moodColor}">${t(MOOD_LABEL_KEYS[dailyVideo.mood])}</span>
      </div>
    `;
}

export function buildPodcastPickHtml(dailyPodcast: PodcastRecommendation | null): string {
  if (!dailyPodcast) {
    return `
        <div class="empty-pick">
          <div class="empty-icon">${ICONS.headphones}</div>
          <p>${t('creativeYou.noPicks')}</p>
        </div>
      `;
  }

  const episode = dailyPodcast.episode;
  const moodColor = MOOD_COLORS[dailyPodcast.mood] ?? MOOD_COLORS.learn;
  const superhumanTouch = dailyPodcast.superhumanTouch;

  return `
      <div class="pick-type" style="background: ${moodColor}">
        ${ICONS.headphones} ${t('creativeYou.podcast')}
      </div>
      <div class="pick-icon-container" style="background: ${moodColor}20">
        ${ICONS.headphones}
      </div>
      <div class="pick-info">
        <h4>${episode.title}</h4>
        <p class="channel">${episode.podcastTitle}</p>
        <p class="reason">${dailyPodcast.reason}</p>
        ${superhumanTouch ? `<p class="ferni-remembers"><span class="memory-icon">${ICONS.brain}</span> ${superhumanTouch}</p>` : ''}
        <div class="pick-meta">
          <span class="duration">${dailyPodcast.estimatedListenTime}</span>
          <span class="mood-badge" style="background: ${moodColor}">${t(MOOD_LABEL_KEYS[dailyPodcast.mood])}</span>
        </div>
      </div>
    `;
}

export function buildCreativeDnaHtml(creativeDNA: CreativeDNA | null): string {
  if (!creativeDNA) {
    return `
        <div class="empty-dna">
          <div class="empty-icon">${ICONS.brain}</div>
          <p>${t('creativeYou.noProfile')}</p>
        </div>
      `;
  }

  const topTopics = creativeDNA.topTopics.slice(0, 4);
  const maxScore = Math.max(...topTopics.map((topic) => topic.score), 1);

  return `
      <div class="dna-header">${
        creativeDNA.personalityLabel
          ? `<div class="dna-personality">
          <span class="personality-label">${creativeDNA.personalityLabel}</span>
          <p class="personality-desc">${creativeDNA.personalityDescription ?? ''}</p>
        </div>
        <button class="share-dna-btn" aria-label="${t('common.share')}">${ICONS.share}</button>`
          : `<p class="personality-desc">${t('creativeYou.noProfile')}</p>`
      }</div>

      <div class="dna-stats">
        <div class="stat">
          <span class="stat-value">${creativeDNA.totalVideosWatched}</span>
          <span class="stat-label">${t('creativeYou.videos')}</span>
        </div>
        <div class="stat">
          <span class="stat-value">${creativeDNA.totalPodcastsListened}</span>
          <span class="stat-label">${t('creativeYou.podcasts')}</span>
        </div>
        <div class="stat">
          <span class="stat-value">${creativeDNA.totalInsightsSaved}</span>
          <span class="stat-label">${t('creativeYou.insights')}</span>
        </div>
        ${creativeDNA.learningStyle ? `<div class="stat"><span class="stat-value">${creativeDNA.learningStyle}</span><span class="stat-label">${t('creativeYou.style')}</span></div>` : ''}
      </div>

      ${
        topTopics.length > 0
          ? `
      <div class="dna-interests">
        <h5>${t('creativeYou.topInterests')}</h5>
        <div class="interest-bars">
          ${topTopics
            .map(
              (topic) => `
            <div class="interest-bar">
              <span class="interest-name">${topic.topic}</span>
              <div class="bar-container">
                <div class="bar-fill" style="width: ${(topic.score / maxScore) * 100}%"></div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
      `
          : ''
      }
    `;
}

export function buildLearningTracksHtml(tracks: LearningTrack[]): string {
  if (tracks.length === 0) {
    return `<p class="empty-state">${t('creativeYou.noTracks')}</p>`;
  }

  return tracks
    .map(
      (track) => `
        <div class="track-card" data-track-id="${track.id}">
          <div class="track-info">
            <h4>${track.title}</h4>
            <p>${track.description}</p>
            <div class="track-meta">
              <span>${tp('creativeYou.episodeCount', track.episodes.length)}</span>
              <span>•</span>
              <span>${t('creativeYou.totalHours', { hours: Math.round(track.totalDuration / 60) })}</span>
            </div>
          </div>
          <button class="start-track-btn">${t('creativeYou.start')}</button>
        </div>
      `
    )
    .join('');
}
