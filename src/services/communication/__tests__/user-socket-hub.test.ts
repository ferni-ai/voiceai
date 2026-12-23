/**
 * The shared per-user socket behind /ws/insights and /ws/life-context: real http
 * server, real sockets; only the Firebase token check and the interval manager
 * are stubbed. Users and tokens are made up.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

vi.mock('../../identity/firebase-auth.js', () => ({
  verifyFirebaseToken: vi.fn(async (token: string) =>
    token === 'tok-user-1' ? { uid: 'user-1', claims: {} } : null
  ),
}));
const heartbeats = vi.hoisted(() => new Map<string, () => void>());
vi.mock('../../../utils/interval-manager.js', () => ({
  registerInterval: vi.fn((name: string, fn: () => void) => heartbeats.set(name, fn)),
  clearNamedInterval: vi.fn((name: string) => heartbeats.delete(name)),
}));

const { createUserSocketHub } = await import('../user-socket-hub.js');

type Msg = { type: string; message?: string };
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
let server: Server | null = null;
let shutdown: (() => void) | null = null;

afterEach(async () => {
  shutdown?.();
  await new Promise<void>((resolve) => {
    if (server) server.close(() => resolve());
    else resolve();
  });
  server = null;
});

async function start() {
  const calls = { subscribed: [] as string[], gone: [] as string[], extra: [] as string[] };
  const hub = createUserSocketHub({
    path: '/ws/test',
    label: 'Test',
    topic: 'test',
    heartbeatName: 'test-heartbeat',
    welcome: 'Connected to test',
    log: log as never,
    onSubscribe: (_ws, userId) => calls.subscribed.push(userId),
    onLastSubscriberGone: (userId) => calls.gone.push(userId),
    onMessage: (ws, type, uid) => {
      if (type !== 'scan') return false;
      calls.extra.push(uid);
      hub.send(ws, { type: 'scan_result' });
      return true;
    },
  });
  const s = createServer();
  server = s;
  hub.init(s);
  shutdown = () => hub.shutdown(true);
  await new Promise<void>((resolve) => {
    s.listen(0, '127.0.0.1', resolve);
  });
  const url = `ws://127.0.0.1:${(s.address() as AddressInfo).port}/ws/test`;
  return { hub, calls, url };
}

async function client(url: string, token = 'tok-user-1') {
  const ws = new WebSocket(url, ['ferni.v1', `bearer.${token}`]);
  const messages: Msg[] = [];
  ws.on('message', (d) => messages.push(JSON.parse(d.toString()) as Msg));
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve());
    ws.on('error', reject);
  });
  await vi.waitFor(() => expect(messages.map((m) => m.type)).toContain('welcome'));
  return { ws, messages };
}

describe('user socket hub', () => {
  it('refuses an upgrade without a valid token', async () => {
    const { url } = await start();
    await expect(client(url, 'tok-nobody')).rejects.toThrow(/401/);
  });

  it('welcomes, answers ping, and hands other types to onMessage with the bound uid', async () => {
    const { calls, url } = await start();
    const { ws, messages } = await client(url);
    expect(messages[0]).toMatchObject({ type: 'welcome', message: 'Connected to test' });
    ws.send(JSON.stringify({ type: 'ping' }));
    ws.send(JSON.stringify({ type: 'scan', userId: 'someone-else' }));
    await vi.waitFor(() =>
      expect(messages.map((m) => m.type)).toEqual(['welcome', 'pong', 'scan_result'])
    );
    expect(calls.extra).toEqual(['user-1']);
    ws.close();
  });

  it('broadcasts to subscribed sockets and stops a user only when the last one leaves', async () => {
    const { hub, calls, url } = await start();
    const a = await client(url);
    const b = await client(url);
    a.ws.send(JSON.stringify({ type: 'subscribe' }));
    b.ws.send(JSON.stringify({ type: 'subscribe' }));
    await vi.waitFor(() => expect(hub.stats().userCounts).toEqual({ 'user-1': 2 }));
    expect(calls.subscribed).toEqual(['user-1', 'user-1']);

    hub.broadcastToUser('user-1', { type: 'event' });
    await vi.waitFor(() => expect(b.messages.map((m) => m.type)).toContain('event'));
    expect(a.messages.map((m) => m.type)).toContain('event');

    a.ws.send(JSON.stringify({ type: 'unsubscribe' }));
    await vi.waitFor(() => expect(a.messages.map((m) => m.type)).toContain('unsubscribed'));
    expect(calls.gone).toEqual([]);

    b.ws.close();
    await vi.waitFor(() => expect(calls.gone).toEqual(['user-1']));
    expect(hub.stats()).toMatchObject({ connectedClients: 1, subscribedUsers: 0 });
    a.ws.close();
  });

  it('heartbeat reaches open sockets; shutdown stops it and closes the server', async () => {
    const { hub, url } = await start();
    const { messages } = await client(url);
    heartbeats.get('test-heartbeat')?.();
    await vi.waitFor(() => expect(messages.map((m) => m.type)).toContain('heartbeat'));
    hub.shutdown(true);
    expect(heartbeats.has('test-heartbeat')).toBe(false);
    expect(hub.server()).toBeNull();
  });
});
