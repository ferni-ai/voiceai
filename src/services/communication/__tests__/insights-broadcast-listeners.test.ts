/**
 * The insights websocket subscribes to the broadcast on init and must leave no listener behind
 * at shutdown: a leaked listener delivers every later insight to the user a second time. The
 * deprecated `insightsBroadcast` proxy (removed) handed out methods unbound, so EventEmitter's
 * bookkeeping landed on the proxy's empty target and unsubscribe and shutdown removed nothing.
 */
import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../identity/firebase-auth.js', () => ({
  verifyFirebaseToken: vi.fn(async () => null),
}));
vi.mock('../../../utils/interval-manager.js', () => ({
  registerInterval: vi.fn(),
  clearNamedInterval: vi.fn(),
}));

const { getInsightsBroadcast } = await import('../insights-broadcast.js');
const insightsWs = await import('../insights-websocket.js');

const listeners = () => getInsightsBroadcast().listenerCount('broadcast');

afterEach(() => {
  getInsightsBroadcast().removeAllListeners();
});

describe('insights broadcast listeners', () => {
  it('an unsubscribed listener receives nothing', () => {
    const received: unknown[] = [];
    const unsubscribe = getInsightsBroadcast().subscribe((e) => received.push(e));
    expect(listeners()).toBe(1);

    unsubscribe();
    getInsightsBroadcast().emit('broadcast', { type: 'heartbeat', userId: 'user-1', timestamp: 0 });

    expect(received).toHaveLength(0);
    expect(listeners()).toBe(0);
  });

  it('shutdown removes every listener', () => {
    getInsightsBroadcast().subscribe(() => undefined);
    getInsightsBroadcast().subscribe(() => undefined);
    expect(listeners()).toBe(2);

    getInsightsBroadcast().shutdown();

    expect(listeners()).toBe(0);
  });

  it('the websocket leaves one listener after a re-init and none after shutdown', () => {
    insightsWs.initInsightsWebSocket(createServer());
    insightsWs.shutdownInsightsWebSocket();
    insightsWs.initInsightsWebSocket(createServer());
    expect(listeners()).toBe(1);

    insightsWs.shutdownInsightsWebSocket();

    expect(listeners()).toBe(0);
  });
});
