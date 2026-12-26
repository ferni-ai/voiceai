/**
 * Engagement API Routes
 *
 * > "We believe in making AI human, and the decisions we make will reflect that."
 *
 * Main router for engagement endpoints. Handlers are organized into modular files
 * in the routes/ directory for better maintainability.
 *
 * REST endpoints:
 * - GET /api/conversations - Conversation history
 * - GET /api/analytics/user - User progress analytics
 * - GET /api/predictions - User predictions
 * - POST /api/predictions/:id/actuals - Update prediction actuals
 * - GET /api/cognitive/memories - What I've learned
 * - DELETE /api/cognitive/memories/:id - Forget a memory
 * - GET /api/rituals - User rituals
 * - POST /api/rituals - Create a ritual
 * - DELETE /api/rituals/:id - Delete a ritual
 * - POST /api/rituals/:id/complete - Complete a ritual
 * - GET /api/huddles - Team huddles
 * - GET /api/export/categories - Exportable data categories
 * - POST /api/export - Export user data
 * - DELETE /api/export/all - GDPR data deletion
 * - GET /api/relationship/progress - Relationship progress
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { optionalAuthAsync, rateLimit } from './auth-middleware.js';
import { API_ERRORS } from './error-messages.js';
import { getUserId, handleCorsPreflightIfNeeded, sendError } from './helpers.js';
import { GROUP_TWILIO_CALLBACK_PATHS } from './twilio-callback-signature.js';

// Import modular route handlers
import { handleAnalyticsRoutes } from './routes/analytics.js';
import { handleConversationsRoutes } from './routes/conversations.js';
import { handleConversationThreadsRoutes } from './routes/conversation-threads.js';
import { handleCommitmentsRoutes } from './routes/commitments.js';
import { handleDataRoutes } from './routes/data.js';
import { handleGamesRoutes } from './routes/games.js';
import { handleGroupCoachingRoutes } from './routes/group-coaching.js';
import { handleGrowthRoutes } from './routes/growth.js';
import { handleMemoriesRoutes } from './routes/memories.js';
import { handleRememberedRoutes } from './routes/remembered.js';
import { handleCallRememberedRoute } from './routes/call-remembered.js';
import { handleKnownRoutes } from './routes/known.js';
import { handleFocusRoute } from './routes/focus.js';
import { handleCapabilitiesRoute } from './routes/capabilities.js';
import { handlePromisesRoutes } from './routes/promises.js';
import { handlePredictionsRoutes } from './routes/predictions.js';
import { handleRelationshipRoutes } from './routes/relationship.js';
import { handleRitualsRoutes } from './routes/rituals.js';
import { handleSkyCheckRoutes } from './routes/sky-check.js';
import { handleTeamRoutes } from './routes/team.js';
import { handleTeamInsightsRoutes } from './routes/team-insights.js';
import { handleLifeContextRoutes } from './life-context-routes.js';
import { handleQuizRoutes } from './routes/quiz.js';
import { handleSemanticIntelligenceRoutes } from './semantic-intelligence-routes.js';
import { handleVideoSessionRoutes } from './routes/video-sessions.js';
import { handleWearableRoutes } from './routes/wearable.js';
import {
  handleFollowThroughUpcoming,
  isFollowThroughUpcomingRoute,
} from './follow-through-upcoming-route.js';
import { handleOnIt, isOnItRoute } from './on-it-route.js';
import { handleKeepsakes, isKeepsakesRoute } from './keepsakes-route.js';
import { handleHomeRoute, isHomeRoute } from './home/home-route.js';

// Route prefixes handled by this module (for early bailout)
const ENGAGEMENT_ROUTE_PREFIXES = [
  '/api/conversations',
  '/api/commitments', // Better Than Human - track commitments
  '/api/analytics',
  '/api/predictions',
  '/api/rituals',
  '/api/cognitive',
  '/api/memories', // Memory Lane - on this day
  '/api/huddles',
  '/api/export',
  '/api/relationship',
  '/api/games',
  '/api/sky-check',
  '/api/insights', // Pattern insights
  '/api/journal', // Growth journal
  '/api/quiz', // Knowledge quiz
  '/api/video',
  '/api/wearable',
  '/api/group',
  '/api/team-insights',
  '/api/life-context',
  '/api/semantic-intelligence',
  '/api/promises', // What Ferni is following through on (PROMISES_PANEL)
  '/api/capabilities', // Public web<->server feature capability negotiation
  '/api/me/focus', // Quiet while you focus (FOCUS_HOLD, per person)
];

// Routes under engagement prefixes that are handled publicly or downstream without
// requiring engagement-router pre-authentication.
const ENGAGEMENT_PASSTHROUGH_PATHS = new Set([
  '/api/analytics/health',
  '/api/journal/prompt',
  '/api/journal/prompts',
]);

/**
 * Check if a pathname matches an engagement route prefix
 */
function isEngagementRoute(pathname: string): boolean {
  // Twilio's conference-call callbacks carry a signature, not a user: the group
  // router (group-conversation-routes.ts) admits them on that signature alone.
  if (GROUP_TWILIO_CALLBACK_PATHS.has(pathname)) return false;
  if (ENGAGEMENT_PASSTHROUGH_PATHS.has(pathname)) return false;
  // Flag off, the follow-through list isn't claimed, so it 404s like any unknown path
  if (isFollowThroughUpcomingRoute(pathname)) return true;
  // Same for "Ferni's on it" (FERNI_ON_IT)
  if (isOnItRoute(pathname)) return true;
  // And for keepsakes (KEEPSAKE_ARTIFACTS)
  if (isKeepsakesRoute(pathname)) return true;
  // And for the native Home Screen greeting (API_HOME)
  if (isHomeRoute(pathname)) return true;
  return ENGAGEMENT_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Handle engagement API routes
 * @returns true if route was handled
 */
export async function handleEngagementRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  // EARLY BAILOUT: Don't process routes we don't handle
  // This prevents auth errors for routes like /api/agents
  if (!isEngagementRoute(pathname)) {
    return false;
  }

  // Handle CORS preflight
  if (handleCorsPreflightIfNeeded(req, res)) {
    return true;
  }

  // Apply rate limiting (100 requests per minute per IP)
  if (rateLimit(req, res, { maxRequests: 100, windowMs: 60000, keyPrefix: 'engagement' })) {
    return true; // Rate limited
  }

  // Public server capability flags (no caller identity required)
  if (handleCapabilitiesRoute(req, res, pathname)) {
    return true;
  }

  // A verified caller is required: getUserId no longer takes ?userId= as one.
  // The handlers below read the user back with requireUserId / requireAuth.
  const auth = await optionalAuthAsync(req);
  const userId = auth?.userId || getUserId(req, parsedUrl);
  if (!userId) {
    sendError(res, API_ERRORS.USER_ID_REQUIRED, 401);
    return true;
  }

  // Store userId in request for handlers to use
  // This normalizes Firebase UID vs device ID for downstream handlers
  if (auth) {
    // SECURITY: Set x-firebase-uid for handlers (preferred over x-user-id)
    (req.headers as Record<string, string | string[] | undefined>)['x-firebase-uid'] = auth.userId;
  }

  // Delegate to modular route handlers
  // Each handler returns true if it handled the route, false otherwise

  // Conversations
  if (await handleConversationsRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Conversation Threads (Better Than Human - track ongoing topics)
  if (await handleConversationThreadsRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Commitments (Better Than Human - never forget what you said you'd do)
  if (await handleCommitmentsRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // What Ferni's holding (follow-through-upcoming-route.ts)
  if (await handleFollowThroughUpcoming(req, res, pathname)) {
    return true;
  }

  // What Ferni is holding and doing, "Ferni's on it" (on-it-route.ts)
  if (await handleOnIt(req, res, pathname)) {
    return true;
  }

  // Keepsake artifacts: "What shifted today" cards & monthly becoming letters (keepsakes-route.ts)
  if (await handleKeepsakes(req, res, pathname)) {
    return true;
  }

  // Home Screen greeting for native apps (home/home-route.ts, behind API_HOME)
  if (await handleHomeRoute(req, res, pathname)) {
    return true;
  }

  // Analytics
  if (await handleAnalyticsRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Predictions
  if (await handlePredictionsRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Rituals
  if (await handleRitualsRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // What Ferni kept from the call that just ended (the app's "I'll remember" card)
  if (await handleCallRememberedRoute(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Cognitive Memories
  if (await handleMemoriesRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // What Ferni remembers: the facts recall reads, to see, forget or correct
  if (await handleRememberedRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // What Ferni knows, every store in one view (MEMORY_VIEW=on)
  if (await handleKnownRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // The person's iOS Focus: hold what Ferni starts until it ends (FOCUS_HOLD)
  if (await handleFocusRoute(req, res, pathname)) {
    return true;
  }

  // What Ferni is following through on, and what happened (PROMISES_PANEL=on)
  if (await handlePromisesRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Team/Huddles
  if (await handleTeamRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Data Export/Delete
  if (await handleDataRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Relationship Progress
  if (await handleRelationshipRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Games (Music insights, dashboard data)
  if (await handleGamesRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Sky Check (Daily check-in / emotional weather)
  if (await handleSkyCheckRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Growth Visibility (User progress insights)
  if (await handleGrowthRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Video Sessions (Multi-modal)
  if (await handleVideoSessionRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Wearable Integration (Health data)
  if (await handleWearableRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Group Coaching (Multi-participant sessions)
  if (await handleGroupCoachingRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Team Insights (Cross-persona intelligence)
  if (await handleTeamInsightsRoutes(req, res, pathname)) {
    return true;
  }

  // Life Context (Phase 6 Cross-Domain Synthesis)
  if (await handleLifeContextRoutes(req, res, pathname)) {
    return true;
  }

  // Semantic Intelligence (Better Than Human - "What I've Noticed")
  if (await handleSemanticIntelligenceRoutes(req, res, pathname)) {
    return true;
  }

  // Knowledge Quiz ("How Well Do You Know Me?")
  if (await handleQuizRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  // Route not handled
  return false;
}
