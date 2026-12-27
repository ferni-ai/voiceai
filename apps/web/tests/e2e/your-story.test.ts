/**
 * E2E Contract Tests — Your Story, Keepsakes & On-It Rendering (real production modules).
 *
 * Verifies XSS-safe DOM rendering (`textContent`, zero script injection) and honest
 * empty-state handling across real story & hub card builders.
 */

import { describe, expect, it } from 'vitest';
import { renderKeepsakesPanel } from '../../src/ui/keepsakes-panel.ui.js';
import { renderOnItDoneReportsCard } from '../../src/ui/on-it-done-reports.ui.js';

describe('Your Story & Superpower Card E2E Contracts', () => {
  it('renders Keepsakes cards and monthly letters safely without XSS script execution', () => {
    const el = renderKeepsakesPanel({
      cards: [
        {
          sessionId: 'sess-xss',
          dateIso: '2026-12-19',
          title: '<script>window.__xss=1</script>Real title',
          whatWeNamed: 'Overcommitment',
          whatShifted: 'Protected mornings',
          oneTinyStep: 'Say no to one meeting',
        },
      ],
      letters: [
        {
          userId: 'u-1',
          monthLabel: '2026-12',
          title: 'December Letter',
          paragraphs: ['Steady progress all month.'],
          evidenceCount: 4,
        },
      ],
    });

    expect(el).not.toBeNull();
    expect(el!.querySelectorAll('script')).toHaveLength(0);
    expect(el!.textContent).toContain('Real title');
    expect(el!.textContent).toContain('December Letter');
  });

  it('returns null cleanly when Keepsakes or On-It payloads are empty', () => {
    expect(renderKeepsakesPanel({ cards: [], letters: [] })).toBeNull();
    expect(renderOnItDoneReportsCard({ doneToday: [], needsYou: [] })).toBeNull();
  });

  it('renders On-It Done Today and Needs You sections safely via textContent', () => {
    const card = renderOnItDoneReportsCard({
      doneToday: [
        {
          key: 'd-1',
          source: 'routine',
          headline: '<img src=x onerror=alert(1)>Booked checkup',
          at: '2026-12-19T10:00:00Z',
          told: 'app',
        },
      ],
      needsYou: [
        {
          key: 'n-1',
          source: 'errand',
          headline: 'Confirm flight window',
          at: '2026-12-19T11:00:00Z',
          told: null,
        },
      ],
    });

    expect(card).not.toBeNull();
    expect(card!.querySelectorAll('img')).toHaveLength(0);
    expect(card!.textContent).toContain('Booked checkup');
    expect(card!.textContent).toContain('Confirm flight window');
  });
});
