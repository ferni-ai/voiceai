/**
 * Tests for AfterCallCard iOS RememberCard parity:
 * - Newly remembered call facts from GET /api/memories/from-call?since=<ms>
 * - Async retry poll while post-call extraction settles (and cancellation)
 * - Inline "Not quite" edit -> PATCH /api/memories/remembered/:id
 * - "Forget" -> DELETE /api/memories/remembered/:id with optimistic removal & rollback
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockApiGet = vi.fn();
const mockApiPatch = vi.fn();
const mockApiDelete = vi.fn();

vi.mock('../../src/utils/api.js', () => ({
  apiGet: (...args: unknown[]) => mockApiGet(...args),
  apiPatch: (...args: unknown[]) => mockApiPatch(...args),
  apiDelete: (...args: unknown[]) => mockApiDelete(...args),
}));

vi.mock('../../src/i18n/index.js', async () => {
  const { default: en } = await import('../../src/i18n/locales/en-US.json');
  const get = (key: string): string => {
    const parts = key.split('.');
    let node: unknown = en;
    for (const p of parts) node = (node as Record<string, unknown> | undefined)?.[p];
    return typeof node === 'string' ? node : key;
  };
  return {
    t: (key: string, paramsOrFallback?: Record<string, string | number> | string) => {
      const raw = get(key);
      if (typeof paramsOrFallback === 'string') return raw === key ? paramsOrFallback : raw;
      return raw.replace(/\{(\w+)\}/g, (_, k) => String(paramsOrFallback?.[k] ?? `{${k}}`));
    },
  };
});

const mockGetSession = vi.fn();
vi.mock('../../src/services/conversation-tracker.service.js', () => ({
  conversationTracker: { getCurrentSession: () => mockGetSession() },
}));

vi.mock('../../src/ui/support/open-support.js', () => ({
  canOpenSupport: () => false,
  openSupport: () => Promise.resolve(),
}));

vi.mock('../../src/ui/after-call/push-ask.js', () => ({
  addPushAsk: () => Promise.resolve('none'),
}));

vi.mock('../../src/ui/report-reply/report-reply-entry.js', () => ({
  buildReportLink: () => null,
}));

vi.mock('../../src/ui/after-call/call-feedback.js', () => ({
  buildCallFeedbackRow: () => null,
}));

import {
  cleanCorrection,
  fetchCallRemembered,
  formatRememberedSentence,
  isValidFactId,
  splitDetail,
} from '../../src/ui/after-call/call-remembered.js';
import {
  hideAfterCallCard,
  isAfterCallCardShowing,
  showAfterCallCard,
} from '../../src/ui/after-call/after-call-card.ui.js';
import { showPostCallCard } from '../../src/ui/after-call/post-call.js';

function card(): HTMLElement | null {
  return document.querySelector('.ferni-after-call-card');
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('call-remembered helpers', () => {
  it('validates fact IDs and rejects path traversal characters', () => {
    expect(isValidFactId('fact_123-abc1')).toBe(true);
    expect(isValidFactId('')).toBe(false);
    expect(isValidFactId('../other')).toBe(false);
    expect(isValidFactId('id with spaces')).toBe(false);
    expect(isValidFactId('a/b')).toBe(false);
    expect(isValidFactId('a:b')).toBe(false);
  });

  it('splits key: value detail and formats sentences cleanly', () => {
    expect(splitDetail('dog name: Biscuit')).toEqual({ key: 'dog name', value: 'Biscuit' });
    expect(splitDetail('loves morning runs')).toEqual({ key: null, value: 'loves morning runs' });
    expect(
      formatRememberedSentence({ id: 'f1', subject: 'you', detail: 'dog name: Biscuit' })
    ).toBe('Dog name: Biscuit');
    expect(
      formatRememberedSentence({ id: 'f2', subject: 'Sam', detail: 'job: nurse' })
    ).toBe('Sam: job: nurse');
  });

  it('trims corrections and rejects empty or over-limit strings', () => {
    expect(cleanCorrection('   ')).toBeNull();
    expect(cleanCorrection('  Mochi  ')).toBe('Mochi');
    expect(cleanCorrection('x'.repeat(200))?.length).toBe(200);
    expect(cleanCorrection('x'.repeat(250))).toBeNull();
  });

  it('filters invalid IDs and caps items at 3', async () => {
    mockApiGet.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        items: [
          { id: '../bad', subject: 'you', detail: 'ignored' },
          { id: 'f1', subject: 'you', detail: 'dog name: Biscuit' },
          { id: 'f2', subject: 'Sam', detail: 'job: nurse' },
          { id: 'f3', subject: 'you', detail: 'city: Boston' },
          { id: 'f4', subject: 'you', detail: 'extra: dropped' },
        ],
      },
    });
    const res = await fetchCallRemembered(1_700_000_000_000);
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.items.map((i) => i.id)).toEqual(['f1', 'f2', 'f3']);
    }
  });
});

describe('AfterCallCard remembered facts parity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    mockApiGet.mockReset();
    mockApiPatch.mockReset();
    mockApiDelete.mockReset();
    mockGetSession.mockReset();
  });

  afterEach(() => {
    hideAfterCallCard(true);
    vi.useRealTimers();
  });

  it('renders newly remembered facts from /api/memories/from-call with Not quite and Forget actions', async () => {
    const startMs = Date.parse('2026-12-09T10:00:00Z');
    mockGetSession.mockReturnValue({
      startTime: new Date(startMs).toISOString(),
      personaName: 'Ferni',
      insights: [],
    });
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/api/memories/from-call') {
        return Promise.resolve({
          ok: true,
          status: 200,
          data: {
            items: [
              { id: 'fact-1', subject: 'you', detail: 'dog name: Biscuit' },
              { id: 'fact-2', subject: 'Maya', detail: 'city: Seattle' },
            ],
          },
        });
      }
      if (path === '/api/cognitive/memories') {
        return Promise.resolve({ ok: true, status: 200, data: { memories: [] } });
      }
      return Promise.resolve({ ok: true, status: 200, data: { items: [] } });
    });

    await showPostCallCard();

    const rows = card()!.querySelectorAll('.after-call-fact');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.after-call-fact-text')?.textContent).toBe('Dog name: Biscuit');
    expect(rows[1].querySelector('.after-call-fact-text')?.textContent).toBe('Maya: city: Seattle');
    expect(rows[0].querySelector('.after-call-fact-edit')?.textContent).toBe('Not quite');
    expect(rows[0].querySelector('.after-call-fact-forget')?.textContent).toBe('Forget');
  });

  it('polls /api/memories/from-call once more after retry delay when extraction settles late', async () => {
    const startMs = Date.parse('2026-12-09T10:00:00Z');
    mockGetSession.mockReturnValue({
      startTime: new Date(startMs).toISOString(),
      personaName: 'Ferni',
      insights: [],
    });

    let fromCallCount = 0;
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/api/memories/from-call') {
        fromCallCount += 1;
        if (fromCallCount === 1) {
          return Promise.resolve({ ok: true, status: 200, data: { items: [] } });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          data: {
            items: [{ id: 'fact-late', subject: 'you', detail: 'favorite tea: oolong' }],
          },
        });
      }
      if (path === '/api/cognitive/memories') {
        return Promise.resolve({ ok: true, status: 200, data: { memories: [] } });
      }
      return Promise.resolve({ ok: true, status: 200, data: { items: [] } });
    });

    await showPostCallCard({ retryDelayMs: 4000 });
    expect(card()!.querySelector('.after-call-close-line')).not.toBeNull();
    expect(fromCallCount).toBe(1);

    vi.advanceTimersByTime(4000);
    await flushMicrotasks();

    expect(fromCallCount).toBe(2);
    expect(card()!.querySelector('.after-call-close-line')).toBeNull();
    expect(card()!.querySelector('.after-call-fact-text')?.textContent).toBe(
      'Favorite tea: oolong'
    );
  });

  it('cancels retry poll when the card closes before the timer fires', async () => {
    const startMs = Date.parse('2026-12-09T10:00:00Z');
    mockGetSession.mockReturnValue({
      startTime: new Date(startMs).toISOString(),
      personaName: 'Ferni',
      insights: [],
    });

    let fromCallCount = 0;
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/api/memories/from-call') {
        fromCallCount += 1;
        return Promise.resolve({ ok: true, status: 200, data: { items: [] } });
      }
      return Promise.resolve({ ok: true, status: 200, data: { memories: [], items: [] } });
    });

    await showPostCallCard({ retryDelayMs: 4000 });
    expect(fromCallCount).toBe(1);

    hideAfterCallCard(true);
    vi.advanceTimersByTime(5000);
    await flushMicrotasks();

    expect(fromCallCount).toBe(1);
  });

  it('edits a fact inline via "Not quite", keeps card open on Escape, and saves via PATCH', async () => {
    mockApiPatch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        success: true,
        fact: { id: 'fact-1b', subject: 'you', detail: 'dog name: Mochi' },
      },
    });

    showAfterCallCard(
      {
        remembered: [],
        rememberedFacts: [{ id: 'fact-1', subject: 'you', detail: 'dog name: Biscuit' }],
        nextStep: null,
      },
      { personaName: 'Ferni' }
    );

    const editBtn = card()!.querySelector<HTMLButtonElement>('.after-call-fact-edit')!;
    editBtn.click();

    const input = card()!.querySelector<HTMLInputElement>('.after-call-edit-input')!;
    expect(input.value).toBe('Biscuit');
    expect(card()!.querySelector('.after-call-edit-key')?.textContent).toBe('Dog name');

    // Escape cancels inline editor without closing the card
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(isAfterCallCardShowing()).toBe(true);
    expect(card()!.querySelector('.after-call-edit-input')).toBeNull();

    // Open again, edit value, submit
    card()!.querySelector<HTMLButtonElement>('.after-call-fact-edit')!.click();
    const editInput = card()!.querySelector<HTMLInputElement>('.after-call-edit-input')!;
    editInput.value = 'Mochi';
    card()!.querySelector<HTMLFormElement>('.after-call-edit-form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flushMicrotasks();

    expect(mockApiPatch).toHaveBeenCalledWith(
      '/api/memories/remembered/fact-1',
      { value: 'Mochi' },
      { maxRetries: 0, timeout: 8000 }
    );
    expect(card()!.querySelector('.after-call-fact-text')?.textContent).toBe('Dog name: Mochi');
  });

  it('removes row and shows status notice when PATCH returns not-kept (credential)', async () => {
    mockApiPatch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { success: true, status: 'not-kept', reason: 'credential' },
    });

    showAfterCallCard(
      {
        remembered: [],
        rememberedFacts: [{ id: 'fact-1', subject: 'you', detail: 'door code: 1234' }],
        nextStep: null,
      },
      { personaName: 'Ferni' }
    );

    card()!.querySelector<HTMLButtonElement>('.after-call-fact-edit')!.click();
    const editInput = card()!.querySelector<HTMLInputElement>('.after-call-edit-input')!;
    editInput.value = '9876';
    card()!.querySelector<HTMLFormElement>('.after-call-edit-form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flushMicrotasks();

    expect(card()!.querySelectorAll('.after-call-fact')).toHaveLength(0);
    expect(card()!.querySelector('.after-call-status')?.getAttribute('role')).toBe('status');
    expect(card()!.querySelector('.after-call-status')?.textContent).toContain("doesn't keep");
  });

  it('shows inline alert and keeps editor open when PATCH fails', async () => {
    mockApiPatch.mockResolvedValueOnce({ ok: false, status: 500, error: 'Server error' });

    showAfterCallCard(
      {
        remembered: [],
        rememberedFacts: [{ id: 'fact-1', subject: 'you', detail: 'dog name: Biscuit' }],
        nextStep: null,
      },
      { personaName: 'Ferni' }
    );

    card()!.querySelector<HTMLButtonElement>('.after-call-fact-edit')!.click();
    const editInput = card()!.querySelector<HTMLInputElement>('.after-call-edit-input')!;
    editInput.value = 'Mochi';
    card()!.querySelector<HTMLFormElement>('.after-call-edit-form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flushMicrotasks();

    expect(card()!.querySelector('.after-call-edit-input')).not.toBeNull();
    expect(card()!.querySelector('.after-call-problem')?.getAttribute('role')).toBe('alert');
    expect(card()!.querySelector('.after-call-problem')?.textContent).toBe(
      "Couldn't save that. Try again?"
    );
  });

  it('optimistically removes a fact on Forget and calls DELETE', async () => {
    let resolveDelete!: (val: unknown) => void;
    mockApiDelete.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDelete = resolve;
      })
    );

    showAfterCallCard(
      {
        remembered: [],
        rememberedFacts: [
          { id: 'fact-1', subject: 'you', detail: 'dog name: Biscuit' },
          { id: 'fact-2', subject: 'you', detail: 'city: Boston' },
        ],
        nextStep: null,
      },
      { personaName: 'Ferni' }
    );

    card()!.querySelectorAll<HTMLButtonElement>('.after-call-fact-forget')[0].click();

    // Removed optimistically before DELETE settles
    expect(card()!.querySelectorAll('.after-call-fact')).toHaveLength(1);
    expect(card()!.querySelector('.after-call-fact-text')?.textContent).toBe('City: Boston');

    resolveDelete({ ok: true, status: 200, data: { success: true, id: 'fact-1' } });
    await flushMicrotasks();

    expect(mockApiDelete).toHaveBeenCalledWith(
      '/api/memories/remembered/fact-1',
      undefined,
      { maxRetries: 0, timeout: 8000 }
    );
    expect(card()!.querySelectorAll('.after-call-fact')).toHaveLength(1);
  });

  it('rolls back Forget and shows an alert when DELETE fails', async () => {
    mockApiDelete.mockResolvedValueOnce({ ok: false, status: 500, error: 'Failed' });

    showAfterCallCard(
      {
        remembered: [],
        rememberedFacts: [
          { id: 'fact-1', subject: 'you', detail: 'dog name: Biscuit' },
          { id: 'fact-2', subject: 'you', detail: 'city: Boston' },
        ],
        nextStep: null,
      },
      { personaName: 'Ferni' }
    );

    card()!.querySelectorAll<HTMLButtonElement>('.after-call-fact-forget')[0].click();
    await flushMicrotasks();

    const rows = card()!.querySelectorAll('.after-call-fact-text');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toBe('Dog name: Biscuit');
    expect(rows[1].textContent).toBe('City: Boston');
    expect(card()!.querySelector('.after-call-problem')?.getAttribute('role')).toBe('alert');
    expect(card()!.querySelector('.after-call-problem')?.textContent).toBe(
      "Couldn't forget that. Try again?"
    );
  });
});
