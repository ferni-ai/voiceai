/**
 * Regression test for Your People search-focus timer cleanup on close / teardown.
 *
 * Ensures closeYourPeople() cancels the delayed focus timer scheduled by
 * openYourPeople(), and that a late timer tick after jsdom tears down `window`
 * cannot throw `ReferenceError: window is not defined`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockApiFetch = vi.fn();

vi.mock('../../src/utils/api-helpers.js', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('../../src/ui/whisper.ui.js', () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

describe('your-people focus timer cleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockApiFetch.mockReset();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('cancels the delayed search-focus timer when closeYourPeople() is called', async () => {
    mockApiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ contacts: [], nudges: [] }),
    });
    const matchMedia = vi.fn(() => ({ matches: true }));
    vi.stubGlobal('matchMedia', matchMedia);

    vi.resetModules();
    const { openYourPeople, closeYourPeople } = await import('../../src/ui/your-people.ui.js');
    await openYourPeople();
    closeYourPeople();

    vi.advanceTimersByTime(500);
    expect(matchMedia).not.toHaveBeenCalled();
  });

  it('does not throw if the focus timer fires after window is torn down', async () => {
    mockApiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ contacts: [], nudges: [] }),
    });

    vi.resetModules();
    const { openYourPeople } = await import('../../src/ui/your-people.ui.js');
    await openYourPeople();

    vi.stubGlobal('window', undefined);
    expect(() => vi.advanceTimersByTime(500)).not.toThrow();
  });
});
