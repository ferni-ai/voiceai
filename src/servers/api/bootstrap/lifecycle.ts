/**
 * API server realtime WebSocket wiring and graceful shutdown lifecycle registry.
 *
 * @module servers/api/bootstrap/lifecycle
 */

import type http from 'http';
import { createLogger } from '../../../utils/safe-logger.js';
import { shutdownWearablesRoutes } from '../routes/index.js';
import { shutdown as shutdownSpotify } from '../services/spotify.js';
import { shutdown as shutdownPlaid } from '../services/plaid.js';
import { shutdown as shutdownDemoSessions } from '../services/demo-sessions.js';
import { shutdown as shutdownTokenRoutes } from '../routes/token.js';
import { shutdown as shutdownGoogleCalendar } from '../../token/oauth/google-calendar.js';
import { shutdown as shutdownSpotifyLinks } from '../../token/oauth/spotify.js';
import { shutdownPersistence } from '../../../services/persistence/index.js';
import { stopPolling as shutdownApplePolling } from '../../../services/calendar/polling/index.js';
import { stopScheduler as stopProactiveScheduler } from '../../../services/outreach/proactive-scheduler.js';
import {
  initInsightsWebSocket,
  shutdownInsightsWebSocket,
} from '../../../services/insights-websocket.js';
import {
  initLifeContextWebSocket,
  shutdownLifeContextWebSocket,
} from '../../../services/life-context-websocket.js';
import {
  initUserEventsWebSocket,
  shutdownUserEventsWebSocket,
} from '../../../services/user-events-websocket.js';

const log = createLogger({ module: 'APIServer' });

/**
 * Attaches all noServer WebSocket servers (insights, life-context, user-events) to the HTTP server.
 */
export function initRealtimeWebSockets(server: http.Server): void {
  initInsightsWebSocket(server);
  log.info('Insights WebSocket server initialized on /ws/insights');

  initLifeContextWebSocket(server);
  log.info('Life Context WebSocket server initialized on /ws/life-context');

  initUserEventsWebSocket(server);
  log.info('User Events WebSocket server initialized on /ws/user-events');
}

/**
 * Builds the graceful shutdown handler that drains connections, closes WebSockets,
 * stops schedulers and services in parallel, and shuts down persistence last.
 */
export function createGracefulShutdown(
  server: http.Server,
  stopDDoSMonitoring: () => void
): () => Promise<void> {
  return async function gracefulShutdown(): Promise<void> {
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

      // Shutdown persistence LAST - allows other services to persist final state
      await shutdownPersistence();
      log.info('Persistence shutdown complete');
    } catch (err) {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        'Error during shutdown'
      );
    }

    process.exit(0);
  };
}

/**
 * Registers SIGTERM and SIGINT handlers to trigger graceful shutdown.
 */
export function registerShutdownSignals(gracefulShutdown: () => Promise<void>): void {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      log.info(`Received ${signal}, shutting down gracefully...`);
      gracefulShutdown().catch((err) => {
        log.error({ error: err instanceof Error ? err.message : String(err) }, 'Shutdown error');
        process.exit(1);
      });
    });
  }
}
