/**
 * Creative You Dashboard DOM & Event Binding Helpers
 *
 * Mounts the dashboard shell, injects #creative-dashboard-styles, and updates
 * individual dashboard sections with their event listeners.
 *
 * @module creative-you-dashboard/dashboard-dom
 */

import {
  buildCreativeDnaHtml,
  buildDashboardShellHtml,
  buildLearningTracksHtml,
  buildLoadErrorHtml,
  buildLoadingSectionsHtml,
  buildPodcastPickHtml,
  buildVideoPickHtml,
} from './dashboard-views.js';
import { getDashboardPicksDnaStyles } from './styles-picks-dna.js';
import { getDashboardShellStyles } from './styles-shell.js';
import { getDashboardTracksStyles } from './styles-tracks.js';
import type {
  CreativeDNA,
  CreativeYouCssTokens,
  LearningTrack,
  PodcastRecommendation,
  VideoRecommendation,
} from './types.js';

function injectDashboardStyles(tokens: CreativeYouCssTokens): void {
  if (document.getElementById('creative-dashboard-styles')) return;
  const styles = document.createElement('style');
  styles.id = 'creative-dashboard-styles';
  styles.textContent = `${getDashboardShellStyles(tokens)}\n${getDashboardPicksDnaStyles(tokens)}\n${getDashboardTracksStyles()}`;
  document.head.appendChild(styles);
}

export function createDashboardDom(
  tokens: CreativeYouCssTokens,
  isOpen: () => boolean,
  onClose: () => void
): HTMLElement {
  const container = document.createElement('div');
  container.className = 'creative-dashboard-overlay';
  container.innerHTML = buildDashboardShellHtml();
  injectDashboardStyles(tokens);
  document.body.appendChild(container);

  container.querySelector('.close-btn')?.addEventListener('click', onClose);
  container.querySelector('.creative-dashboard-backdrop')?.addEventListener('click', onClose);
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && isOpen()) onClose();
  });

  return container;
}

export function renderLoadErrorSection(
  container: HTMLElement | null,
  tokens: CreativeYouCssTokens,
  onRetry: () => void
): void {
  const body = container?.querySelector('.creative-dashboard-body');
  if (!body) return;
  body.innerHTML = buildLoadErrorHtml(tokens);
  body.querySelector('button')?.addEventListener('click', () => {
    body.innerHTML = buildLoadingSectionsHtml();
    onRetry();
  });
}

export function renderVideoPickSection(
  container: HTMLElement | null,
  dailyVideo: VideoRecommendation | null
): void {
  const slot = container?.querySelector('.video-pick');
  if (!slot) return;
  slot.setAttribute('data-loading', 'false');
  slot.innerHTML = buildVideoPickHtml(dailyVideo);
  if (dailyVideo) {
    const videoId = dailyVideo.video.id;
    slot.addEventListener('click', () => {
      window.open(`https://www.youtube.com/watch?v=${videoId}`, '_blank');
    });
  }
}

export function renderPodcastPickSection(
  container: HTMLElement | null,
  dailyPodcast: PodcastRecommendation | null,
  onOpenPodcast: (episodeId: string) => void
): void {
  const slot = container?.querySelector('.podcast-pick');
  if (!slot) return;
  slot.setAttribute('data-loading', 'false');
  slot.innerHTML = buildPodcastPickHtml(dailyPodcast);
  if (dailyPodcast) {
    const episodeId = dailyPodcast.episode.id;
    slot.addEventListener('click', () => onOpenPodcast(episodeId));
  }
}

export function renderCreativeDnaSection(
  container: HTMLElement | null,
  creativeDNA: CreativeDNA | null,
  onShare: () => void
): void {
  const slot = container?.querySelector('.dna-card');
  if (!slot) return;
  slot.setAttribute('data-loading', 'false');
  slot.innerHTML = buildCreativeDnaHtml(creativeDNA);

  slot.querySelector('.share-dna-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    onShare();
  });
}

export function renderLearningTracksSection(
  container: HTMLElement | null,
  tracks: LearningTrack[],
  onStartTrack: (trackId: string) => void
): void {
  const slot = container?.querySelector('.tracks-list');
  if (!slot) return;
  slot.setAttribute('data-loading', 'false');
  slot.innerHTML = buildLearningTracksHtml(tracks);

  slot.querySelectorAll('.track-card').forEach((card) => {
    card.querySelector('.start-track-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const trackId = (card as HTMLElement).dataset.trackId;
      if (trackId) onStartTrack(trackId);
    });
  });
}
