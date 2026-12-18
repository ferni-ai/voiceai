import { describe, expect, it } from 'vitest';
import { renderOnItDoneReportsCard } from '../../src/ui/on-it-done-reports.ui.js';
import { renderKeepsakesPanel } from '../../src/ui/keepsakes-panel.ui.js';

describe('Web UI cards: On-It Done Reports & Keepsakes', () => {
  it('renders Needs You and Done Today sections and skips empty payloads', () => {
    expect(renderOnItDoneReportsCard({ doneToday: [], needsYou: [] })).toBeNull();

    const card = renderOnItDoneReportsCard({
      needsYou: [
        {
          key: 'workflow_w1',
          source: 'workflow',
          headline: 'Dentist booking paused and needs your call.',
          at: '2026-12-14T14:00:00Z',
          told: 'text',
        },
      ],
      doneToday: [
        {
          key: 'routine_r1',
          source: 'routine',
          headline: 'Morning stretch ran: 2 items handled.',
          at: '2026-12-14T08:00:00Z',
          told: 'push',
        },
      ],
    });

    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('Needs you');
    expect(card?.textContent).toContain('Dentist booking paused and needs your call.');
    expect(card?.textContent).toContain('Done today');
    expect(card?.textContent).toContain('Morning stretch ran: 2 items handled.');
  });

  it('renders What Shifted cards and Monthly Becoming letters safely without HTML injection', () => {
    expect(renderKeepsakesPanel({ cards: [], letters: [] })).toBeNull();

    const panel = renderKeepsakesPanel({
      cards: [
        {
          sessionId: 'sess-1',
          dateIso: '2026-12-14',
          title: 'What shifted today',
          whatWeNamed: '<img src=x onerror=alert(1)> boundary',
          whatShifted: 'Protected quiet mornings',
          oneTinyStep: 'Block 8am to 9am tomorrow',
        },
      ],
      letters: [
        {
          userId: 'u1',
          monthLabel: 'December 2026',
          title: 'Who you are becoming (December 2026)',
          paragraphs: ['You followed through on three real commitments this month.'],
          evidenceCount: 3,
        },
      ],
    });

    expect(panel).not.toBeNull();
    expect(panel?.querySelectorAll('img').length).toBe(0); // XSS-safe textContent
    expect(panel?.textContent).toContain('Who you are becoming (December 2026)');
    expect(panel?.textContent).toContain('Block 8am to 9am tomorrow');
  });
});
