/**
 * Creative You Dashboard API Operations
 *
 * Authenticated API fetches for daily picks, intelligent recommendations,
 * Creative DNA, learning tracks, podcast episode details, and DNA sharing.
 *
 * @module creative-you-dashboard/api
 */

import { t } from '../../i18n/index.js';
import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import type {
  CreativeDNA,
  EpisodeResponse,
  IntelligentRecommendation,
  LearningTrack,
  PodcastRecommendation,
  VideoRecommendation,
} from './types.js';

const log = createLogger('CreativeYouDashboard');

interface DailyPicksResult {
  hasVideo: boolean;
  video: VideoRecommendation | null;
  hasPodcast: boolean;
  podcast: PodcastRecommendation | null;
}

export async function fetchDailyPicks(
  userId: string,
  loadVideo = true,
  loadPodcast = true
): Promise<DailyPicksResult> {
  const params = { userId };
  const [videoRes, podcastRes] = await Promise.all([
    loadVideo
      ? apiGet<{ dailyPick?: VideoRecommendation }>('/api/creative/videos/daily', params)
      : null,
    loadPodcast
      ? apiGet<{ dailyPick?: PodcastRecommendation }>('/api/creative/podcasts/daily', params)
      : null,
  ]);

  return {
    hasVideo: Boolean(videoRes?.ok),
    video: videoRes?.ok ? (videoRes.data?.dailyPick ?? null) : null,
    hasPodcast: Boolean(podcastRes?.ok),
    podcast: podcastRes?.ok ? (podcastRes.data?.dailyPick ?? null) : null,
  };
}

interface IntelligentPicksResult {
  ok: boolean;
  video: VideoRecommendation | null;
  podcast: PodcastRecommendation | null;
}

export async function fetchIntelligentRecommendations(
  userId: string,
  userTopics: string[]
): Promise<IntelligentPicksResult> {
  const topicsParam = encodeURIComponent(userTopics.join(','));
  const url = `/api/creative/intelligent?userId=${userId}&topics=${topicsParam}&count=4`;

  const res = await apiGet<{ recommendations?: IntelligentRecommendation[] }>(url);
  if (!res.ok || !res.data) {
    log.warn('Intelligent recommendations failed, falling back to daily picks');
    return { ok: false, video: null, podcast: null };
  }

  const recommendations = res.data.recommendations ?? [];
  const videoRec = recommendations.find((r) => r.contentType === 'video');
  const podcastRec = recommendations.find((r) => r.contentType === 'podcast');

  const video = videoRec
    ? ({
        ...videoRec.content,
        reason: videoRec.personalizedReason || videoRec.content.reason,
        superhumanTouch: videoRec.superhumanTouch,
      } as VideoRecommendation)
    : null;

  const podcast = podcastRec
    ? ({
        ...podcastRec.content,
        reason: podcastRec.personalizedReason || podcastRec.content.reason,
        superhumanTouch: podcastRec.superhumanTouch,
      } as PodcastRecommendation)
    : null;

  log.debug('Loaded intelligent recommendations', {
    topics: userTopics,
    videoFound: Boolean(videoRec),
    podcastFound: Boolean(podcastRec),
  });

  return { ok: true, video, podcast };
}

export async function fetchDnaAndTracks(): Promise<{
  creativeDNA: CreativeDNA | null;
  tracks: LearningTrack[] | null;
}> {
  const [dnaRes, tracksRes] = await Promise.all([
    apiGet<{ dna: CreativeDNA | null }>('/api/creative/dna'),
    apiGet<{ tracks?: LearningTrack[] }>('/api/creative/tracks'),
  ]);

  return {
    creativeDNA: dnaRes.ok ? (dnaRes.data?.dna ?? null) : null,
    tracks: tracksRes.ok && tracksRes.data?.tracks ? tracksRes.data.tracks : null,
  };
}

export async function fetchEpisodeDetail(episodeId: string): Promise<EpisodeResponse | null> {
  const response = await apiGet<EpisodeResponse>(`/api/creative/podcasts/${episodeId}`);
  if (!response.ok || !response.data) {
    log.error('Failed to fetch episode:', response.status);
    return null;
  }
  return response.data;
}

export async function shareCreativeDnaCard(userId: string, label: string): Promise<void> {
  try {
    const response = await apiGet<unknown>('/api/creative/dna/card?userId=' + userId);
    if (response.ok) {
      if (navigator.share) {
        await navigator.share({
          title: t('creativeYou.shareTitle'),
          text: t('creativeYou.shareText', { label }),
          url: window.location.origin,
        });
      } else {
        await navigator.clipboard.writeText(
          `${t('creativeYou.shareText', { label })} ${window.location.origin}`
        );
      }
    }
  } catch (error) {
    log.error('Failed to share:', error);
  }
}
