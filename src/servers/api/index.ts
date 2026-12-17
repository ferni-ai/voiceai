/** UI/API Server: serves the frontend UI, provides API routes, and handles integrations. */

import './first-imports.js'; // log redaction, dotenv and prod-data guard, error reporting
import '../../utils/token-key-fingerprint-boot.js'; // which token key (kid only)
import '../../services/outreach/phone-hash-key-boot.js'; // which LOG_HASH_SECRET (fingerprint)
import http from 'http';
import { installProcessGuards } from './process-guards.js';
import { setCorsHeaders, handleCorsPreflightRequest } from '../shared/cors.js';
import { setRequestSecurityHeaders } from '../shared/security-headers.js';
import { addRequestId } from '../../utils/ddos-protection.js';
import { limitServerRequest } from '../../api/global-rate-limit.js';
import { bindVerifiedIdentity } from './request-identity.js';
import { respondOnRejection } from './request-failure.js';
import { runWithHttpTrace } from '../../observability/tracing/http-trace-context.js';
import { bindBodyLimitResponse } from '../../api/bounded-body.js';
import { listenAndStart } from './api-listen.js';
import { decideCallsAtStartup } from './call-availability.js';
import { handleStaticRoutes } from './static.js';
import { handleEngagementRoutes } from '../../api/engagement-routes.js';
import { handleGroupConversationRoutes } from '../../api/group-conversation-handler.js';
import {
  handleDDoSAndSecurityEndpoints,
  resolveRequestTarget,
  setupServerSecurityAndDDoS,
} from './bootstrap/http-security.js';
import { handleRouteError } from './bootstrap/route-helpers.js';
import { dispatchIntegrationRoutes } from './bootstrap/integration-routes.js';
import { dispatchEarlyFeatureRoutes } from './bootstrap/early-feature-routes.js';
import { dispatchApiRoutes } from './bootstrap/route-table.js';
import {
  createGracefulShutdown,
  initRealtimeWebSockets,
  registerShutdownSignals,
} from './bootstrap/lifecycle.js';

const PORT = parseInt(process.env.PORT || '3002', 10);
const LIVEKIT_URL = process.env.LIVEKIT_URL || '';
if (!decideCallsAtStartup()) process.exit(1);

const server = http.createServer((req, res) =>
  respondOnRejection(
    res,
    runWithHttpTrace(req, res, () => handleRequest(bindBodyLimitResponse(req, res), res))
  )
);

async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  addRequestId(req, res); // request ID for tracing
  setRequestSecurityHeaders(req, res); // HSTS, CSP, X-Frame-Options (by path), etc.
  setCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    handleCorsPreflightRequest(req, res);
    return;
  }

  await bindVerifiedIdentity(req); // identity from verified credentials only; see request-identity.ts
  const { parsedUrl, pathname } = resolveRequestTarget(req);

  if (handleDDoSAndSecurityEndpoints(req, res, pathname)) return;

  // Global limits: per signed-in person (verified uid), else per IP; /api/ and the
  // token/demo/Plaid routes outside it each have their own bucket
  if (limitServerRequest(req, res, pathname)) return;

  // Local routes & external integrations
  if (await dispatchIntegrationRoutes(req, res, pathname, parsedUrl)) return;

  // Engagement routes (must precede group-conversation routes)
  try {
    const engagementHandled = await handleEngagementRoutes(req, res, pathname, parsedUrl);
    if (engagementHandled) return;
  } catch (err) {
    handleRouteError(res, 'Engagement', err);
    return;
  }

  // Early isolated feature routes (insights, superhuman, visual storytelling, share/creative/games)
  if (await dispatchEarlyFeatureRoutes(req, res, pathname, parsedUrl)) return;

  // Group conversation routes (Team Roundtable, Conference Calls): an Express router
  try {
    if (pathname.startsWith('/api/group/') && (await handleGroupConversationRoutes(req, res))) {
      return;
    }
  } catch (err) {
    handleRouteError(res, 'Group conversation', err);
    return;
  }

  // Platform, core, voice/life, feature, and commerce/admin API routes
  if (await dispatchApiRoutes(req, res, pathname, parsedUrl)) return;

  // Static files fallback
  handleStaticRoutes(req, res, pathname);
}

const stopDDoSMonitoring = setupServerSecurityAndDDoS(server);
initRealtimeWebSockets(server);

// Background senders start only with API_BACKGROUND_SENDERS on (default); see api-listen.ts.
listenAndStart(server, { port: PORT, livekitUrl: LIVEKIT_URL });

const gracefulShutdown = createGracefulShutdown(server, stopDDoSMonitoring);
registerShutdownSignals(gracefulShutdown);

// A stray rejection is reported and survived; a thrown error drains, then exits (#2914).
installProcessGuards({ server });

// Export for gateway and static-file consumers
export { server, gracefulShutdown, stopDDoSMonitoring };
export { serveStaticFile } from './static.js';
