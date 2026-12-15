/**
 * Core API routes: observability, trust/calendar/practices, memory/actions, approvals,
 * flags, feedback/telemetry, brand/design tokens, and landing intelligence.
 *
 * @module servers/api/bootstrap/core-routes
 */

import type http from 'http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { handleDORARoutes } from '../../../api/dora-routes.js';
import { handleVoicePresenceRoutes } from '../../../api/voice-presence-routes.js';
import { handleObservabilityRoutes } from '../../../api/observability-routes.js';
import { handleFTISRoutes } from '../../../services/observability/routing-metrics.js';
import { handleFinOpsRoutes } from '../../../api/finops-routes.js';
import { handleConversationCostRoutes } from '../../../api/conversation-cost-routes.js';
import { handleChatRoutes } from '../../../api/chat-routes.js';
import { handleToolsAnalyticsRoutes } from '../../../api/tools-analytics-routes.js';
import { handleDashboardMetricsRoutes } from '../../../api/dashboard-metrics-routes.js';
import { handleGDPRRoutes } from '../../../api/gdpr-routes.js';
import { handleTrustJourneyRoutes } from '../../../api/trust-journey-routes.js';
import { handleRelationshipArcRoutes } from '../../../api/relationship-arc-routes.js';
import { handleTrustExportRoutes } from '../../../api/trust-export-routes.js';
import { handleCalendarRoutes } from '../../../api/calendar-routes.js';
import { handleCalendarWebhookRoutes } from '../../../api/calendar-webhook-routes.js';
import { handlePracticeCalendarRoutes } from '../../../api/routes/practice-calendar.js';
import { handlePracticeViewRoutes } from '../../../api/routes/practice-view.js';
import { handlePracticeRoutes } from '../../../api/practice-routes.js';
import { handleTrustSystemsRoutes } from '../../../api/trust-systems-routes.js';
import { handleSemanticIntelligenceRoutes } from '../routes/semantic-intelligence.js';
import { handleMemoryRoutes } from '../../../api/memory-routes.js';
import { handleActionRoutes } from '../../../api/action-routes.js';
import { handleRelationshipRoutes } from '../../../api/routes/relationship.js';
import { handlePasskeyRoutes } from '../../../api/passkey-routes.js';
import { handleOutreachRoutes } from '../../../api/outreach.routes.js';
import { handlePendingActionRoutes } from '../../../api/pending-action-routes.js';
import { handleBackgroundResultsRoutes } from '../../../api/background-results-routes.js';
import { handleAnswerCardRoutes } from '../../../api/answer-card-routes.js';
import { handleFeatureFlagsRoutes } from '../../../api/feature-flags-routes.js';
import { handleFeedbackRoutes, isFeedbackRoute } from '../../../api/feedback-routes.js';
import { handleReplyReportRoutes } from '../../../api/reply-reports/reply-report-routes.js';
import { handleGuestInviteRoutes } from '../../../api/guest-invite-routes.js';
import { handleCallTelemetryRoutes } from '../../../api/call-telemetry/call-telemetry-routes.js';
import { handleSoulStatsRoutes } from '../../../api/soul-stats/soul-stats-routes.js';
import { handleBrandRoutes } from '../../../api/brand-routes.js';
import { handleDesignTokensRoutes } from '../../../api/design-tokens-routes.js';
import { handleLandingIntelligenceRoutes } from '../../../api/landing-intelligence.routes.js';
import { handleLandingOptimizationRoutes } from '../../../api/landing-optimization.routes.js';

async function dispatchObservabilityAndTrustRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname.startsWith('/api/dora') && (await handleDORARoutes(req, res))) return true;
  if (
    pathname.startsWith('/api/voice-presence') &&
    (await handleVoicePresenceRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/observability') &&
    (await handleObservabilityRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/ftis')) {
    if (
      pathname !== '/api/ftis/health' &&
      req.method !== 'OPTIONS' &&
      !(await requireAdmin(req, res))
    ) {
      return true;
    }
    if (await handleFTISRoutes(req, res, pathname)) return true;
  }
  if (
    pathname.startsWith('/api/finops') &&
    (await handleFinOpsRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/conversation/cost') &&
    (await handleConversationCostRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/chat') && (await handleChatRoutes(req, res, pathname))) return true;
  if (pathname.startsWith('/api/tools') && (await handleToolsAnalyticsRoutes(req, res, pathname))) {
    return true;
  }
  if (
    (pathname.startsWith('/api/metrics') || pathname.startsWith('/api/cognitive')) &&
    (await handleDashboardMetricsRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/gdpr') && (await handleGDPRRoutes(req, res, pathname))) return true;
  if (
    pathname.startsWith('/api/trust-journey') &&
    (await handleTrustJourneyRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/relationship') &&
    (await handleRelationshipArcRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/trust-export') &&
    (await handleTrustExportRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  return dispatchCalendarAndPracticeRoutes(req, res, pathname, parsedUrl);
}

async function dispatchCalendarAndPracticeRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    (pathname.startsWith('/api/calendar') || pathname.startsWith('/calendar')) &&
    (await handleCalendarRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/webhooks/calendar') &&
    (await handleCalendarWebhookRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/practices') &&
    (await handlePracticeCalendarRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/practice-view') &&
    (await handlePracticeViewRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/practice/') && (await handlePracticeRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/trust/') &&
    (await handleTrustSystemsRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  return false;
}

async function dispatchApprovalsAndFeedbackRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname.startsWith('/api/semantic-intelligence') &&
    (await handleSemanticIntelligenceRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/memory') && (await handleMemoryRoutes(req, res, pathname))) {
    return true;
  }
  if (pathname.startsWith('/api/actions') && (await handleActionRoutes(req, res, pathname))) {
    return true;
  }
  if (
    (pathname === '/api/relationship/progress' || pathname === '/api/relationship/team-unlocks') &&
    (await handleRelationshipRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (await handlePasskeyRoutes(req, res, pathname)) return true;
  if (
    pathname.startsWith('/api/outreach') &&
    (await handleOutreachRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (await handlePendingActionRoutes(req, res, pathname)) return true;
  if (
    pathname.startsWith('/api/background-results') &&
    (await handleBackgroundResultsRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (await handleAnswerCardRoutes(req, res, pathname)) return true;
  if (
    pathname.startsWith('/api/flags') &&
    (await handleFeatureFlagsRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (isFeedbackRoute(pathname) && (await handleFeedbackRoutes(req, res))) return true;
  if (await handleReplyReportRoutes(req, res, pathname)) return true;
  if (await handleGuestInviteRoutes(req, res, pathname)) return true;
  if (await handleCallTelemetryRoutes(req, res, pathname)) return true;
  if (await handleSoulStatsRoutes(req, res, pathname)) return true;
  if (pathname.startsWith('/api/brand') && (await handleBrandRoutes(req, res, pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/api/design-tokens') &&
    (await handleDesignTokensRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/landing')) {
    if (
      pathname.startsWith('/api/landing/optimization') &&
      (await handleLandingOptimizationRoutes(req, res, pathname))
    ) {
      return true;
    }
    if (await handleLandingIntelligenceRoutes(req, res, pathname)) return true;
  }
  return false;
}

/**
 * Dispatches core observability, trust, calendar, memory, approval, feedback, and landing routes.
 */
export async function dispatchCoreRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await dispatchObservabilityAndTrustRoutes(req, res, pathname, parsedUrl)) return true;
  return dispatchApprovalsAndFeedbackRoutes(req, res, pathname, parsedUrl);
}
