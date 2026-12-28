/**
 * Episode Detail Modal
 *
 * Fetches a podcast episode's details, injects #episode-detail-styles,
 * and presents the episode modal with listening links and discussion prompts.
 *
 * @module creative-you-dashboard/episode-modal
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { createLogger } from '../../utils/logger.js';
import { fetchEpisodeDetail } from './api.js';
import { ICONS } from './constants.js';
import { getEpisodeDetailStyles } from './styles-episode.js';
import type { CreativeYouCssTokens, EpisodeDetail } from './types.js';

const log = createLogger('CreativeYouDashboard');

function buildEpisodeModalHtml(episode: EpisodeDetail, discussionPrompts?: string[]): string {
  const searchQuery = encodeURIComponent(episode.podcastTitle + ' ' + episode.title);
  const googleQuery = encodeURIComponent(episode.podcastTitle + ' ' + episode.title + ' podcast');

  return `
        <div class="episode-detail-backdrop"></div>
        <div class="episode-detail-content">
          <header>
            <button class="close-episode-btn" aria-label="${t('accessibility.close')}">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </header>
          <div class="episode-hero">
            <div class="podcast-icon">${ICONS.headphones}</div>
            <span class="podcast-name">${episode.podcastTitle}</span>
          </div>
          <div class="episode-body">
            <h2>${episode.title}</h2>
            <p class="episode-duration">${tp('creativeYou.minutes', Math.round(episode.duration / 60))}</p>
            <p class="episode-summary">${episode.summary ?? episode.description ?? ''}</p>
            ${
              discussionPrompts && discussionPrompts.length > 0
                ? `
              <div class="discussion-prompts">
                <h4>${t('creativeYou.afterYouListen')}</h4>
                <ul>
                  ${discussionPrompts.map((p: string) => `<li>${p}</li>`).join('')}
                </ul>
              </div>
            `
                : ''
            }
          </div>
          <div class="episode-cta">
            <p class="listen-hint">${t('creativeYou.findEpisode')}</p>
            <div class="podcast-links">
              <a href="https://podcasts.apple.com/search?term=${searchQuery}" target="_blank" class="podcast-link">
                Apple Podcasts
              </a>
              <a href="https://open.spotify.com/search/${searchQuery}" target="_blank" class="podcast-link">
                Spotify
              </a>
              <a href="https://www.google.com/search?q=${googleQuery}" target="_blank" class="podcast-link">
                ${t('accessibility.search')}
              </a>
            </div>
          </div>
        </div>
      `;
}

function ensureEpisodeDetailStyles(tokens: CreativeYouCssTokens): void {
  if (document.getElementById('episode-detail-styles')) return;
  const styles = document.createElement('style');
  styles.id = 'episode-detail-styles';
  styles.textContent = getEpisodeDetailStyles(tokens);
  document.head.appendChild(styles);
}

function bindAndAnimateEpisodeModal(modal: HTMLElement): void {
  requestAnimationFrame(() => {
    modal.style.opacity = '0';
    void modal.offsetHeight;
    modal.style.transition = 'opacity 200ms ease';
    modal.style.opacity = '1';
  });

  const closeModal = () => {
    modal.style.opacity = '0';
    setTimeout(() => modal.remove(), 200);
  };

  modal.querySelector('.close-episode-btn')?.addEventListener('click', closeModal);
  modal.querySelector('.episode-detail-backdrop')?.addEventListener('click', closeModal);
}

export async function openEpisodeModal(
  episodeId: string,
  tokens: CreativeYouCssTokens
): Promise<void> {
  log.debug('Open podcast:', episodeId);

  try {
    const data = await fetchEpisodeDetail(episodeId);
    if (!data) return;

    const { episode, discussionPrompts } = data;
    if (!episode) {
      log.error('Episode not found:', episodeId);
      return;
    }

    const modal = document.createElement('div');
    modal.className = 'episode-detail-modal';
    modal.innerHTML = buildEpisodeModalHtml(episode, discussionPrompts);

    ensureEpisodeDetailStyles(tokens);
    document.body.appendChild(modal);
    bindAndAnimateEpisodeModal(modal);
  } catch (error) {
    log.error('Failed to open podcast:', error);
  }
}
