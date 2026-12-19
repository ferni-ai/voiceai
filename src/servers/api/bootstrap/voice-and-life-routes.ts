/**
 * Voice, telephony, user-lifecycle, journal, debug, and growth-channel API routes.
 *
 * @module servers/api/bootstrap/voice-and-life-routes
 */

import type http from 'http';
import { handleCommandsRoutes } from '../../../api/commands-routes.js';
import { handleWidgetRoutes } from '../../../api/widget-routes.js';
import { handleMonitoringRoutes } from '../../../api/monitoring-routes.js';
import { handleWorkerRoutes } from '../../../api/worker-routes.js';
import { handlePerformanceRoutes } from '../../../api/performance-routes.js';
import { handleConciergeRoutes } from '../../../api/concierge-routes.js';
import { handleTwilioRoutes } from '../../../api/twilio-routes.js';
import { handleFamilyCheckinWebhookRoutes } from '../../../api/family-checkin-webhook-routes.js';
import { handleOutboundCallRoutes } from '../../../api/outbound-call-handler.js';
import { handleProactiveRoutes } from '../../../api/proactive-routes.js';
import { handlePredictionsRoutes } from '../../../api/routes/predictions.js';
import { handleMilestonesRoutes } from '../../../api/routes/milestones.js';
import { handleRemindersRoutes } from '../../../api/routes/reminders.js';
import { handleYearInReviewRoutes } from '../../../api/year-in-review-routes.js';
import { handleLLMContentRoutes } from '../../../api/llm-content-routes.js';
import { handleVoiceHumanizationRoutes } from '../../../api/voice-humanization-routes.js';
import { handleSpeechMetricsRoutes } from '../../../api/speech-metrics-routes.js';
import { handleVoiceAuthRoutes } from '../../../api/voice-auth.routes.js';
import { handleSponsoredIdentityRoutes } from '../../../api/sponsored-identity-routes.js';
import { handleUserRoutes } from '../../../api/user-routes.js';
import { handleWaitlistRoutes } from '../../../api/waitlist-routes.js';
import { handleHabitRoutes } from '../../../api/habit-routes.js';
import { handleGardenRoutes } from '../../../api/garden-routes.js';
import { handleRoadmapRoutes } from '../../../api/roadmap-routes.js';
import { handleCrashReportRoutes } from '../../../api/crash-report-routes.js';
import { handleJournalRoutes } from '../../../api/journal-routes.js';
import { handleCustomAgentFeaturesRoutes } from '../../../api/custom-agent-features.routes.js';
import { handleCacheRoutes } from '../../../api/cache-routes.js';
import { handleDebugRoutes } from '../../../api/debug-routes.js';
import { handleMarketingRoutes } from '../../../api/marketing-routes.js';
import { handleLinkedInRoutes } from '../../../api/linkedin-routes.js';
import { handleSeedsRoutes } from '../../../api/seeds-routes.js';
import { handleSitesRoutes } from '../../../api/sites-routes.js';
import { handleFrontierSequentialSprtRoute } from '../routes/frontier-sequential-sprt.js';

async function dispatchOpsAndVoiceRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname === '/api/frontier/sequential-sprt' &&
    (await handleFrontierSequentialSprtRoute(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/commands') && (await handleCommandsRoutes(req, res, pathname))) {
    return true;
  }
  if (pathname.startsWith('/api/widget') && (await handleWidgetRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/monitoring') &&
    (await handleMonitoringRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/workers') && (await handleWorkerRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/performance') &&
    (await handlePerformanceRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/concierge') && (await handleConciergeRoutes(req, res, pathname))) {
    return true;
  }
  if (pathname.startsWith('/api/twilio') && (await handleTwilioRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/family-checkin/') &&
    (await handleFamilyCheckinWebhookRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/outbound-call') &&
    (await handleOutboundCallRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/proactive') && (await handleProactiveRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/predictions') &&
    (await handlePredictionsRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/year-in-review')) {
    const handled = await handleYearInReviewRoutes(req, res, {
      pathname,
      query: Object.fromEntries(new URLSearchParams(parsedUrl.search || '')),
    });
    if (handled) return true;
  }
  if (
    pathname.startsWith('/api/llm-content') &&
    (await handleLLMContentRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/voice-humanization') &&
    (await handleVoiceHumanizationRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/speech-metrics') &&
    (await handleSpeechMetricsRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/voice/') && (await handleVoiceAuthRoutes(req, res, pathname))) {
    return true;
  }
  return false;
}

async function dispatchUserAndGrowthRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname.startsWith('/api/sponsored-identities') &&
    (await handleSponsoredIdentityRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/user') && (await handleUserRoutes(req, res, pathname, parsedUrl))) {
    return true;
  }
  if (pathname.startsWith('/api/waitlist') && (await handleWaitlistRoutes(req, res))) return true;
  if (
    pathname.startsWith('/api/milestones') &&
    (await handleMilestonesRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/reminders') &&
    (await handleRemindersRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/habits') &&
    (await handleHabitRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/garden') &&
    (await handleGardenRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/roadmap') &&
    (await handleRoadmapRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    (pathname.startsWith('/api/crash-report') ||
      pathname.startsWith('/api/disconnect-diagnostic')) &&
    (await handleCrashReportRoutes(req, res))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/journal') && (await handleJournalRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/custom-agent-features') &&
    (await handleCustomAgentFeaturesRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/debug/cache') && (await handleCacheRoutes(req, res, pathname))) {
    return true;
  }
  if (pathname.startsWith('/api/debug') && (await handleDebugRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/marketing') &&
    (await handleMarketingRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/linkedin') &&
    (await handleLinkedInRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/seeds') && (await handleSeedsRoutes(req, res, pathname))) {
    return true;
  }
  if (
    (pathname.startsWith('/api/sites') || pathname.startsWith('/sites/')) &&
    (await handleSitesRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  return false;
}

/**
 * Dispatches voice, telephony, user-profile, habits, journal, debug, and site routes.
 */
export async function dispatchVoiceAndLifeRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await dispatchOpsAndVoiceRoutes(req, res, pathname, parsedUrl)) return true;
  return dispatchUserAndGrowthRoutes(req, res, pathname, parsedUrl);
}
