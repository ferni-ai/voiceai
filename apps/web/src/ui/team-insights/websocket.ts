/**
 * Team Insights WebSocket Client
 *
 * Manages real-time insight WebSocket connections, exponential backoff
 * reconnects, and fallback to polling when WebSocket is unavailable.
 *
 * @module team-insights/websocket
 */

import { openAuthedWebSocket } from '../../services/authed-websocket.service.js';
import { parseTeamInsights } from '../../services/cross-team-insight-mapper.js';
import type { TeamInsight } from '../../types/team-insight.js';
import { createLogger } from '../../utils/logger.js';
import type { TeamInsightsPanelState, WebSocketMessage } from './types.js';

const log = createLogger('TeamInsightsUI');
const WS_MAX_RECONNECT_ATTEMPTS = 5;
const WS_RECONNECT_DELAY_MS = 3000;

export interface TeamInsightsSocketHooks {
  state: TeamInsightsPanelState;
  getUserId: () => string | null;
  onRenderList: () => void;
  onUpdateBadge: () => void;
  onShowNotification: (insight: TeamInsight) => void;
  onFallbackToPolling: () => void;
}

export function isWebSocketSupported(): boolean {
  if (!('WebSocket' in window)) return false;
  if (window.location.hostname === 'localhost') return true;
  return false;
}

function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const isDev = import.meta.env.DEV;
  const host = isDev ? 'localhost:3002' : window.location.host;
  return `${protocol}//${host}/ws/insights`;
}

export class TeamInsightsSocketClient {
  private websocket: WebSocket | null = null;
  private reconnectAttempts = 0;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly hooks: TeamInsightsSocketHooks;

  constructor(hooks: TeamInsightsSocketHooks) {
    this.hooks = hooks;
  }

  async connect(): Promise<void> {
    if (this.websocket?.readyState === WebSocket.OPEN) {
      log.debug('WebSocket already connected');
      return;
    }

    try {
      log.debug('Connecting to insights WebSocket...');
      this.websocket = await openAuthedWebSocket(getWebSocketUrl());

      this.websocket.onopen = () => {
        log.info('Insights WebSocket connected');
        this.reconnectAttempts = 0;

        const userId = this.hooks.getUserId();
        if (userId && this.websocket?.readyState === WebSocket.OPEN) {
          this.websocket.send(JSON.stringify({ type: 'subscribe', userId }));
        }
      };

      this.websocket.onmessage = (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data as string) as WebSocketMessage;
          this.handleMessage(data);
        } catch (err) {
          log.debug({ error: String(err) }, 'Failed to parse WebSocket message');
        }
      };

      this.websocket.onclose = (event) => {
        log.debug({ code: event.code, reason: event.reason }, 'WebSocket closed');
        this.websocket = null;
        this.scheduleReconnect();
      };

      this.websocket.onerror = () => {
        log.warn('WebSocket error');
      };
    } catch (err) {
      log.warn({ error: String(err) }, 'Failed to create WebSocket connection');
    }
  }

  disconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    if (this.websocket) {
      this.websocket.onclose = null;
      this.websocket.close();
      this.websocket = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= WS_MAX_RECONNECT_ATTEMPTS) {
      log.warn('Max WebSocket reconnect attempts reached, falling back to polling');
      this.hooks.onFallbackToPolling();
      return;
    }

    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
    }

    const delay = WS_RECONNECT_DELAY_MS * Math.pow(2, this.reconnectAttempts);
    log.debug({ attempt: this.reconnectAttempts, delay }, 'Scheduling WebSocket reconnect');

    this.reconnectTimeout = setTimeout(() => {
      this.reconnectAttempts++;
      void this.connect();
    }, delay);
  }

  private handleMessage(message: WebSocketMessage): void {
    const { state } = this.hooks;
    switch (message.type) {
      case 'event':
        if (message.event) {
          this.handleInsightEvent(message.event);
        }
        break;

      case 'state':
        if (message.insights) {
          state.insights = parseTeamInsights(message.insights, 'ws state');
          state.teamStatus = message.teamStatus || null;
          state.lastUpdated = Date.now();
          if (state.isOpen) {
            this.hooks.onRenderList();
          }
          this.hooks.onUpdateBadge();
        }
        break;

      case 'heartbeat':
        if (this.websocket?.readyState === WebSocket.OPEN) {
          this.websocket.send(JSON.stringify({ type: 'ping' }));
        }
        break;

      case 'pong':
        break;
    }
  }

  private handleInsightEvent(event: NonNullable<WebSocketMessage['event']>): void {
    const { state } = this.hooks;
    const [insight] = parseTeamInsights([event.insight], `ws ${event.type}`);
    if (!insight) return;

    switch (event.type) {
      case 'new_insight':
        state.insights = [
          { ...insight, isNew: true },
          ...state.insights.filter((i) => i.id !== insight.id),
        ];
        state.hasNewInsights = true;
        if (insight.priority === 'high' || insight.priority === 'critical') {
          this.hooks.onShowNotification(insight);
        }
        break;

      case 'insight_updated':
        state.insights = state.insights.map((i) => (i.id === insight.id ? insight : i));
        break;

      case 'insight_removed':
        state.insights = state.insights.filter((i) => i.id !== insight.id);
        break;
    }

    if (state.isOpen) {
      this.hooks.onRenderList();
    }
    this.hooks.onUpdateBadge();
  }
}
