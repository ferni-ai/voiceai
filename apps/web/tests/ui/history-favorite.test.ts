/**
 * "When we've talked" said "Most connected with ferni" (the raw persona id) and
 * starred every card, though every call had been with Ferni (app.ferni.ai, 12-22).
 */
import { describe, expect, it } from 'vitest';
import {
  favoriteToShow,
  renderHistorySessionCard,
  type ConversationHistoryData,
  type ConversationSession,
} from '../../src/ui/conversation-history-detail.js';

const session = (id: string, personaId: string, personaName: string): ConversationSession => ({
  id,
  date: '2026-12-20T10:00:00Z',
  personaId,
  personaName,
  duration: 3,
  messageCount: 9,
  insights: [],
  highlights: [],
  topicsDiscussed: [],
});

const history = (sessions: ConversationSession[]): ConversationHistoryData => ({
  sessions,
  totalSessions: sessions.length,
  totalMinutes: 10,
  favoritePersona: 'ferni',
  insightCount: 0,
});

describe('Most connected with', () => {
  it('says nothing when every call was with the same persona', () => {
    expect(
      favoriteToShow(history([session('1', 'ferni', 'Ferni'), session('2', 'ferni', 'Ferni')]))
    ).toBeNull();
  });

  it('names the favourite by its display name, not its id', () => {
    expect(
      favoriteToShow(history([session('1', 'ferni', 'Ferni'), session('2', 'maya', 'Maya')]))
    ).toBe('Ferni');
  });

  it('stars a session by persona id, so a two-word name still matches', () => {
    const card = renderHistorySessionCard(
      session('3', 'alex-chen', 'Alex Chen'),
      0,
      {},
      'alex-chen'
    );
    expect(card).toContain('history__favorite-badge');
  });
});
