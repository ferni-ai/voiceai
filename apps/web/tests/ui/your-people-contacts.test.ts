/**
 * Your People contacts: whatever /api/contacts sends, the panel opens, lists the people it can
 * show, and never renders markup from a contact field.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('../../src/utils/api-helpers.js', () => ({ apiFetch }));
vi.mock('../../src/ui/relationship-card.ui.js', () => ({ openRelationshipCard: vi.fn() }));
vi.mock('../../src/utils/environment.js', () => ({ shouldUseDemoData: () => false }));
// Counts are filled in the way the real t() does it: as given, with no escaping
vi.mock('../../src/i18n/index.js', () => ({
  getLocale: () => 'en',
  t: (key: string, a?: unknown) =>
    typeof a === 'string'
      ? a
      : a && typeof a === 'object' && 'count' in a
        ? `${String(a.count)} days`
        : key,
}));

import { openYourPeople, closeYourPeople } from '../../src/ui/your-people.ui.js';
import { parseContactsResponse } from '../../src/ui/your-people-contacts.js';

const GOOD = { contactId: 'c0', name: 'Marcus Lee', relationship: 'friend' };

async function open(body: unknown): Promise<void> {
  apiFetch.mockImplementation(
    async (url: string) =>
      new Response(JSON.stringify(url === '/api/contacts' ? body : { nudges: [] }), { status: 200 })
  );
  await openYourPeople();
}

function names(): string[] {
  return [...document.querySelectorAll('.yp-person-name')].map(
    (el) => el.textContent?.trim() ?? ''
  );
}

function search(text: string): void {
  const input = document.querySelector<HTMLInputElement>('.yp-search-input');
  if (!input) throw new Error('no search input');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Your People contacts from the API', () => {
  beforeEach(() => {
    closeYourPeople();
    document.body.innerHTML = '';
  });

  it('lists a contact whose name is a number by its digits', async () => {
    await open({ contacts: [GOOD, { contactId: 'c1', name: 42 }] });
    expect(names()).toEqual(['Marcus Lee', '42']);
  });

  it('lists a contact whose name is null, an object or missing under its email or phone', async () => {
    await open({
      contacts: [
        { contactId: 'c1', name: null, email: 'ana@example.com', relationship: 'friend' },
        { contactId: 'c2', name: { first: 'Bo' }, phone: '+1 555 0101', relationship: 'friend' },
        { contactId: 'c3', phone: 5550102, relationship: 'friend' },
        { contactId: 'c4', name: '   ', email: ' ', phone: '+1 555 0103', relationship: 'friend' },
      ],
    });
    expect(names()).toEqual(['ana@example.com', '+1 555 0101', '5550102', '+1 555 0103']);
  });

  it('leaves out a contact with no name, email or phone, and lists the rest', async () => {
    await open({
      contacts: [
        { contactId: 'c1', name: null },
        { contactId: 'c2', name: { first: 'Ana' }, email: {} },
        { contactId: 'c3' },
        { contactId: 'c4', name: '   ', phone: '' },
        GOOD,
      ],
    });
    expect(names()).toEqual(['Marcus Lee']);
  });

  it('leaves out entries that are not objects', async () => {
    await open({ contacts: [null, 7, 'Ana', GOOD] });
    expect(names()).toEqual(['Marcus Lee']);
  });

  it('shows the empty state when contacts is not a list', async () => {
    await open({ contacts: 'Ana' });
    expect(names()).toEqual([]);
    expect(document.querySelector('.yp-empty-title')).not.toBeNull();
  });

  it('searches a contact whose phone is a number and whose other fields have the wrong type', async () => {
    await open({
      contacts: [
        GOOD,
        {
          contactId: 'c1',
          name: 'Priya Shah',
          phone: 5551234,
          email: 7,
          relationship: 3,
          notes: {},
        },
      ],
    });
    search('555');
    expect(names()).toEqual(['Priya Shah']);
  });

  it('never renders markup from a day count or a malformed upcoming date', async () => {
    await open({
      contacts: [
        { contactId: 'c1', name: 'Ana', daysSinceContact: '<b>x</b>', upcomingDate: 'soon' },
        { contactId: 'c2', name: 'Bo', upcomingDate: null },
        { contactId: 'c3', name: 'Cy', upcomingDate: { type: 'birthday' } },
      ],
    });
    expect(names()).toEqual(['Ana', 'Bo', 'Cy']);
    expect(document.querySelector('.yp-person-meta b')).toBeNull();
    expect(document.querySelector('.yp-person-upcoming')).toBeNull();
  });

  it('shows a real upcoming date with its day count', async () => {
    await open({
      contacts: [
        { contactId: 'c1', name: 'Ana', upcomingDate: { type: 'birthday', daysUntil: 3 } },
      ],
    });
    expect(document.querySelector('.yp-person-upcoming')?.textContent).toContain('3 days');
  });

  it('never renders markup from an upcoming-date day count', async () => {
    await open({
      contacts: [
        { contactId: 'c1', name: 'Ana', upcomingDate: { type: 'birthday', daysUntil: '<b>x</b>' } },
      ],
    });
    expect(names()).toEqual(['Ana']);
    expect(document.querySelector('.yp-person-upcoming b')).toBeNull();
  });

  it('lists a nameless contact with an email and a phone under the email', async () => {
    await open({
      contacts: [{ contactId: 'c1', name: null, email: 'ana@example.com', phone: '+1 555 0101' }],
    });
    expect(names()).toEqual(['ana@example.com']);
  });

  it('searches past a contact whose notes are not text', async () => {
    await open({
      contacts: [
        { ...GOOD, notes: 'climbing on Sundays' },
        { contactId: 'c1', name: 'Priya Shah', notes: {} },
      ],
    });
    search('climb');
    expect(names()).toEqual(['Marcus Lee']);
  });

  it('counts only a real true as needing attention', async () => {
    await open({
      contacts: [GOOD, { contactId: 'c1', name: 'Priya Shah', needsAttention: 'false' }],
    });
    document.querySelector<HTMLElement>('.yp-filter[data-filter="attention"]')?.click();
    expect(names()).toEqual([]);
  });

  it('leaves out a last-contact time that is not text from the recent list', async () => {
    await open({
      contacts: [
        { ...GOOD, lastInteraction: '2026-12-01T10:00:00Z' },
        { contactId: 'c1', name: 'Priya Shah', lastInteraction: { seconds: 1 } },
      ],
    });
    document.querySelector<HTMLElement>('.yp-filter[data-filter="recent"]')?.click();
    expect(names()).toEqual(['Marcus Lee']);
  });
});

describe('parseContactsResponse', () => {
  it('keeps a good entry as it is', () => {
    const good = {
      contactId: 'c9',
      name: 'Marcus Lee',
      email: 'marcus@example.com',
      phone: '+1 555 0100',
      relationship: 'friend',
      notes: 'climbing on Sundays',
      strengthScore: 72,
      strengthTrend: 'growing',
      lastInteraction: '2026-12-01T10:00:00Z',
      daysSinceContact: 3,
      upcomingDate: { type: 'birthday', label: 'Birthday', daysUntil: 5 },
      needsAttention: true,
    };
    expect(parseContactsResponse({ contacts: [good] })).toEqual([good]);
    expect(parseContactsResponse([good])).toEqual([good]);
  });
});
