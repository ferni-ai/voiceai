/**
 * /health/superhuman reports every Firestore-backed superhuman service. The
 * list moved from the services/superhuman/firestore-utils shim to
 * api/health/superhuman-services.ts (#4901); the route must still report all
 * of them, up or down. src/tests/setup.ts mocks utils/firestore-utils.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';

import { getFirestoreDb, getFirestoreHealth } from '../../../../utils/firestore-utils.js';

vi.mock('../../../../services/persistence/index.js', () => ({ getAllStats: () => ({}) }));
vi.mock('../../services/spotify.js', () => ({}));
vi.mock('../../services/plaid.js', () => ({}));

interface SuperhumanHealth {
  status: string;
  services: { total: number; operational: number; degraded: number; list: string[] };
  alerts: Array<{ level: string; message: string }>;
}

async function superhuman(): Promise<{ status: number; json: SuperhumanHealth }> {
  const { handleHealthRoutes } = await import('../health.js');
  const out = { status: 0, body: '' };
  const res = {
    writeHead: (s: number) => (out.status = s),
    setHeader: vi.fn(),
    end: (b?: string) => (out.body = b ?? ''),
  } as unknown as ServerResponse;
  await handleHealthRoutes(
    { method: 'GET', headers: {} } as IncomingMessage,
    res,
    '/health/superhuman'
  );
  return { status: out.status, json: JSON.parse(out.body) as SuperhumanHealth };
}

describe('/health/superhuman', () => {
  it('reports all 19 superhuman services as operational when Firestore is up', async () => {
    const r = await superhuman();
    expect(r.status).toBe(200);
    expect(r.json.status).toBe('ok');
    expect(r.json.services).toMatchObject({ total: 19, operational: 19, degraded: 0 });
    expect(new Set(r.json.services.list).size).toBe(19);
    expect(r.json.services.list).toContain('commitment-keeper');
  });

  it('reports all 19 as degraded, with an error alert, when Firestore is down', async () => {
    vi.mocked(getFirestoreDb).mockReturnValueOnce(null);
    vi.mocked(getFirestoreHealth).mockReturnValueOnce({
      dbAvailable: false,
      initialized: true,
      initializationError: null,
      degradationCount: 0,
      recentDegradations: [],
      lastDegradationAt: null,
    });
    const r = await superhuman();
    expect(r.json.status).toBe('unavailable');
    expect(r.json.services).toMatchObject({ total: 19, operational: 0, degraded: 19 });
    expect(r.json.alerts[0]?.message).toContain('all 19 services degraded');
  });
});
