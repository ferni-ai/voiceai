/**
 * One per-user push socket: the connection, heartbeat and subscription
 * bookkeeping that /ws/insights and /ws/life-context each used to copy.
 *
 * One WebSocketServer on one path. A client offers a Firebase ID token in its
 * subprotocols (none valid: 401), gets a welcome, and may send ping, subscribe
 * and unsubscribe. Subscribe binds the uid verified at the upgrade, never one
 * the client sends, then calls `onSubscribe`; when a user's last socket
 * leaves, `onLastSubscriberGone` runs. Other types go to `onMessage`.
 *
 * @module services/communication/user-socket-hub
 */

import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { registerInterval, clearNamedInterval } from '../../utils/interval-manager.js';
import type { FallbackLogger } from '../../utils/safe-logger.js';
import {
  rejectUpgrade,
  selectWsProtocol,
  upgradePath,
  verifyUpgradeIdentity,
} from '../identity/ws-identity.js';

const HEARTBEAT_INTERVAL_MS = 30000;

interface ClientInfo {
  ws: WebSocket;
  /** Verified at the upgrade; the only user this socket may read. */
  uid: string;
  userId: string | null;
  subscribedAt: number | null;
}

export interface UserSocketHubOptions {
  /** Upgrade path, e.g. '/ws/insights'. */
  path: string;
  /** Name used in log lines, e.g. 'Insights'. */
  label: string;
  /** What the subscribe/unsubscribe log lines say the client follows, e.g. 'insights'. */
  topic: string;
  /** interval-manager name of the heartbeat. */
  heartbeatName: string;
  /** Text of the welcome message. */
  welcome: string;
  log: FallbackLogger;
  /** Runs on every subscribe, after the socket is registered (start monitoring, send state). */
  onSubscribe: (ws: WebSocket, userId: string) => void;
  /** Runs when a user's last subscribed socket unsubscribes or disconnects. */
  onLastSubscriberGone: (userId: string) => void;
  /** Any message type other than ping, subscribe and unsubscribe, with the bound uid. */
  onMessage: (ws: WebSocket, type: string, uid: string) => boolean;
  /** Formats an error for a log line (some callers log String(error)). */
  errorField?: (error: unknown) => unknown;
}

export interface UserSocketHub {
  init: (httpServer: Server) => WebSocketServer;
  server: () => WebSocketServer | null;
  send: (ws: WebSocket, data: unknown) => void;
  broadcastToUser: (userId: string, message: Record<string, unknown>) => void;
  stats: () => {
    connectedClients: number;
    subscribedUsers: number;
    userCounts: Record<string, number>;
  };
  /** Stops the heartbeat, closes every socket and forgets every client; `closeServer` also closes the server. */
  shutdown: (closeServer?: boolean) => void;
}

export function createUserSocketHub(opts: UserSocketHubOptions): UserSocketHub {
  return new SocketHub(opts);
}

class SocketHub implements UserSocketHub {
  private readonly clients = new Map<WebSocket, ClientInfo>();
  private readonly userSubscribers = new Map<string, Set<WebSocket>>();
  private wssInstance: WebSocketServer | null = null;
  private heartbeatRunning = false;
  private readonly log: FallbackLogger;
  private readonly errorField: (error: unknown) => unknown;

  constructor(private readonly opts: UserSocketHubOptions) {
    this.log = opts.log;
    this.errorField = opts.errorField ?? ((error: unknown) => error);
  }

  init(httpServer: Server): WebSocketServer {
    const wss = new WebSocketServer({
      noServer: true,
      handleProtocols: selectWsProtocol,
      // Per-message compression broke frames ("RSV1 must be clear") with Node 24 and some browsers.
      perMessageDeflate: false,
    });
    this.wssInstance = wss;
    // Other paths belong to other upgrade handlers: leave their sockets alone.
    httpServer.on('upgrade', (request, socket, head) => {
      if (upgradePath(request) !== this.opts.path) return;
      void verifyUpgradeIdentity(request).then((uid) => {
        if (!uid) return rejectUpgrade(socket);
        wss.handleUpgrade(request, socket, head, (ws) => this.onConnection(ws, uid));
      });
    });
    registerInterval(this.opts.heartbeatName, () => this.heartbeat(), HEARTBEAT_INTERVAL_MS);
    this.heartbeatRunning = true;
    return wss;
  }

  server(): WebSocketServer | null {
    return this.wssInstance;
  }

  send = (ws: WebSocket, data: unknown): void => {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(data));
    } catch (error) {
      this.log.warn({ error: this.errorField(error) }, 'Error sending to WebSocket client');
    }
  };

  broadcastToUser(userId: string, message: Record<string, unknown>): void {
    const subs = this.userSubscribers.get(userId);
    if (!subs || subs.size === 0) return;
    const text = JSON.stringify(message);
    subs.forEach((ws) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(text);
      } catch (error) {
        this.log.warn({ error: this.errorField(error) }, 'Error sending to WebSocket client');
      }
    });
  }

  stats(): {
    connectedClients: number;
    subscribedUsers: number;
    userCounts: Record<string, number>;
  } {
    const userCounts: Record<string, number> = {};
    this.userSubscribers.forEach((subs, userId) => {
      userCounts[userId] = subs.size;
    });
    return {
      connectedClients: this.clients.size,
      subscribedUsers: this.userSubscribers.size,
      userCounts,
    };
  }

  shutdown(closeServer = false): void {
    if (this.heartbeatRunning) {
      clearNamedInterval(this.opts.heartbeatName);
      this.heartbeatRunning = false;
    }
    this.clients.forEach((_info, ws) => {
      try {
        ws.close();
      } catch (error) {
        this.log.debug({ error: this.errorField(error) }, 'Error closing WebSocket on shutdown');
      }
    });
    this.clients.clear();
    this.userSubscribers.clear();
    if (closeServer && this.wssInstance) {
      this.wssInstance.close();
      this.wssInstance = null;
    }
  }

  private onConnection(ws: WebSocket, uid: string): void {
    this.clients.set(ws, { ws, uid, userId: null, subscribedAt: null });
    this.log.info(
      { clientCount: this.clients.size },
      `${this.opts.label} WebSocket client connected`
    );
    this.send(ws, {
      type: 'welcome',
      message: this.opts.welcome,
      timestamp: new Date().toISOString(),
    });
    ws.on('message', (message: Buffer) => this.onClientMessage(ws, message));
    ws.on('close', () => this.disconnect(ws));
    ws.on('error', (error: Error) => {
      this.log.warn({ error: this.errorField(error) }, `${this.opts.label} WebSocket client error`);
      this.disconnect(ws);
    });
  }

  /**
   * A userId in the message is ignored: everything acts on the uid verified at
   * the upgrade. Ignoring rather than rejecting a mismatch keeps clients that
   * send whatever local id they hold working, and reads nobody else.
   */
  private onClientMessage(ws: WebSocket, message: Buffer): void {
    try {
      const data = JSON.parse(message.toString()) as { type: string };
      const uid = this.clients.get(ws)?.uid;
      if (!uid) return;
      switch (data.type) {
        case 'ping':
          this.send(ws, { type: 'pong', timestamp: new Date().toISOString() });
          return;
        case 'subscribe':
          this.subscribe(ws, uid);
          return;
        case 'unsubscribe':
          this.unsubscribe(ws);
          return;
        default:
          if (!this.opts.onMessage(ws, data.type, uid)) {
            this.log.debug({ type: data.type }, 'Unknown message type');
          }
      }
    } catch (error) {
      this.log.debug({ error: this.errorField(error) }, 'Invalid message from client');
    }
  }

  private subscribe(ws: WebSocket, userId: string): void {
    if (!userId) {
      this.send(ws, {
        type: 'error',
        message: 'userId is required for subscription',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    const info = this.clients.get(ws);
    if (!info) return;
    info.userId = userId;
    info.subscribedAt = Date.now();
    let subs = this.userSubscribers.get(userId);
    if (!subs) {
      subs = new Set();
      this.userSubscribers.set(userId, subs);
    }
    subs.add(ws);
    this.opts.onSubscribe(ws, userId);
    this.log.info(
      { userId, subscribers: this.userSubscribers.get(userId)?.size },
      `Client subscribed to ${this.opts.topic}`
    );
  }

  private unsubscribe(ws: WebSocket): void {
    const info = this.clients.get(ws);
    if (!info?.userId) return;
    const { userId } = info;
    this.dropSubscriber(ws, userId);
    info.userId = null;
    info.subscribedAt = null;
    this.send(ws, { type: 'unsubscribed', timestamp: new Date().toISOString() });
    this.log.info({ userId }, `Client unsubscribed from ${this.opts.topic}`);
  }

  private disconnect(ws: WebSocket): void {
    const info = this.clients.get(ws);
    if (info?.userId) this.dropSubscriber(ws, info.userId);
    this.clients.delete(ws);
    this.log.info(
      { clientCount: this.clients.size },
      `${this.opts.label} WebSocket client disconnected`
    );
  }

  /** Drops `ws` from its user's subscribers, and runs onLastSubscriberGone if it was the last. */
  private dropSubscriber(ws: WebSocket, userId: string): void {
    const subs = this.userSubscribers.get(userId);
    if (!subs) return;
    subs.delete(ws);
    if (subs.size === 0) {
      this.userSubscribers.delete(userId);
      this.opts.onLastSubscriberGone(userId);
    }
  }

  /** Keeps sockets alive and drops ones that closed without a close or error event. */
  private heartbeat(): void {
    const beat = {
      type: 'heartbeat',
      timestamp: new Date().toISOString(),
      clientCount: this.clients.size,
    };
    const stale: WebSocket[] = [];
    this.clients.forEach((_info, ws) => {
      if (ws.readyState === WebSocket.OPEN) this.send(ws, beat);
      else stale.push(ws);
    });
    if (stale.length > 0) {
      this.log.info(
        { staleCount: stale.length, totalClients: this.clients.size },
        'Cleaning up stale WebSocket connections'
      );
      stale.forEach((ws) => this.disconnect(ws));
    }
  }
}
