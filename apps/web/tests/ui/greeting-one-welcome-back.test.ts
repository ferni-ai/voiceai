/**
 * Home said "Welcome back" twice: the subtitle under Ferni's name
 * (relationshipStages.subtitles.comeback) and the greeting under the Talk
 * button. The greeting line no longer says it, so it can't repeat the subtitle.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPersonalizedGreeting } from '../../src/ui/greeting.ui.js';

function storeReturningVisitor(lastVisit: number): void {
  localStorage.setItem(
    'voiceai_user_history',
    JSON.stringify({
      lastVisit,
      visitCount: 5,
      streak: 1,
      lastStreakDate: new Date().toDateString(),
      conversationCount: 4,
      favoritePersona: null,
    })
  );
}

/** Every greeting the pool can pick, by walking Math.random across it. */
function everyGreeting(): string[] {
  const seen: string[] = [];
  for (const r of [0, 0.34, 0.67, 0.99]) {
    vi.spyOn(Math, 'random').mockReturnValue(r);
    seen.push(getPersonalizedGreeting());
  }
  return seen;
}

describe('home greeting', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('never says "Welcome back" to someone returning the same day', () => {
    storeReturningVisitor(Date.now());
    const greetings = everyGreeting();
    expect(greetings.length).toBe(4);
    for (const g of greetings) expect(g).not.toMatch(/welcome back/i);
  });

  it('never says "Welcome back" to someone returning after two days', () => {
    storeReturningVisitor(Date.now() - 2 * 86_400_000);
    for (const g of everyGreeting()) expect(g).not.toMatch(/welcome back/i);
  });
});
