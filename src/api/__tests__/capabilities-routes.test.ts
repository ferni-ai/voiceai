/**
 * GET /api/capabilities: public boolean feature flags for web<->server
 * capability negotiation so the web app never hits HTTP 404 on flag-off routes.
 */
import http from 'http';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { handleEngagementRoutes } from '../engagement-routes.js';

let server: http.Server;
let baseUrl: string;

const envBefore = {
  PROMISES_PANEL: process.env.PROMISES_PANEL,
  MEMORY_VIEW: process.env.MEMORY_VIEW,
};

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const handled = await handleEngagementRoutes(req, res, url.pathname, url);
    if (!handled) {
      res.writeHead(418, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ unhandled: true }));
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterEach(() => {
  for (const [key, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

describe('GET /api/capabilities', () => {
  it('answers 200 without auth and reflects PROMISES_PANEL and MEMORY_VIEW flags', async () => {
    process.env.PROMISES_PANEL = 'off';
    process.env.MEMORY_VIEW = 'on';

    const offRes = await fetch(`${baseUrl}/api/capabilities`);
    expect(offRes.status).toBe(200);
    await expect(offRes.json()).resolves.toEqual({
      success: true,
      promisesPanel: false,
      memoryView: true,
      reminders: true,
      milestones: true,
    });

    process.env.PROMISES_PANEL = 'on';
    process.env.MEMORY_VIEW = 'off';

    const onRes = await fetch(`${baseUrl}/api/capabilities`);
    expect(onRes.status).toBe(200);
    await expect(onRes.json()).resolves.toEqual({
      success: true,
      promisesPanel: true,
      memoryView: false,
      reminders: true,
      milestones: true,
    });
  });

  it('does not claim non-GET methods on /api/capabilities', async () => {
    const res = await fetch(`${baseUrl}/api/capabilities`, { method: 'POST' });
    expect(res.status).toBe(401);
  });
});
