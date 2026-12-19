import type { ActivityStreamHost, FerniAction } from './types.js';

export class ActivityStreamController {
  private eventSource: EventSource | null = null;
  private reconnectAttempts = 0;
  private reconnectTimeout: number | null = null;
  private isOnline = navigator.onLine;

  constructor(private readonly host: ActivityStreamHost) {}

  connect(): void {
    if (!this.isOnline || this.eventSource) return;

    try {
      this.eventSource = new EventSource('/api/actions/stream', {
        withCredentials: true,
      });

      this.eventSource.addEventListener('connected', () => {
        this.host.log.debug({}, 'SSE connected');
        this.reconnectAttempts = 0;
      });

      this.eventSource.addEventListener('action_created', (e) => {
        this.handleActionEvent('created', e);
      });

      this.eventSource.addEventListener('action_updated', (e) => {
        this.handleActionEvent('updated', e);
      });

      this.eventSource.addEventListener('action_completed', (e) => {
        this.handleActionEvent('completed', e);
      });

      this.eventSource.addEventListener('action_failed', (e) => {
        this.handleActionEvent('failed', e);
      });

      this.eventSource.onerror = () => {
        this.host.log.warn({}, 'SSE connection error');
        this.handleSSEError();
      };
    } catch (error) {
      this.host.log.error({ error: String(error) }, 'Failed to create EventSource');
    }
  }

  disconnect(): void {
    if (this.reconnectTimeout !== null) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
      this.host.log.debug({}, 'SSE disconnected');
    }
  }

  setupNetworkListeners(): void {
    window.addEventListener('online', () => {
      this.isOnline = true;
      this.host.log.debug({}, 'Network: online');
      this.host.onNetworkStatusChange(this.isOnline);
      if (this.host.isVisible()) {
        this.connect();
        void this.host.onReconnectLoad();
      }
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.host.log.debug({}, 'Network: offline');
      this.disconnect();
      this.host.onNetworkStatusChange(this.isOnline);
    });

    this.host.onNetworkStatusChange(this.isOnline);
  }

  private handleActionEvent(type: string, event: MessageEvent): void {
    try {
      const data = JSON.parse(event.data as string) as {
        type: string;
        action: FerniAction;
        timestamp: string;
      };

      this.host.log.debug({ type, actionId: data.action.id }, 'Received SSE action event');
      this.host.onActionEvent(type, data.action);
    } catch (error) {
      this.host.log.error({ error: String(error) }, 'Failed to parse SSE event');
    }
  }

  private handleSSEError(): void {
    this.disconnect();

    if (!this.isOnline || !this.host.isVisible()) return;

    // Exponential backoff: 1s, 2s, 4s, 8s, max 30s
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
    this.reconnectAttempts++;

    this.host.log.debug({ attempt: this.reconnectAttempts, delay }, 'Scheduling SSE reconnect');

    this.reconnectTimeout = window.setTimeout(() => {
      this.connect();
    }, delay);
  }
}
