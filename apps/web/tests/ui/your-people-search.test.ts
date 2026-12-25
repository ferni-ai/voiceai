/**
 * Your People search: typing keeps the same input (focus, caret, value), a value with
 * quotes survives a re-render of the panel, and the list still filters and opens as you type.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
const openRelationshipCard = vi.hoisted(() => vi.fn());

vi.mock('../../src/utils/api-helpers.js', () => ({ apiFetch }));
vi.mock('../../src/ui/relationship-card.ui.js', () => ({ openRelationshipCard }));
vi.mock('../../src/utils/environment.js', () => ({ shouldUseDemoData: () => false }));
vi.mock('../../src/i18n/index.js', () => ({
  t: (_k: string, fallback?: string) => fallback ?? _k,
}));

import { openYourPeople, closeYourPeople } from '../../src/ui/your-people.ui.js';

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

const PEOPLE = [
  { contactId: 'c1', name: 'Marcus Lee', relationship: 'friend' },
  { contactId: 'c2', name: 'Priya Shah', relationship: 'friend' },
];

function searchInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('.yp-search-input');
  if (!input) throw new Error('no search input');
  return input;
}

/** Types one character at a time, the way a keyboard does: each keystroke fires input. */
function type(input: HTMLInputElement, text: string): void {
  for (const char of text) {
    input.value += char;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function names(): string[] {
  return [...document.querySelectorAll('.yp-person-name')].map(
    (el) => el.textContent?.trim() ?? ''
  );
}

describe('Your People search', () => {
  beforeEach(async () => {
    closeYourPeople();
    document.body.innerHTML = '';
    openRelationshipCard.mockClear();
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/contacts') return json({ contacts: PEOPLE });
      if (url === '/api/contacts/nudges') return json({ nudges: [] });
      return json({});
    });
    await openYourPeople();
    await vi.waitFor(() => expect(document.querySelectorAll('.yp-person')).toHaveLength(2));
  });

  it('keeps focus, caret and the same input while you type', () => {
    const input = searchInput();
    input.focus();

    type(input, 'pri');

    expect(searchInput()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('pri');
    expect(input.selectionStart).toBe(3);
  });

  it('keeps a search with quotes intact when the panel re-renders', () => {
    const query = `Mo's "big" list`;
    type(searchInput(), query);

    // A filter tap re-renders the whole panel, header and search box included
    document.querySelector<HTMLElement>('.yp-filter[data-filter="all"]')?.click();

    expect(searchInput().value).toBe(query);
  });

  it('filters the list as you type', () => {
    type(searchInput(), 'pri');

    expect(names()).toEqual(['Priya Shah']);
  });

  it('opens the person left after a search', async () => {
    type(searchInput(), 'pri');

    document.querySelector<HTMLElement>('.yp-person[data-contact-id="c2"]')?.click();

    await vi.waitFor(() =>
      expect(openRelationshipCard).toHaveBeenCalledWith('c2', expect.anything())
    );
  });

  it('keeps Try again working after typing while the list failed to load', async () => {
    closeYourPeople();
    let contactReads = 0;
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/contacts') {
        contactReads += 1;
        return contactReads === 1
          ? new Response('{}', { status: 500 })
          : json({ contacts: PEOPLE });
      }
      if (url === '/api/contacts/nudges') return json({ nudges: [] });
      return json({});
    });
    await openYourPeople();
    await vi.waitFor(() => expect(document.querySelector('.yp-error-retry')).not.toBeNull());

    type(searchInput(), 'm');
    document.querySelector<HTMLElement>('.yp-error-retry')?.click();

    await vi.waitFor(() => expect(names()).toEqual(['Marcus Lee']));
  });

  it('shows person fields as text, never as markup', async () => {
    closeYourPeople();
    const odd = {
      contactId: 'c3" data-x="1',
      name: '<Ann Lee',
      relationship: `Mo's "<b>crew</b>"`,
    };
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/contacts') return json({ contacts: [odd] });
      if (url === '/api/contacts/nudges') return json({ nudges: [] });
      return json({});
    });
    await openYourPeople();
    await vi.waitFor(() => expect(document.querySelectorAll('.yp-person')).toHaveLength(1));

    const row = document.querySelector<HTMLElement>('.yp-person');
    expect(row?.dataset.contactId, 'contact id attribute').toBe(odd.contactId);
    expect(row?.querySelector('.yp-person-avatar')?.textContent, 'initials').toBe('<L');
    const meta = row?.querySelector('.yp-person-meta span');
    expect(meta?.textContent, 'relationship').toBe(odd.relationship);
    expect(row?.querySelector('b'), 'no markup from person fields').toBeNull();
  });

  it('keeps a numeric contact id, so the row still opens', async () => {
    closeYourPeople();
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/contacts') {
        return json({ contacts: [{ contactId: 42, name: 'Ann Lee', relationship: 'friend' }] });
      }
      if (url === '/api/contacts/nudges') {
        return json({ nudges: [{ contactId: 43, contactName: 'Bo Diaz', reason: 'Say hi' }] });
      }
      return json({});
    });
    await openYourPeople();
    await vi.waitFor(() => expect(document.querySelectorAll('.yp-person')).toHaveLength(1));

    const person = document.querySelector<HTMLElement>('.yp-person');
    const nudge = document.querySelector<HTMLElement>('.yp-nudge');
    expect(person?.dataset.contactId, 'person contact id').toBe('42');
    expect(nudge?.dataset.contactId, 'nudge contact id').toBe('43');

    person?.click();
    await vi.waitFor(() =>
      expect(openRelationshipCard).toHaveBeenCalledWith('42', expect.anything())
    );
  });

  it('keeps the panel the same size while a search is typed and cleared', async () => {
    closeYourPeople();
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/contacts') return json({ contacts: PEOPLE });
      if (url === '/api/contacts/nudges') {
        return json({ nudges: [{ contactId: 'c1', contactName: 'Bo Kim', reason: 'Ring him' }] });
      }
      return json({});
    });
    await openYourPeople();
    await vi.waitFor(() => expect(document.querySelector('.yp-nudge')).not.toBeNull());
    const panel = document.querySelector('.your-people-panel');
    const input = searchInput();
    const search = (query: string) => {
      input.value = query;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    search('a');
    search('');
    const settled = panel?.childNodes.length;
    for (let i = 0; i < 6; i++) {
      search('a');
      search('');
    }

    expect(panel?.childNodes.length, 'panel child nodes').toBe(settled);
    expect(panel?.querySelectorAll('.yp-nudges')).toHaveLength(1);
  });
});
