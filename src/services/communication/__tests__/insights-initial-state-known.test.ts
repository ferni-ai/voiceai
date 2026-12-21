/**
 * A subscribe sends initial_state with the user's proactive insights, then the broadcast's first
 * scan diffs the store against an empty known set. Every insight created while no tab was open
 * was therefore pushed a second time as new_insight right after the client had it in
 * initial_state. Real websocket server over a real socket, real broadcast, real insight store;
 * only the Firebase token check, the interval manager and the scan's detectors are stubbed, and
 * `hidden` lets one row make an insight appear between initial_state and the scan.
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
vi.mock('../../../utils/interval-manager.js', () => ({
  registerInterval: vi.fn(),
  clearNamedInterval: vi.fn(),
}));
const scan = vi.hoisted(() => ({ calls: 0, hidden: new Set<string>() }));
vi.mock('../../cross-persona/cross-persona-insights.js', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('../../cross-persona/cross-persona-insights.js')>();
  return {
    ...real,
    getProactiveInsights: (userId: string) =>
      real.getProactiveInsights(userId).filter((i) => !scan.hidden.has(i.id)),
    scanForCrossPersonaInsights: async () => {
      scan.calls += 1;
      scan.hidden.clear();
    },
  };
});

const { addCrossPersonaInsight } = await import('../../cross-persona/cross-persona-insights.js');
const insightsWs = await import('../insights-websocket.js');
const { getInsightsBroadcast } = await import('../insights-broadcast.js');

interface Msg {
  type: string;
  insights?: Array<{ id: string }>;
  event?: { type: string; insight?: { id: string }; insights?: Array<{ id: string }> };
}

let server: Server | null = null;
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  insightsWs.shutdownInsightsWebSocket();
  await new Promise<void>((resolve) => {
    if (server) server.close(() => resolve());
    else resolve();
  });
  server = null;
  scan.hidden.clear();
});

async function startServer(): Promise<number> {
  const s = createServer();
  server = s;
  insightsWs.initInsightsWebSocket(s);
  await new Promise<void>((resolve) => {
    s.listen(0, '127.0.0.1', resolve);
  });
  return (s.address() as AddressInfo).port;
}

/** Opens a tab, subscribes, and waits for initial_state and the subscribe's first scan. */
async function openTab(port: number): Promise<{ ws: WebSocket; messages: Msg[] }> {
  const callsBefore = scan.calls;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/insights`, ['ferni.v1', 'bearer.tok-user-1']);
  sockets.push(ws);
  const messages: Msg[] = [];
  ws.on('message', (d) => messages.push(JSON.parse(d.toString()) as Msg));
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve());
    ws.on('error', reject);
  });
  ws.send(JSON.stringify({ type: 'subscribe' }));
  await vi.waitFor(() => expect(messages.map((m) => m.type)).toContain('initial_state'));
  await vi.waitFor(() => expect(scan.calls).toBeGreaterThan(callsBefore));
  await new Promise((resolve) => {
    setTimeout(resolve, 100);
  });
  return { ws, messages };
}

async function closeTab(ws: WebSocket): Promise<void> {
  ws.close();
  await vi.waitFor(() => expect(getInsightsBroadcast().isMonitoring('user-1')).toBe(false));
}

const initialIds = (messages: Msg[]): string[] =>
  messages.find((m) => m.type === 'initial_state')?.insights?.map((i) => i.id) ?? [];

/** Every id pushed after initial_state, one entry per new_insight or insight_batch carrying it. */
const pushedIds = (messages: Msg[]): string[] =>
  messages
    .filter((m) => m.type === 'event')
    .flatMap((m) => [
      ...(m.event?.insight ? [m.event.insight.id] : []),
      ...(m.event?.insights ?? []).map((i) => i.id),
    ]);

const highNote = (category: string) => ({
  source: 'peter' as const,
  target: 'maya' as const,
  priority: 'high' as const,
  content: `A note for ${category}`,
  category,
  proactive: true,
  oneTime: false,
});

describe('insights websocket: initial_state marks its insights known', () => {
  it('pushes a high insight created while the tab is open exactly once', async () => {
    const port = await startServer();
    const { messages } = await openTab(port);
    const live = addCrossPersonaInsight('user-1', highNote('initial_state_live'));
    await vi.waitFor(() => expect(pushedIds(messages)).toContain(live.id));
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(pushedIds(messages).filter((id) => id === live.id)).toEqual([live.id]);
  });

  it('does not push again an insight the reconnect initial_state already carried', async () => {
    const port = await startServer();
    await closeTab((await openTab(port)).ws);
    const missed = addCrossPersonaInsight('user-1', highNote('initial_state_missed'));
    const { messages } = await openTab(port);
    expect(initialIds(messages)).toContain(missed.id);
    expect(pushedIds(messages).filter((id) => id === missed.id)).toEqual([]);
  });

  it('still pushes an insight the scan finds after initial_state was sent', async () => {
    const port = await startServer();
    await closeTab((await openTab(port)).ws);
    const late = addCrossPersonaInsight('user-1', highNote('initial_state_late'));
    scan.hidden.add(late.id);
    const { messages } = await openTab(port);
    expect(initialIds(messages)).not.toContain(late.id);
    // One new_insight (high priority) plus the scan's insight_batch.
    expect(pushedIds(messages).filter((id) => id === late.id)).toEqual([late.id, late.id]);
  });
});
