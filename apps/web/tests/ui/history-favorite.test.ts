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

  it('uses the server name for a persona the web app does not know', () => {
    const data = { ...history([session('1', 'peter-lynch', 'Tom'), session('2', 'maya', 'Maya')]) };
    expect(favoriteToShow({ ...data, favoritePersona: 'peter-lynch' })).toBe('Tom');
  });

  it('says nothing for a favourite with no session or no favourite at all', () => {
    const data = history([session('1', 'maya', 'Maya'), session('2', 'alex-chen', 'Alex Chen')]);
    expect(favoriteToShow({ ...data, favoritePersona: 'custom-agent-7' })).toBeNull();
    expect(favoriteToShow({ ...data, favoritePersona: undefined })).toBeNull();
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
