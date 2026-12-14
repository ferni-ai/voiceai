/** Core feature API route mounts. */

import type http from 'http';
import { handleActionRoutes } from '../../api/action-routes.js';
import { handleAnswerCardRoutes } from '../../api/answer-card-routes.js';
import { handleBackgroundResultsRoutes } from '../../api/background-results-routes.js';
import { handleBrandRoutes } from '../../api/brand-routes.js';
import { handleCalendarRoutes } from '../../api/calendar-routes.js';
import { handleCalendarWebhookRoutes } from '../../api/calendar-webhook-routes.js';
import { handleCallTelemetryRoutes } from '../../api/call-telemetry/call-telemetry-routes.js';
import { handleChatRoutes } from '../../api/chat-routes.js';
import { handleCommandsRoutes } from '../../api/commands-routes.js';
import { handleConciergeRoutes } from '../../api/concierge-routes.js';
import { handleConversationCostRoutes } from '../../api/conversation-cost-routes.js';
import { handleDashboardMetricsRoutes } from '../../api/dashboard-metrics-routes.js';
import { handleDesignTokensRoutes } from '../../api/design-tokens-routes.js';
import { handleDORARoutes } from '../../api/dora-routes.js';
import { handleFamilyCheckinWebhookRoutes } from '../../api/family-checkin-webhook-routes.js';
import { handleFeatureFlagsRoutes } from '../../api/feature-flags-routes.js';
import { handleFeedbackRoutes, isFeedbackRoute } from '../../api/feedback-routes.js';
import { handleFinOpsRoutes } from '../../api/finops-routes.js';
import { handleGDPRRoutes } from '../../api/gdpr-routes.js';
import { handleGuestInviteRoutes } from '../../api/guest-invite-routes.js';
import { handleHabitRoutes } from '../../api/habit-routes.js';
import { handleLandingIntelligenceRoutes } from '../../api/landing-intelligence.routes.js';
import { handleLandingOptimizationRoutes } from '../../api/landing-optimization.routes.js';
import { handleLifeContextRoutes } from '../../api/life-context-routes.js';
import { handleLLMContentRoutes } from '../../api/llm-content-routes.js';
import { handleMemoryRoutes } from '../../api/memory-routes.js';
import { handleMonitoringRoutes } from '../../api/monitoring-routes.js';
import { handleObservabilityRoutes } from '../../api/observability-routes.js';
import { handleOutboundCallRoutes } from '../../api/outbound-call-handler.js';
import { handleOutreachRoutes } from '../../api/outreach.routes.js';
import { handlePasskeyRoutes } from '../../api/passkey-routes.js';
import { handlePendingActionRoutes } from '../../api/pending-action-routes.js';
import { handlePerformanceRoutes } from '../../api/performance-routes.js';
import { handlePracticeRoutes } from '../../api/practice-routes.js';
import { handleProactiveRoutes } from '../../api/proactive-routes.js';
import { handleRelationshipArcRoutes } from '../../api/relationship-arc-routes.js';
import { handleReplyReportRoutes } from '../../api/reply-reports/reply-report-routes.js';
import { handlePracticeCalendarRoutes } from '../../api/routes/practice-calendar.js';
import { handlePracticeViewRoutes } from '../../api/routes/practice-view.js';
import { handlePredictionsRoutes } from '../../api/routes/predictions.js';
import { handleRelationshipRoutes } from '../../api/routes/relationship.js';
import { handleSoulStatsRoutes } from '../../api/soul-stats/soul-stats-routes.js';
import { handleSpeechMetricsRoutes } from '../../api/speech-metrics-routes.js';
import { handleSponsoredIdentityRoutes } from '../../api/sponsored-identity-routes.js';
import { handleToolsAnalyticsRoutes } from '../../api/tools-analytics-routes.js';
import { handleTrustExportRoutes } from '../../api/trust-export-routes.js';
import { handleTrustJourneyRoutes } from '../../api/trust-journey-routes.js';
import { handleTrustSystemsRoutes } from '../../api/trust-systems-routes.js';
import { handleTwilioRoutes } from '../../api/twilio-routes.js';
import { handleUserRoutes } from '../../api/user-routes.js';
import { handleVoiceAuthRoutes } from '../../api/voice-auth.routes.js';
import { handleVoiceHumanizationRoutes } from '../../api/voice-humanization-routes.js';
import { handleVoicePresenceRoutes } from '../../api/voice-presence-routes.js';
import { handleWaitlistRoutes } from '../../api/waitlist-routes.js';
import { handleWidgetRoutes } from '../../api/widget-routes.js';
import { handleWorkerRoutes } from '../../api/worker-routes.js';
import { handleYearInReviewRoutes } from '../../api/year-in-review-routes.js';
import { handleFTISRoutes } from '../../services/observability/routing-metrics.js';
import { requireAdmin } from '../../api/auth-middleware.js';
import { handleSemanticIntelligenceRoutes } from './routes/semantic-intelligence.js';

async function handleOpsAndTrustRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname.startsWith('/api/dora') && (await handleDORARoutes(req, res))) return true;
  if (
    pathname.startsWith('/api/voice-presence') &&
    (await handleVoicePresenceRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/observability') &&
    (await handleObservabilityRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/ftis')) {
    const needsAdmin = pathname !== '/api/ftis/health' && req.method !== 'OPTIONS';
    if (
      (needsAdmin && !(await requireAdmin(req, res))) ||
      (await handleFTISRoutes(req, res, pathname))
    )
      return true;
  }
  if (
    pathname.startsWith('/api/finops') &&
    (await handleFinOpsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/conversation/cost') &&
    (await handleConversationCostRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/chat') && (await handleChatRoutes(req, res, pathname))) return true;
  if (pathname.startsWith('/api/tools') && (await handleToolsAnalyticsRoutes(req, res, pathname)))
    return true;
  if (
    (pathname.startsWith('/api/metrics') || pathname.startsWith('/api/cognitive')) &&
    (await handleDashboardMetricsRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/gdpr') && (await handleGDPRRoutes(req, res, pathname))) return true;
  if (
    pathname.startsWith('/api/trust-journey') &&
    (await handleTrustJourneyRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/relationship') &&
    (await handleRelationshipArcRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/trust-export') &&
    (await handleTrustExportRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    (pathname.startsWith('/api/calendar') || pathname.startsWith('/calendar')) &&
    (await handleCalendarRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/webhooks/calendar') &&
    (await handleCalendarWebhookRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/practices') &&
    (await handlePracticeCalendarRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/practice-view') &&
    (await handlePracticeViewRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/practice/') && (await handlePracticeRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/trust/') &&
    (await handleTrustSystemsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (
    pathname.startsWith('/api/semantic-intelligence') &&
    (await handleSemanticIntelligenceRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/memory') && (await handleMemoryRoutes(req, res, pathname)))
    return true;
  if (pathname.startsWith('/api/actions') && (await handleActionRoutes(req, res, pathname)))
    return true;
  if (
    (pathname === '/api/relationship/progress' || pathname === '/api/relationship/team-unlocks') &&
    (await handleRelationshipRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  return false;
}

async function handleVoiceAndApprovalRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await handlePasskeyRoutes(req, res, pathname)) return true;
  if (
    pathname.startsWith('/api/outreach') &&
    (await handleOutreachRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (await handlePendingActionRoutes(req, res, pathname)) return true;
  if (
    pathname.startsWith('/api/background-results') &&
    (await handleBackgroundResultsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (await handleAnswerCardRoutes(req, res, pathname)) return true;
  if (
    pathname.startsWith('/api/flags') &&
    (await handleFeatureFlagsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (isFeedbackRoute(pathname) && (await handleFeedbackRoutes(req, res))) return true;
  if (await handleReplyReportRoutes(req, res, pathname)) return true;
  if (await handleGuestInviteRoutes(req, res, pathname)) return true;
  if (await handleCallTelemetryRoutes(req, res, pathname)) return true;
  if (await handleSoulStatsRoutes(req, res, pathname)) return true;
  if (pathname.startsWith('/api/brand') && (await handleBrandRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/design-tokens') &&
    (await handleDesignTokensRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/landing')) {
    if (
      pathname.startsWith('/api/landing/optimization') &&
      (await handleLandingOptimizationRoutes(req, res, pathname))
    )
      return true;
    if (await handleLandingIntelligenceRoutes(req, res, pathname)) return true;
  }
  if (pathname.startsWith('/api/commands') && (await handleCommandsRoutes(req, res, pathname)))
    return true;
  if (pathname.startsWith('/api/widget') && (await handleWidgetRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/monitoring') &&
    (await handleMonitoringRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/workers') && (await handleWorkerRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/performance') &&
    (await handlePerformanceRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/concierge') && (await handleConciergeRoutes(req, res, pathname)))
    return true;
  if (pathname.startsWith('/api/twilio') && (await handleTwilioRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/family-checkin/') &&
    (await handleFamilyCheckinWebhookRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/outbound-call') &&
    (await handleOutboundCallRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/proactive') && (await handleProactiveRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/predictions') &&
    (await handlePredictionsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/year-in-review')) {
    const handled = await handleYearInReviewRoutes(req, res, {
      pathname,
      query: Object.fromEntries(new URLSearchParams(parsedUrl.search || '')),
    });
    if (handled) return true;
  }
  if (pathname.startsWith('/api/llm-content') && (await handleLLMContentRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/voice-humanization') &&
    (await handleVoiceHumanizationRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/life-context') &&
    (await handleLifeContextRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/speech-metrics') &&
    (await handleSpeechMetricsRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/voice/') && (await handleVoiceAuthRoutes(req, res, pathname)))
    return true;
  if (
    pathname.startsWith('/api/sponsored-identities') &&
    (await handleSponsoredIdentityRoutes(req, res, pathname))
  )
    return true;
  if (pathname.startsWith('/api/user') && (await handleUserRoutes(req, res, pathname, parsedUrl)))
    return true;
  if (pathname.startsWith('/api/waitlist') && (await handleWaitlistRoutes(req, res))) return true;
  if (
    pathname.startsWith('/api/habits') &&
    (await handleHabitRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  return false;
}

export async function handleCoreApiRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await handleOpsAndTrustRoutes(req, res, pathname, parsedUrl)) return true;
  return handleVoiceAndApprovalRoutes(req, res, pathname, parsedUrl);
}
