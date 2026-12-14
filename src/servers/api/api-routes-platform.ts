/**
 * Consumer platform API route mounts (garden, roadmap, journal, wellbeing,
 * rituals, story, insights, intelligence, memories, sanctuary, context, jobs).
 */

import type http from 'http';
import { handleAutomationRoutes } from '../../api/automation-routes.js';
import { handleCacheRoutes } from '../../api/cache-routes.js';
import { handleCameoAnalyticsRoutes } from '../../api/cameo-analytics-routes.js';
import { handleContactsRoutes } from '../../api/contacts-routes.js';
import { handleCrashReportRoutes } from '../../api/crash-report-routes.js';
import { handleCustomAgentFeaturesRoutes } from '../../api/custom-agent-features.routes.js';
import { handleDebugRoutes } from '../../api/debug-routes.js';
import { handleEvalOpsRoutes } from '../../api/evalops.routes.js';
import { handleGardenRoutes } from '../../api/garden-routes.js';
import { handleGiftRoutes } from '../../api/gift-routes.js';
import { handleHouseholdRoutes } from '../../api/household-routes.js';
import { handleJournalRoutes } from '../../api/journal-routes.js';
import { handleLifeAutomationRoutes } from '../../api/life-automation-routes.js';
import { handleLinkedInRoutes } from '../../api/linkedin-routes.js';
import { handleMarketingRoutes } from '../../api/marketing-routes.js';
import { handlePredictiveInsightsRequest } from '../../api/predictive-insights-routes.js';
import { handleRoadmapRoutes } from '../../api/roadmap-routes.js';
import { handleCommitmentsRoutes } from '../../api/routes/commitments.js';
import { handleConversationThreadsRoutes } from '../../api/routes/conversation-threads.js';
import { handleConversationsRoutes } from '../../api/routes/conversations.js';
import { handleGroupCoachingRoutes } from '../../api/routes/group-coaching.js';
import { handleIntelligenceRoutes } from '../../api/routes/intelligence-routes.js';
import { handleLandingAIRoutes } from '../../api/routes/landing-ai.js';
import { handleReviewsRoutes as handleMarketplaceReviewsRoutes } from '../../api/routes/marketplace-reviews.js';
import { handleMemoriesRoutes } from '../../api/routes/memories.js';
import { handleRitualsRoutes } from '../../api/routes/rituals.js';
import { handleSkyCheckRoutes } from '../../api/routes/sky-check.js';
import { handleSyncedItemsRoutes } from '../../api/routes/synced-items.js';
import { handleTeamInsightsRoutes } from '../../api/routes/team-insights.js';
import { handleVideoSessionRoutes } from '../../api/routes/video-sessions.js';
import { handleWearableRoutes } from '../../api/routes/wearable.js';
import { handleSanctuaryRoutes } from '../../api/sanctuary-routes.js';
import { handleScheduledJobsRoutes } from '../../api/scheduled-jobs.routes.js';
import { handleSeedsRoutes } from '../../api/seeds-routes.js';
import { handleSitesRoutes } from '../../api/sites-routes.js';
import { handleStoryJourneyRoutes } from '../../api/story-journey-routes.js';
import { handleStoryRoutes } from '../../api/story-routes.js';
import { handleAnalyticsRoutes } from '../../api/user-analytics-routes.js';
import { handleUserEventsRoutes } from '../../api/user-events-routes.js';
import { handleWellbeingRoutes } from '../../api/wellbeing.routes.js';
import { handleYourStoryRoutes } from '../../api/your-story-routes.js';
import { handleTwinProfileRoutes } from './routes/twin-profile.js';

async function handleConsumerFeatureRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname.startsWith('/api/garden') &&
    (await handleGardenRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/roadmap') &&
    (await handleRoadmapRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    (pathname.startsWith('/api/crash-report') ||
      pathname.startsWith('/api/disconnect-diagnostic')) &&
    (await handleCrashReportRoutes(req, res))
  )
    return true;
  if (pathname.startsWith('/api/journal') && (await handleJournalRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/custom-agent-features') &&
    (await handleCustomAgentFeaturesRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/debug/cache') && (await handleCacheRoutes(req, res, pathname)))
    return true;
  if (pathname.startsWith('/api/debug') && (await handleDebugRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/marketing') &&
    (await handleMarketingRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/linkedin') &&
    (await handleLinkedInRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/seeds') && (await handleSeedsRoutes(req, res, pathname)))
    return true;
  if (
    (pathname.startsWith('/api/sites') || pathname.startsWith('/sites/')) &&
    (await handleSitesRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/cameo') && (await handleCameoAnalyticsRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/wellbeing') &&
    (await handleWellbeingRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/synced/') &&
    (await handleSyncedItemsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/rituals') &&
    (await handleRitualsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/sky-check') &&
    (await handleSkyCheckRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/twin') && (await handleTwinProfileRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/your-story') &&
    (await handleYourStoryRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/insights')) {
    const userId = (req.headers['x-user-id'] as string) || 'anonymous';
    if (await handlePredictiveInsightsRequest(req, res, parsedUrl, userId)) return true;
  }
  return false;
}

async function handleIntelligenceAndStoryRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname.startsWith('/api/intelligence') &&
    (await handleIntelligenceRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/team-insights') &&
    (await handleTeamInsightsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/commitments') &&
    (await handleCommitmentsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/conversations/threads') &&
    (await handleConversationThreadsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/conversations') &&
    (await handleConversationsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/group') &&
    (await handleGroupCoachingRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/video') &&
    (await handleVideoSessionRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/wearable') &&
    (await handleWearableRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    (pathname.startsWith('/api/cognitive') || pathname.startsWith('/api/memories')) &&
    (await handleMemoriesRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/marketplace/reviews') &&
    (await handleMarketplaceReviewsRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/landing/ai') &&
    (await handleLandingAIRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/sanctuary') && (await handleSanctuaryRoutes(req, res, pathname)))
    return true;
  if (pathname.startsWith('/api/context')) {
    const { handleSessionContextRoute } = await import('../../api/routes/session-context.js');
    let contextBody: unknown;
    if (req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      try {
        contextBody = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        contextBody = undefined;
      }
    }
    if (await handleSessionContextRoute(req, res, contextBody)) return true;
  }
  if (pathname.startsWith('/api/jobs') && (await handleScheduledJobsRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/life-automation') &&
    (await handleLifeAutomationRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/automation') && (await handleAutomationRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/evalops') &&
    (await handleEvalOpsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/household') && (await handleHouseholdRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/contacts') &&
    (await handleContactsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/gifts') && (await handleGiftRoutes(req, res, pathname, parsedUrl)))
    return true;
  if (
    pathname.startsWith('/api/story-journey') &&
    (await handleStoryJourneyRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/story') && (await handleStoryRoutes(req, res, pathname)))
    return true;
  if (pathname.startsWith('/api/user-events') && (await handleUserEventsRoutes(req, res, pathname)))
    return true;
  if (pathname.startsWith('/api/analytics') && (await handleAnalyticsRoutes(req, res, pathname)))
    return true;
  return false;
}

export async function handlePlatformApiRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await handleConsumerFeatureRoutes(req, res, pathname, parsedUrl)) return true;
  return handleIntelligenceAndStoryRoutes(req, res, pathname, parsedUrl);
}
