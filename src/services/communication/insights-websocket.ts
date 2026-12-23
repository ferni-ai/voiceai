/**
 * Insights WebSocket Server
 *
 * Provides real-time WebSocket streaming of cross-persona insight updates.
 * Connects to the InsightsBroadcast service and streams events to clients.
 *
 * Usage:
 * - Client connects to ws://localhost:8080/ws/insights, offering subprotocols
 *   ['ferni.v1', 'bearer.<Firebase ID token>']
 *   (no valid token: the upgrade is refused with 401)
 * - Client sends { type: 'subscribe' } to receive updates for the verified user
 * - Server streams insight events as JSON
 * - Client can send ping messages to keep connection alive
 *
 * @module services/insights-websocket
 */

import type { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { getLogger } from '../../utils/safe-logger.js';
import {
  getInsightsBroadcast,
  type InsightBroadcastEvent,
  startInsightMonitoring,
  stopInsightMonitoring,
} from './insights-broadcast.js';
import { getProactiveInsights, generateTeamStatus } from '../cross-persona-insights.js';
import { toClientInsight } from '../cross-persona/insight-wire-format.js';
import { createUserSocketHub } from './user-socket-hub.js';

const log = getLogger();

const hub = createUserSocketHub({
  path: '/ws/insights',
  label: 'Insights',
  topic: 'insights',
  heartbeatName: 'insights-websocket-heartbeat',
  welcome: 'Connected to Ferni Team Insights',
  log,
  onSubscribe: (ws, userId) => {
    startInsightMonitoring(userId);
    sendCurrentState(ws, userId).catch((error: unknown) => {
      log.error({ error, userId }, 'Unhandled error sending initial state');
    });
  },
  onLastSubscriberGone: stopInsightMonitoring,
  onMessage: (ws, type, uid) => {
    if (type !== 'scan') return false;
    handleScanRequest(ws, uid).catch((error: unknown) => {
      log.error({ error, userId: uid }, 'Unhandled error in scan request');
    });
    return true;
  },
});
const safeSend = hub.send;

// Store broadcast subscription unsubscribe function to prevent memory leak
let broadcastUnsubscribe: (() => void) | null = null;

/**
 * Get the WebSocket server instance (for combined upgrade handling)
 */
export function getInsightsWebSocketServer(): WebSocketServer | null {
  return hub.server();
}

/**
 * Initialize WebSocket server for insights streaming
 * Uses noServer: true to allow manual upgrade handling for multiple WebSocket servers
 */
export function initInsightsWebSocket(httpServer: Server): WebSocketServer {
  const wss = hub.init(httpServer);
  log.info('Insights WebSocket server initialized on /ws/insights');

  broadcastUnsubscribe = getInsightsBroadcast().subscribe((event: InsightBroadcastEvent) => {
    hub.broadcastToUser(event.userId, {
      type: 'event',
      // Clients read the same shape GET /api/team-insights returns.
      event: {
        ...event,
        insight: event.insight && toClientInsight(event.insight),
        insights: event.insights?.map(toClientInsight),
      },
      timestamp: new Date().toISOString(),
    });
  });

  return wss;
}

/**
 * Handle scan request
 */
async function handleScanRequest(ws: WebSocket, userId: string): Promise<void> {
  if (!userId) {
    safeSend(ws, {
      type: 'error',
      message: 'userId is required for scan',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  try {
    const insights = await getInsightsBroadcast().triggerScan(userId);
    const teamStatus = await generateTeamStatus(userId);

    safeSend(ws, {
      type: 'scan_result',
      userId,
      insights: insights.map(toClientInsight),
      teamStatus,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    log.error({ error, userId }, 'Error handling scan request');
    safeSend(ws, {
      type: 'error',
      message: 'Failed to scan insights',
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Send current state to a client
 */
async function sendCurrentState(ws: WebSocket, userId: string): Promise<void> {
  try {
    const insights = getProactiveInsights(userId);
    // Before the first await: the subscribe's first scan diffs against the known set, and
    // these are about to reach the client, so the scan must not push them again as new.
    getInsightsBroadcast().markKnown(
      userId,
      insights.map((i) => i.id)
    );
    const teamStatus = await generateTeamStatus(userId);

    safeSend(ws, {
      type: 'initial_state',
      userId,
      insights: insights.map(toClientInsight),
      teamStatus,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    log.error({ error, userId }, 'Error sending current state');
  }
}

/**
 * Shutdown insights WebSocket service
 */
export function shutdownInsightsWebSocket(): void {
  // Unsubscribe from broadcast to prevent memory leak
  if (broadcastUnsubscribe) {
    broadcastUnsubscribe();
    broadcastUnsubscribe = null;
  }

  // Stop all monitoring
  getInsightsBroadcast().shutdown();

  hub.shutdown();

  log.info('Insights WebSocket shutdown complete');
}
