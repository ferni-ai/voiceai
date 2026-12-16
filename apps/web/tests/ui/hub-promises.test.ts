/**
 * Promises in the Your Day hub: each row's state in plain words, server
 * values rendered as text (never markup), a failed load said out loud rather
 * than shown as "nothing open", and nothing at all with the flag off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
vi.mock('../../src/utils/api.js', () => api);
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn(), success: vi.fn() }));
vi.mock('../../src/ui/whisper.ui.js', () => ({ toast }));

import {
  mountPromisesSection,
  PROMISES_PANEL_STORAGE_KEY,
  promisesPanelEnabled,
  renderPromisesSection,
  resetPromisesCapabilityCache,
  stateWords,
  type PromiseRow,
} from '../../src/ui/hub-promises.ui.js';

const NOW = new Date('2026-10-14T18:00:00.000Z');
const row = (over: Partial<PromiseRow>): PromiseRow => ({
  id: 'f1',
  kind: 'commitment',
  text: 'call mom',
  status: 'open',
  dueAt: null,
  raisedVia: null,
  waitingOnYou: false,
  outcome: null,
  ...over,
});

const HOSTILE = '<img src=x onerror="alert(1)">';
const QUOTE_BREAK = '"><script>alert(2)</script><b x="';

/** A hub content element with its Quick Connections section, as ferni-hub.ui.ts renders it. */
function hubContent(): HTMLElement {
  const content = document.createElement('div');
  content.className = 'ferni-hub-content';
  content.innerHTML = '<section class="ferni-hub-section ferni-hub-section-connections"></section>';
  document.body.appendChild(content);
  return content;
}

beforeEach(() => {
  localStorage.setItem(PROMISES_PANEL_STORAGE_KEY, 'true');
});
afterEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  api.apiGet.mockReset();
  api.apiPost.mockReset();
  toast.error.mockReset();
  resetPromisesCapabilityCache();
  vi.unstubAllEnvs();
});

describe('stateWords', () => {
  it('says each state in plain words', () => {
    const says = (over: Partial<PromiseRow>) => stateWords(row(over), NOW);
    expect(says({})).toBe('Whenever it fits');
    expect(says({ dueAt: '2026-10-14T17:00:00.000Z' })).toBe('Due now');
    expect(says({ dueAt: '2026-10-16T17:00:00.000Z' })).toMatch(/^Coming up /);
    expect(says({ status: 'surfaced', raisedVia: 'opener' })).toBe('I asked you about this');
    expect(says({ status: 'surfaced', raisedVia: 'text' })).toBe('I texted you about this');
    expect(says({ waitingOnYou: true })).toBe('Waiting for your yes');
    expect(says({ outcome: 'failed' })).toBe("Didn't go through");
    expect(says({ status: 'done' })).toBe('Done');
    expect(says({ status: 'released' })).toBe('You let this go');
    expect(says({ status: 'expired' })).toBe('Let go after a while');
  });
});

describe('the Promises section', () => {
  it('renders hostile server values as text: no element, no handler, no broken attribute', () => {
    const el = document.createElement('div');
    el.innerHTML = renderPromisesSection(
      {
        open: [row({ id: QUOTE_BREAK, text: HOSTILE, status: QUOTE_BREAK })],
        recent: [row({ id: 'f2', text: QUOTE_BREAK, status: 'done' })],
      },
      NOW
    );
    expect(el.querySelector('img, script, b')).toBeNull();
    const items = el.querySelectorAll('.ferni-hub-promise');
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('.ferni-hub-promise-text')?.textContent).toBe(HOSTILE);
    expect([...(items[0]?.attributes ?? [])].map((a) => a.name)).toEqual([
      'class',
      'data-promise-id',
      'data-status',
    ]);
    expect(items[0]?.getAttribute('data-promise-id')).not.toMatch(/[<>"]/);
    expect(items[1]?.querySelector('.ferni-hub-promise-text')?.textContent).toBe(QUOTE_BREAK);
    expect(items[1]?.querySelector('.ferni-hub-promise-state')?.textContent).toBe('Done');
  });

  it('mounts above Quick Connections with what the route sent', async () => {
    api.apiGet.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        open: [row({ text: 'book the dentist' })],
        recent: [row({ id: 'f2', status: 'done' })],
      },
    });
    const content = hubContent();
    await mountPromisesSection(content);
    expect(api.apiGet).toHaveBeenCalledWith('/api/promises', undefined, expect.any(Object));
    const section = content.querySelector('.ferni-hub-promises');
    expect(section?.nextElementSibling?.classList.contains('ferni-hub-section-connections')).toBe(
      true
    );
    expect(
      [...content.querySelectorAll('.ferni-hub-promise-text')].map((e) => e.textContent)
    ).toEqual(['book the dentist', 'call mom']);
  });

  it('a failed load says so instead of "nothing open"', async () => {
    api.apiGet.mockResolvedValue({ ok: false, status: 500, error: 'boom' });
    const content = hubContent();
    await mountPromisesSection(content);
    expect(content.querySelector('.ferni-hub-promises')?.textContent).toContain(
      "I couldn't load these just now."
    );
    expect(content.textContent).not.toContain('Nothing open right now.');
  });

  it('with the flag off: no request, no section', async () => {
    localStorage.clear();
    vi.stubEnv('VITE_PROMISES_PANEL', '');
    expect(promisesPanelEnabled()).toBe(false);
    const content = hubContent();
    await mountPromisesSection(content);
    expect(api.apiGet).not.toHaveBeenCalled();
    expect(content.querySelector('.ferni-hub-promises')).toBeNull();
    vi.stubEnv('VITE_PROMISES_PANEL', 'true');
    expect(promisesPanelEnabled()).toBe(true);
  });

  it('degrades cleanly without calling /api/promises when server capability is off', async () => {
    api.apiGet.mockResolvedValue({
      ok: true,
      status: 200,
      data: { success: true, promisesPanel: false, memoryView: true },
    });
    const content = hubContent();
    await mountPromisesSection(content);
    expect(api.apiGet).toHaveBeenCalledTimes(1);
    expect(api.apiGet).toHaveBeenCalledWith('/api/capabilities', undefined, expect.any(Object));
    expect(api.apiGet).not.toHaveBeenCalledWith('/api/promises', expect.anything(), expect.anything());
    expect(content.querySelector('.ferni-hub-promises')).toBeNull();
  });

  it('caches a definitive server capability across hub opens', async () => {
    api.apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/capabilities') {
        return { ok: true, status: 200, data: { success: true, promisesPanel: true } };
      }
      return {
        ok: true,
        status: 200,
        data: { open: [row({ text: 'follow up' })], recent: [] },
      };
    });
    const first = hubContent();
    await mountPromisesSection(first);
    const second = hubContent();
    await mountPromisesSection(second);

    const capCalls = api.apiGet.mock.calls.filter(([p]) => p === '/api/capabilities');
    const promiseCalls = api.apiGet.mock.calls.filter(([p]) => p === '/api/promises');
    expect(capCalls).toHaveLength(1);
    expect(promiseCalls).toHaveLength(2);
    expect(second.querySelector('.ferni-hub-promise-text')?.textContent).toBe('follow up');
  });

  it('completes, dismisses, reports honest error toast, and talks about open promises', async () => {
    api.apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/capabilities') {
        return { ok: true, status: 200, data: { success: true, promisesPanel: true } };
      }
      return {
        ok: true,
        status: 200,
        data: {
          open: [
            row({ id: 'p-done', text: 'call dentist' }),
            row({ id: 'p-drop', text: 'buy stamps' }),
            row({ id: 'p-fail', text: 'mail letter' }),
          ],
          recent: [],
        },
      };
    });
    api.apiPost.mockImplementation(async (path: string) => {
      if (path.includes('p-fail')) return { ok: false, status: 500, error: 'unavailable' };
      return { ok: true, status: 200, data: { success: true } };
    });

    const onStartTalk = vi.fn();
    const started = vi.fn();
    window.addEventListener('ferni:start-conversation', started);
    try {
      const content = hubContent();
      await mountPromisesSection(content, { onStartTalk });

      content
        .querySelector<HTMLButtonElement>('[data-promise-action="complete"][data-promise-id="p-done"]')
        ?.click();
      await vi.waitFor(() =>
        expect(api.apiPost).toHaveBeenCalledWith('/api/promises/p-done/complete')
      );
      await vi.waitFor(() =>
        expect(content.querySelector('[data-promise-id="p-done"]')?.getAttribute('data-status')).toBe('done')
      );

      content
        .querySelector<HTMLButtonElement>('[data-promise-action="dismiss"][data-promise-id="p-drop"]')
        ?.click();
      await vi.waitFor(() =>
        expect(api.apiPost).toHaveBeenCalledWith('/api/promises/p-drop/dismiss')
      );
      await vi.waitFor(() =>
        expect(content.querySelector('[data-promise-id="p-drop"]')?.getAttribute('data-status')).toBe('released')
      );

      content
        .querySelector<HTMLButtonElement>('[data-promise-action="complete"][data-promise-id="p-fail"]')
        ?.click();
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
      expect(content.querySelector('[data-promise-id="p-fail"]')).not.toBeNull();

      content
        .querySelector<HTMLButtonElement>('[data-promise-action="talk"][data-promise-id="p-fail"]')
        ?.click();
      expect(onStartTalk).toHaveBeenCalledTimes(1);
      expect(started).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('ferni:start-conversation', started);
    }
  });
});
