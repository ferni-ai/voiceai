/**
 * Admin Portal honesty & API payload regression tests:
 * - DiagnosticsSection never fakes 100% successRate on error
 * - EvalOpsSection & TrustSection render Unavailable + Retry instead of fake zeros
 * - BusinessMetricsSection renders Unavailable + Retry instead of hanging on "Loading..."
 * - experiments-dashboard.html has no hardcoded 247 sample fallback
 * - admin-events.ts sends { persona_id } for run-suite, { response, persona_id } for quick-check,
 *   and POSTs /api/v1/admin/agents/create-from-template for Create Agent
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const adminApi = vi.hoisted(() => ({
  getAdminHeadersAsync: vi.fn(async () => ({ Authorization: 'Bearer admin-token' })),
  adminGet: vi.fn(),
  adminPost: vi.fn(),
  adminPut: vi.fn(),
  adminDelete: vi.fn(),
  adminFetch: vi.fn(),
}));
vi.mock('../../src/admin/admin-api.js', () => adminApi);

const toast = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../../src/ui/whisper.ui.js', () => ({ toast }));

const fetchMock = vi.fn();

const textOf = (html: string): string => {
  const div = document.createElement('div');
  div.innerHTML = html;
  div.querySelectorAll('style').forEach((style) => style.remove());
  return div.textContent ?? '';
};

beforeEach(() => {
  fetchMock.mockReset();
  adminApi.adminGet.mockReset();
  adminApi.adminPost.mockReset();
  adminApi.adminPut.mockReset();
  adminApi.adminDelete.mockReset();
  adminApi.adminFetch.mockReset();
  Object.values(toast).forEach((fn) => fn.mockClear());
  vi.stubGlobal('fetch', fetchMock);
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Admin Portal honest error states', () => {
  it('DiagnosticsSection renders Unavailable + Retry instead of fake 100% on error', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 503 }));
    const { render } = await import('../../src/admin/sections/DiagnosticsSection.js');
    const html = await render();
    const text = textOf(html);

    expect(text).toContain('unavailable (HTTP 503)');
    expect(text).toContain('Retry');
    expect(text).not.toContain('100%');
    expect(html).toContain('data-action="retry-section"');
    expect(html).not.toContain('data-action="refresh"');
  });

  it('EvalOpsSection renders Unavailable + Retry instead of fake zeros on API failure', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }));
    const { render } = await import('../../src/admin/sections/EvalOpsSection.js');
    const html = await render();
    const text = textOf(html);

    expect(text).toContain('EvalOps metrics unavailable (HTTP 500)');
    expect(text).toContain('Flagged responses unavailable (HTTP 500)');
    expect(text).toContain('Evaluation dimensions unavailable (HTTP 500)');
    expect(text).toContain('Retry');
    const container = document.createElement('div');
    container.innerHTML = html;
    expect(container.querySelector('.evalops-stat-value')).toBeNull();
  });

  it('TrustSection renders Unavailable + Retry instead of fake zeros on API failure', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 502 }));
    const { render } = await import('../../src/admin/sections/TrustSection.js');
    const html = await render();
    const text = textOf(html);

    expect(text).toContain('Trust metrics unavailable (HTTP 502)');
    expect(text).toContain('Trust systems unavailable (HTTP 502)');
    expect(text).toContain('Stage distribution unavailable (HTTP 502)');
    expect(text).toContain('Warmth stats unavailable (HTTP 502)');
    expect(text).toContain('Recent trust events unavailable (HTTP 502)');
    expect(text).toContain('Retry');
    const container = document.createElement('div');
    container.innerHTML = html;
    expect(container.querySelector('.trust-stat-value')).toBeNull();
  });

  it('BusinessMetricsSection renders Unavailable + Retry instead of hanging on Loading... on failure', async () => {
    adminApi.adminGet.mockResolvedValue({ ok: false, status: 503, error: 'down' });
    const mod = await import('../../src/admin/sections/BusinessMetricsSection.js');
    document.body.innerHTML = mod.render();
    await mod.refresh();

    const banner = document.getElementById('business-metrics-status');
    expect(banner?.hidden).toBe(false);
    expect(banner?.textContent).toContain('Analytics unavailable (HTTP 503)');
    expect(banner?.querySelector('[data-bm-retry]')).not.toBeNull();
    expect(document.getElementById('top-personas')?.textContent).not.toContain('Loading...');
    expect(document.getElementById('hour-chart')?.textContent).not.toContain('Loading...');
    expect(document.getElementById('breakdown-summary')?.textContent).not.toContain('Loading...');
    expect(document.getElementById('subscription-events')?.textContent).toContain(
      'Subscription metrics unavailable (HTTP 503)'
    );
    expect(document.getElementById('subscription-events')?.textContent).not.toContain(
      'No recent events'
    );
    mod.cleanup();
  });

  it('experiments-dashboard.html script parses cleanly with zero SyntaxError and uses .refresh-btn on Retry', () => {
    const html = readFileSync(
      resolve(__dirname, '../../public/experiments-dashboard.html'),
      'utf8'
    );
    expect(html).not.toContain('Sample data');
    expect(html).not.toContain('totalUsers: 247');
    expect(html).toContain('Experiments unavailable');
    expect(html).toContain('showError(');
    expect(html).toContain('class="refresh-btn"');

    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    expect(scriptMatch).not.toBeNull();
    expect(() => new Function(scriptMatch![1]!)).not.toThrow();
  });
});

describe('Admin Portal event payloads (admin-events.ts)', () => {
  it('sends { persona_id } for run-suite, { response, persona_id } for quick-check, and POSTs create-from-template for Create Agent', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/evalops/run-suite') {
        return new Response(JSON.stringify({ summary: { passed: 3, total: 3 } }), { status: 200 });
      }
      if (url === '/api/evalops/quick-check') {
        return new Response(JSON.stringify({ passed: true, score: 92 }), { status: 200 });
      }
      return new Response(JSON.stringify({ agent: { id: 'coach-sage' } }), { status: 201 });
    });

    const { initAdminEvents, openCreateAgentModal, cleanupAdminEvents } = await import(
      '../../src/admin/admin-events.js'
    );
    const portal = document.createElement('div');
    portal.id = 'adminPortal';
    portal.innerHTML = `
      <button data-action="run-suite">Run Suite</button>
      <button data-action="quick-check">Quick Check</button>
      <button data-action="retry-section">Retry</button>
    `;
    document.body.appendChild(portal);
    initAdminEvents();

    // Clicking retry-section must NOT fire POST /api/v1/admin/flags/reload
    portal.querySelector<HTMLButtonElement>('[data-action="retry-section"]')?.click();
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/v1/admin/flags/reload',
      expect.anything()
    );

    portal.querySelector<HTMLButtonElement>('[data-action="run-suite"]')?.click();
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/evalops/run-suite',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ persona_id: 'ferni' }),
        })
      )
    );

    portal.querySelector<HTMLButtonElement>('[data-action="quick-check"]')?.click();
    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/evalops/quick-check',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ response: 'Hello, how are you today?', persona_id: 'ferni' }),
        })
      )
    );

    await openCreateAgentModal();
    (document.getElementById('newAgentId') as HTMLInputElement).value = 'coach-sage';
    (document.getElementById('newAgentName') as HTMLInputElement).value = 'Coach Sage';
    (document.getElementById('newAgentSubtitle') as HTMLInputElement).value = 'Mindfulness Guide';
    document.querySelector<HTMLButtonElement>('[data-action="create-new-agent"]')?.click();

    await vi.waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/admin/agents/create-from-template',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"id":"coach-sage"'),
        })
      )
    );

    cleanupAdminEvents();
  });
});
