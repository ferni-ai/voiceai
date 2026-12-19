/**
 * Learning Track Detail Modal
 *
 * Renders the learning track episode list modal, injects #track-detail-styles,
 * and wires episode playback callbacks back to the dashboard.
 *
 * @module creative-you-dashboard/track-modal
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { createLogger } from '../../utils/logger.js';
import { getTrackDetailStyles } from './styles-track.js';
import type { CreativeYouCssTokens, LearningTrack } from './types.js';

const log = createLogger('CreativeYouDashboard');

function formatEpisodeSubtitle(ep: LearningTrack['episodes'][number]): string {
  const title = ep.podcastTitle ?? t('creativeYou.episode');
  return ep.duration
    ? t('creativeYou.episodeMeta', { title, minutes: Math.round(ep.duration / 60) })
    : title;
}

function buildTrackModalHtml(track: LearningTrack): string {
  return `
      <div class="track-detail-backdrop"></div>
      <div class="track-detail-content">
        <header>
          <div>
            <span class="eyebrow">${tp('creativeYou.trackSummary', track.episodes.length, { hours: Math.round(track.totalDuration / 60) })}</span>
            <h2>${track.title}</h2>
            <p class="track-desc">${track.description}</p>
          </div>
          <button class="close-track-btn" aria-label="${t('accessibility.close')}">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </header>
        <div class="track-episodes">
          ${track.episodes
            .map(
              (ep, i) => `
            <div class="track-episode" data-episode-id="${ep.id}">
              <div class="episode-number">${i + 1}</div>
              <div class="episode-info">
                <h4>${ep.title}</h4>
                <p>${formatEpisodeSubtitle(ep)}</p>
              </div>
              <button class="play-episode-btn" aria-label="${t('accessibility.playEpisode')}">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
              </button>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="track-cta">
          <button aria-label="${t('accessibility.startWithEpisode1')}" class="start-first-btn">${t('accessibility.startWithEpisode1')}</button>
        </div>
      </div>
    `;
}

function ensureTrackDetailStyles(tokens: CreativeYouCssTokens): void {
  if (document.getElementById('track-detail-styles')) return;
  const styles = document.createElement('style');
  styles.id = 'track-detail-styles';
  styles.textContent = getTrackDetailStyles(tokens);
  document.head.appendChild(styles);
}

function bindAndAnimateTrackModal(
  modal: HTMLElement,
  track: LearningTrack,
  onOpenPodcast: (episodeId: string) => void
): void {
  requestAnimationFrame(() => {
    modal.style.opacity = '0';
    void modal.offsetHeight; // Force reflow
    modal.style.transition = 'opacity 200ms ease';
    modal.style.opacity = '1';
  });

  const closeModal = () => {
    modal.style.opacity = '0';
    setTimeout(() => modal.remove(), 200);
  };

  modal.querySelector('.close-track-btn')?.addEventListener('click', closeModal);
  modal.querySelector('.track-detail-backdrop')?.addEventListener('click', closeModal);

  modal.querySelectorAll('.play-episode-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const episodeEl = (e.currentTarget as HTMLElement).closest('.track-episode');
      const episodeId = episodeEl?.getAttribute('data-episode-id');
      if (episodeId) {
        closeModal();
        onOpenPodcast(episodeId);
      }
    });
  });

  modal.querySelector('.start-first-btn')?.addEventListener('click', () => {
    closeModal();
    if (track.episodes[0]) {
      onOpenPodcast(track.episodes[0].id);
    }
  });
}

export function openTrackModal(
  track: LearningTrack,
  tokens: CreativeYouCssTokens,
  onOpenPodcast: (episodeId: string) => void
): void {
  log.debug('Starting track:', track.id);

  const modal = document.createElement('div');
  modal.className = 'track-detail-modal';
  modal.innerHTML = buildTrackModalHtml(track);

  ensureTrackDetailStyles(tokens);
  document.body.appendChild(modal);
  bindAndAnimateTrackModal(modal, track, onOpenPodcast);
}
