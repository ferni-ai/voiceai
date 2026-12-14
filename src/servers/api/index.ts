/** UI/API Server: serves the frontend UI, provides API routes, and handles integrations. */

import './first-imports.js'; // log redaction, dotenv and prod-data guard, error reporting
import '../../utils/token-key-fingerprint-boot.js'; // which token key (kid only)
import '../../services/outreach/phone-hash-key-boot.js'; // which LOG_HASH_SECRET (fingerprint)
import http from 'http';
import { createLogger } from '../../utils/safe-logger.js';
import { installProcessGuards } from './process-guards.js';

const log = createLogger({ module: 'APIServer' });

// Shared middleware & lifecycle utilities
import { setCorsHeaders, handleCorsPreflightRequest } from '../shared/cors.js';
import { setRequestSecurityHeaders } from '../shared/security-headers.js';
import { customSiteSubdomain } from '../shared/custom-site-host.js';
import {
  addRequestId,
  handleHealthEndpoint,
  handleSecurityMonitoring,
  hardenServer,
  registerDDoSAlertCallback,
  startDDoSMonitoring,
} from '../../utils/ddos-protection.js';
import { notifyDDoSAlert } from '../../services/slack-notifications.js';
import { limitServerRequest } from '../../api/global-rate-limit.js';
import { bindVerifiedIdentity } from './request-identity.js';
import { respondOnRejection } from './request-failure.js';
import { bindBodyLimitResponse } from '../../api/bounded-body.js';
import { listenAndStart } from './api-listen.js';
import { decideCallsAtStartup } from './call-availability.js';

// Modular route dispatchers
import { handleLocalApiRoutes } from './local-route-mounts.js';
import { handleEngagementApiRoutes } from './api-routes-engagement.js';
import { handleCoreApiRoutes } from './api-routes-core.js';
import { handlePlatformApiRoutes } from './api-routes-platform.js';
import { handleAdminAndBillingRoutes } from './api-routes-billing.js';
import { handleStaticRoutes, serveStaticFile } from './static.js';
void serveStaticFile;

// Service shutdown hooks
import { shutdownWearablesRoutes } from './routes/index.js';
import { shutdown as shutdownSpotify } from './services/spotify.js';
import { shutdown as shutdownPlaid } from './services/plaid.js';
import { shutdown as shutdownDemoSessions } from './services/demo-sessions.js';
import { shutdown as shutdownTokenRoutes } from './routes/token.js';
import { shutdown as shutdownGoogleCalendar } from '../token/oauth/google-calendar.js';
import { shutdown as shutdownSpotifyLinks } from '../token/oauth/spotify.js';
import { shutdownPersistence } from '../../services/persistence/index.js';
import { stopPolling as shutdownApplePolling } from '../../services/calendar/polling/index.js';
import { stopScheduler as stopProactiveScheduler } from '../../services/outreach/proactive-scheduler.js';

// WebSocket servers
import {
  initInsightsWebSocket,
  shutdownInsightsWebSocket,
} from '../../services/insights-websocket.js';
import {
  initLifeContextWebSocket,
  shutdownLifeContextWebSocket,
} from '../../services/life-context-websocket.js';
import {
  initUserEventsWebSocket,
  shutdownUserEventsWebSocket,
} from '../../services/user-events-websocket.js';

const PORT = parseInt(process.env.PORT || '3002', 10);
const LIVEKIT_URL = process.env.LIVEKIT_URL || '';
if (!decideCallsAtStartup()) process.exit(1);

const server = http.createServer((req, res) =>
  respondOnRejection(res, handleRequest(bindBodyLimitResponse(req, res), res))
);

async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  addRequestId(req, res);
  setRequestSecurityHeaders(req, res);

  setCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    handleCorsPreflightRequest(req, res);
    return;
  }

  await bindVerifiedIdentity(req);
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let pathname = parsedUrl.pathname;

  // Subdomain routing for *.ferni.ai custom agent sites
  const host = req.headers.host || '';
  const subdomain = customSiteSubdomain(host);
  if (subdomain) {
    pathname = `/sites/${subdomain}${pathname === '/' ? '' : pathname}`;
    log.debug({ host, subdomain, rewrittenPath: pathname }, 'Subdomain routing');
  }

  if (handleHealthEndpoint(req, res, pathname, 'bogle-ui')) return;
  if (handleSecurityMonitoring(req, res, pathname)) return;
  if (limitServerRequest(req, res, pathname)) return;

  if (await handleLocalApiRoutes(req, res, pathname, parsedUrl)) return;

  try {
    if (await handleEngagementApiRoutes(req, res, pathname, parsedUrl)) return;
    if (await handleCoreApiRoutes(req, res, pathname, parsedUrl)) return;
    if (await handlePlatformApiRoutes(req, res, pathname, parsedUrl)) return;
    if (await handleAdminAndBillingRoutes(req, res, pathname, parsedUrl)) return;
  } catch (err) {
    log.error({ error: String(err) }, 'API route error');
    if (!res.writableEnded) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
    return;
  }

  handleStaticRoutes(req, res, pathname);
}

hardenServer(server);

initInsightsWebSocket(server);
log.info('Insights WebSocket server initialized on /ws/insights');

initLifeContextWebSocket(server);
log.info('Life Context WebSocket server initialized on /ws/life-context');

initUserEventsWebSocket(server);
log.info('User Events WebSocket server initialized on /ws/user-events');

registerDDoSAlertCallback(async (details) => {
  await notifyDDoSAlert(details);
});

const stopDDoSMonitoring = startDDoSMonitoring('ui-server', 30_000);

// Background senders start only with API_BACKGROUND_SENDERS on (default); see api-listen.ts.
listenAndStart(server, { port: PORT, livekitUrl: LIVEKIT_URL });

// ============================================================================
// GRACEFUL SHUTDOWN
// ============================================================================

async function gracefulShutdown(): Promise<void> {
  log.info('Initiating graceful shutdown...');
  server.close();
  stopDDoSMonitoring();

  shutdownInsightsWebSocket();
  shutdownLifeContextWebSocket();
  shutdownUserEventsWebSocket();
  stopProactiveScheduler();

  try {
    await Promise.all([
      shutdownSpotify(),
      shutdownPlaid(),
      shutdownDemoSessions(),
      shutdownTokenRoutes(),
      shutdownGoogleCalendar(),
      shutdownSpotifyLinks(),
      Promise.resolve(shutdownApplePolling()),
      Promise.resolve(shutdownWearablesRoutes()),
    ]);
    log.info('Services shutdown complete');

    await shutdownPersistence();
    log.info('Persistence shutdown complete');
  } catch (err) {
    log.error({ error: (err as Error).message }, 'Error during shutdown');
  }

  process.exit(0);
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    log.info(`Received ${signal}, shutting down gracefully...`);
    gracefulShutdown().catch((err) => {
      log.error({ error: (err as Error).message }, 'Shutdown error');
      process.exit(1);
    });
  });
}

installProcessGuards({ server });

export { server, gracefulShutdown, stopDDoSMonitoring };
