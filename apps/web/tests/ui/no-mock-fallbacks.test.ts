/**
 * Regression guard: production UI modules never fall back to mock/demo data.
 *
 * Verifies add-person, your-people, conversation-memory, and related contact
 * modules show honest empty/error states instead of mock records even when
 * dev mode is toggled on.
 *
 * @vitest-environment jsdom
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockApiFetch = vi.fn();
const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();

vi.mock('../../src/utils/api-helpers.js', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('../../src/ui/whisper.ui.js', () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

const UI_DIR = join(__dirname, '..', '..', 'src', 'ui');

describe('production UI modules have no mock/demo fallbacks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    localStorage.setItem('ferni_dev_mode', 'true');
  });

  afterEach(() => {
    localStorage.removeItem('ferni_dev_mode');
  });

  it('none of the purged UI modules reference mock-contacts, MOCK_NUDGES, demo_001, or coming-soon stubs', () => {
    const files = [
      'add-person.ui.ts',
      'your-people.ui.ts',
      'conversation-memory.ui.ts',
      'calendar-settings.ui.ts',
      'gift-suggestions.ui.ts',
      'conversation-starters.ui.ts',
      'import-contacts.ui.ts',
    ];
    for (const file of files) {
      const source = readFileSync(join(UI_DIR, file), 'utf8');
      expect(source, `${file} should not import mock-contacts`).not.toContain('mock-contacts');
      expect(source, `${file} should not use shouldUseDemoData`).not.toContain('shouldUseDemoData');
      expect(source, `${file} should not reference MOCK_NUDGES`).not.toContain('MOCK_NUDGES');
      expect(source, `${file} should not contain demo_001`).not.toContain('demo_001');
      expect(source, `${file} should not contain --coming-soon`).not.toContain('--coming-soon');
    }
  });

  it('your-people shows an honest error state when /api/contacts fails instead of mock contacts', async () => {
    mockApiFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Server error' }),
    });

    vi.resetModules();
    const { openYourPeople, closeYourPeople } = await import('../../src/ui/your-people.ui.js');
    await openYourPeople();

    expect(document.body.textContent).not.toContain('Sarah');
    expect(document.querySelector('.yp-error-message')).not.toBeNull();
    expect(document.querySelector('.yp-error-retry')).not.toBeNull();
    closeYourPeople();
  });

  it('add-person reports error and never fakes success when POST /api/contacts fails', async () => {
    mockApiFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Could not save' }),
    });

    const onSuccess = vi.fn();
    vi.resetModules();
    const { openAddPerson, closeAddPerson } = await import('../../src/ui/add-person.ui.js');
    openAddPerson({ onSuccess });

    const nameInput = document.querySelector<HTMLInputElement>('#ap-name');
    expect(nameInput).not.toBeNull();
    nameInput!.value = 'Jordan';
    nameInput!.dispatchEvent(new Event('input', { bubbles: true }));

    const submitBtn = document.querySelector<HTMLButtonElement>('#ap-save');
    expect(submitBtn).not.toBeNull();
    submitBtn!.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(onSuccess).not.toHaveBeenCalled();
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith('Could not save');
    closeAddPerson();
  });
});
