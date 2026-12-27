/**
 * Creative You Dashboard UI
 *
 * Thin facade orchestrating the Creative You dashboard:
 * - Daily content picks (video + podcast)
 * - Creative DNA profile
 * - Learning tracks progress
 * - Episode & track detail modals
 *
 * Delegates API fetches, DOM rendering, modals, and verbatim styles to
 * ./creative-you-dashboard/.
 */

import { DURATION } from '../config/animation-constants.js';
import { createLogger } from '../utils/logger.js';
import {
  fetchDailyPicks,
  fetchDnaAndTracks,
  fetchIntelligentRecommendations,
  shareCreativeDnaCard,
} from './creative-you-dashboard/api.js';
import {
  createDashboardDom,
  renderCreativeDnaSection,
  renderLearningTracksSection,
  renderLoadErrorSection,
  renderPodcastPickSection,
  renderVideoPickSection,
} from './creative-you-dashboard/dashboard-dom.js';
import { openEpisodeModal } from './creative-you-dashboard/episode-modal.js';
import { openTrackModal } from './creative-you-dashboard/track-modal.js';
import type {
  CreativeDNA,
  CreativeYouCssTokens,
  LearningTrack,
  PodcastRecommendation,
  VideoRecommendation,
} from './creative-you-dashboard/types.js';

const log = createLogger('CreativeYouDashboard');

const CREATIVE_YOU_CSS_TOKENS: CreativeYouCssTokens = {
  mutedFallback: 'var(--color-text-muted, #9a8f85)',
  backdrop: 'var(--color-utility-backdrop, rgba(44, 37, 32, 0.75))',
  personaSubtle: 'var(--persona-primary-subtle, rgba(74, 103, 65, 0.08))',
};

export class CreativeYouDashboard {
  private container: HTMLElement | null = null;
  private isOpen = false;
  private _userId: string;

  /** Get the user ID for this dashboard instance */
  get userId(): string {
    return this._userId;
  }

  private dailyVideo: VideoRecommendation | null = null;
  private dailyPodcast: PodcastRecommendation | null = null;
  private creativeDNA: CreativeDNA | null = null;
  private learningTracks: LearningTrack[] = [];
  private userTopics: string[] = [];

  constructor(userId: string, options?: { topics?: string[] }) {
    this._userId = userId;
    this.userTopics = options?.topics ?? [];
  }

  /** Update user topics (call when new topics are learned from conversation) */
  setUserTopics(topics: string[]): void {
    this.userTopics = topics;
  }

  /** Initialize the dashboard */
  async initialize(): Promise<void> {
    this.cleanup();
    this.createDashboard();
    await this.loadData();
  }

  /** Open the dashboard */
  open(): void {
    if (!this.container) this.createDashboard();
    this.container!.classList.add('open');
    this.isOpen = true;

    requestAnimationFrame(() => {
      const content = this.container!.querySelector('.creative-dashboard-content');
      if (content) {
        (content as HTMLElement).style.transform = 'scale(1)';
        (content as HTMLElement).style.opacity = '1';
      }
    });
  }

  /** Close the dashboard */
  close(): void {
    if (!this.container) return;

    const content = this.container.querySelector('.creative-dashboard-content') as HTMLElement;
    if (content) {
      content.style.transform = 'scale(0.95)';
      content.style.opacity = '0';
    }

    setTimeout(() => {
      this.container?.classList.remove('open');
      this.isOpen = false;
    }, DURATION.NORMAL);
  }

  /** Toggle the dashboard */
  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  /** Cleanup */
  cleanup(): void {
    if (this.container) {
      this.container.remove();
      this.container = null;
    }
  }

  private createDashboard(): void {
    this.container = createDashboardDom(
      CREATIVE_YOU_CSS_TOKENS,
      () => this.isOpen,
      () => this.close()
    );
  }

  private async loadData(): Promise<void> {
    try {
      if (this.userTopics.length > 0) await this.loadIntelligentRecommendations();
      else await this.loadDailyPicks();

      const { creativeDNA, tracks } = await fetchDnaAndTracks();
      this.creativeDNA = creativeDNA;
      this.renderCreativeDNA();

      if (tracks) {
        this.learningTracks = tracks;
        this.renderLearningTracks();
      }
    } catch (error) {
      log.error('Failed to load Creative You data:', error);
      renderLoadErrorSection(this.container, CREATIVE_YOU_CSS_TOKENS, () => void this.loadData());
    }
  }

  private async loadIntelligentRecommendations(): Promise<void> {
    try {
      const result = await fetchIntelligentRecommendations(this.userId, this.userTopics);
      if (!result.ok) {
        await this.loadDailyPicks();
        return;
      }

      if (result.video) {
        this.dailyVideo = result.video;
        this.renderVideoPick();
      }
      if (result.podcast) {
        this.dailyPodcast = result.podcast;
        this.renderPodcastPick();
      }
      if (!result.video || !result.podcast) {
        await this.loadDailyPicks(!result.video, !result.podcast);
      }
    } catch (error) {
      log.error('Failed to load intelligent recommendations:', error);
      await this.loadDailyPicks();
    }
  }

  private async loadDailyPicks(loadVideo = true, loadPodcast = true): Promise<void> {
    const result = await fetchDailyPicks(this.userId, loadVideo, loadPodcast);
    if (result.hasVideo) {
      this.dailyVideo = result.video;
      this.renderVideoPick();
    }
    if (result.hasPodcast) {
      this.dailyPodcast = result.podcast;
      this.renderPodcastPick();
    }
  }

  private renderVideoPick(): void {
    renderVideoPickSection(this.container, this.dailyVideo);
  }

  private renderPodcastPick(): void {
    renderPodcastPickSection(this.container, this.dailyPodcast, (episodeId) => {
      void this.openPodcast(episodeId);
    });
  }

  private renderCreativeDNA(): void {
    renderCreativeDnaSection(this.container, this.creativeDNA, () => {
      const label = this.creativeDNA?.personalityLabel;
      if (label) void shareCreativeDnaCard(this.userId, label);
    });
  }

  private renderLearningTracks(): void {
    renderLearningTracksSection(this.container, this.learningTracks, (trackId) => {
      this.startLearningTrack(trackId);
    });
  }

  private openPodcast(episodeId: string): Promise<void> {
    return openEpisodeModal(episodeId, CREATIVE_YOU_CSS_TOKENS);
  }

  private startLearningTrack(trackId: string): void {
    const track = this.learningTracks.find((item) => item.id === trackId);
    if (!track || track.episodes.length === 0) {
      log.warn('Track not found or empty:', trackId);
      return;
    }
    openTrackModal(track, CREATIVE_YOU_CSS_TOKENS, (episodeId) => void this.openPodcast(episodeId));
  }
}

let instance: CreativeYouDashboard | null = null;

export function getCreativeYouDashboard(
  userId: string,
  options?: { topics?: string[] }
): CreativeYouDashboard {
  if (instance?.userId !== userId) {
    instance = new CreativeYouDashboard(userId, options);
  } else if (options?.topics) {
    instance.setUserTopics(options.topics);
  }
  return instance;
}

export function openCreativeYouDashboard(userId: string, options?: { topics?: string[] }): void {
  const dashboard = getCreativeYouDashboard(userId, options);
  void dashboard.initialize().then(() => dashboard.open());
}

/** Open Creative You with topics from recent conversation */
export function openCreativeYouWithTopics(userId: string, topics: string[]): void {
  openCreativeYouDashboard(userId, { topics });
}

export function initCreativeYouDashboard(): void {
  // Initialization hook - nothing needed for now
}
