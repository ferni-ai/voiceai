/**
 * Life Context WebSocket Server
 *
 * Provides real-time WebSocket streaming of cross-domain life context updates.
 * Connects to the LifeContextBroadcast service and streams events to clients.
 *
 * Usage:
 * - Client connects to ws://localhost:PORT/ws/life-context, offering subprotocols
 *   ['ferni.v1', 'bearer.<Firebase ID token>']
 *   (no valid token: the upgrade is refused with 401)
 * - Client sends { type: 'subscribe' } to receive updates for the verified user
 * - Server streams life context events as JSON
 * - Client can send ping messages to keep connection alive
 *
 * @module services/life-context-websocket
 */

import type { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { createLogger } from '../../utils/safe-logger.js';
import {
  lifeContextBroadcast,
  type LifeContextBroadcastEvent,
  startLifeContextMonitoring,
  stopLifeContextMonitoring,
  getLifeContextSnapshot,
} from './life-context-broadcast.js';
import { generateSynthesisTriggers } from '../../intelligence/triggers/index.js';
import { createUserSocketHub } from './user-socket-hub.js';

const log = createLogger({ module: 'LifeContextWebSocket' });

const hub = createUserSocketHub({
  path: '/ws/life-context',
  label: 'Life Context',
  topic: 'life context',
  heartbeatName: 'life-context-websocket-heartbeat',
  welcome: 'Connected to Ferni Life Context',
  log,
  errorField: String,
  onSubscribe: (ws, userId) => {
    startLifeContextMonitoring(userId);
    sendCurrentState(ws, userId).catch((error: unknown) => {
      log.error({ error, userId }, 'Unhandled error sending initial state');
    });
  },
  onLastSubscriberGone: stopLifeContextMonitoring,
  onMessage: (ws, type, uid) => {
    if (type !== 'refresh') return false;
    handleRefreshRequest(ws, uid).catch((error: unknown) => {
      log.error({ error, userId: uid }, 'Unhandled error in refresh request');
    });
    return true;
  },
});
const safeSend = hub.send;

// Store broadcast subscription unsubscribe function
let broadcastUnsubscribe: (() => void) | null = null;

/**
 * Get the WebSocket server instance (for combined upgrade handling)
 */
export function getLifeContextWebSocketServer(): WebSocketServer | null {
  return hub.server();
}

/**
 * Initialize WebSocket server for life context streaming
 * Uses noServer: true to allow manual upgrade handling for multiple WebSocket servers
 */
export function initLifeContextWebSocket(httpServer: Server): WebSocketServer {
  const wss = hub.init(httpServer);
  log.info('Life Context WebSocket server initialized on /ws/life-context');

  // Subscribe to broadcast events and store unsubscribe function for cleanup
  broadcastUnsubscribe = lifeContextBroadcast.subscribe((event: LifeContextBroadcastEvent) => {
    hub.broadcastToUser(event.userId, {
      type: event.type,
      userId: event.userId,
      snapshot: event.snapshot
        ? {
            overallLoadScore: event.snapshot.overallLoadScore,
            wellbeingScore: event.snapshot.wellbeingScore,
            stressIndicators: event.snapshot.stressIndicators,
            patterns: event.snapshot.patterns,
            createdAt: event.snapshot.createdAt.toISOString(),
          }
        : undefined,
      trigger: event.trigger,
      triggers: event.triggers,
      scanDuration: event.scanDuration,
      timestamp: new Date().toISOString(),
    });
  });

  return wss;
}

/**
 * Handle refresh request - trigger a new scan
 */
async function handleRefreshRequest(ws: WebSocket, userId: string): Promise<void> {
  if (!userId) {
    safeSend(ws, {
      type: 'error',
      message: 'userId is required for refresh',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  try {
    const snapshot = await lifeContextBroadcast.triggerScan(userId);

    if (!snapshot) {
      safeSend(ws, {
        type: 'refresh_result',
        userId,
        success: false,
        message: 'No life context data available',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const triggers = generateSynthesisTriggers(snapshot);

    safeSend(ws, {
      type: 'refresh_result',
      userId,
      success: true,
      snapshot: {
        overallLoadScore: snapshot.overallLoadScore,
        wellbeingScore: snapshot.wellbeingScore,
        stressIndicators: snapshot.stressIndicators,
        patterns: snapshot.patterns,
        createdAt: snapshot.createdAt.toISOString(),
      },
      triggers: triggers.map((t) => ({
        id: t.id,
        category: t.category,
        suggestedResponse: t.suggestedResponse,
        reasoning: t.reasoning,
        confidence: t.confidence,
        priority: t.priority,
        contributingDomains: t.contributingDomains,
        recommendedPersona: t.recommendedPersona,
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    log.error({ error: String(error), userId }, 'Error handling refresh request');
    safeSend(ws, {
      type: 'error',
      message: 'Failed to refresh life context',
      timestamp: new Date().toISOString(),
    });
  }
}

/**
 * Send current state to a client
 */
async function sendCurrentState(ws: WebSocket, userId: string): Promise<void> {
  try {
    const snapshot = getLifeContextSnapshot(userId);

    if (!snapshot) {
      // No cached snapshot, trigger a scan
      const newSnapshot = await lifeContextBroadcast.triggerScan(userId);
      if (!newSnapshot) {
        safeSend(ws, {
          type: 'initial_state',
          userId,
          snapshot: null,
          triggers: [],
          message: 'No life context data available yet',
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const triggers = generateSynthesisTriggers(newSnapshot);

      safeSend(ws, {
        type: 'initial_state',
        userId,
        snapshot: {
          overallLoadScore: newSnapshot.overallLoadScore,
          wellbeingScore: newSnapshot.wellbeingScore,
          stressIndicators: newSnapshot.stressIndicators,
          patterns: newSnapshot.patterns,
          createdAt: newSnapshot.createdAt.toISOString(),
        },
        triggers: triggers.map((t) => ({
          id: t.id,
          category: t.category,
          suggestedResponse: t.suggestedResponse,
          reasoning: t.reasoning,
          confidence: t.confidence,
          priority: t.priority,
          contributingDomains: t.contributingDomains,
          recommendedPersona: t.recommendedPersona,
        })),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const triggers = generateSynthesisTriggers(snapshot);

    safeSend(ws, {
      type: 'initial_state',
      userId,
      snapshot: {
        overallLoadScore: snapshot.overallLoadScore,
        wellbeingScore: snapshot.wellbeingScore,
        stressIndicators: snapshot.stressIndicators,
        patterns: snapshot.patterns,
        createdAt: snapshot.createdAt.toISOString(),
      },
      triggers: triggers.map((t) => ({
        id: t.id,
        category: t.category,
        suggestedResponse: t.suggestedResponse,
        reasoning: t.reasoning,
        confidence: t.confidence,
        priority: t.priority,
        contributingDomains: t.contributingDomains,
        recommendedPersona: t.recommendedPersona,
      })),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    log.error({ error: String(error), userId }, 'Error sending current state');
  }
}

/**
 * Get current connection stats
 */
export function getLifeContextWebSocketStats(): {
  connectedClients: number;
  subscribedUsers: number;
  userCounts: Record<string, number>;
} {
  return hub.stats();
}

/**
 * Shutdown life context WebSocket service
 */
export function shutdownLifeContextWebSocket(): void {
  // Unsubscribe from broadcast events (prevent memory leak)
  if (broadcastUnsubscribe) {
    broadcastUnsubscribe();
    broadcastUnsubscribe = null;
  }

  // Stop all monitoring
  lifeContextBroadcast.shutdown();

  hub.shutdown(true);

  log.info('Life Context WebSocket shutdown complete');
}
