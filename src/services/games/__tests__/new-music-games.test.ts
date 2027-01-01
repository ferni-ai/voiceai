/**
 * Unit tests for decomposed music games (Finish the Lyric & Decade Challenge).
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('../game-music.js', () => ({
  searchSong: vi.fn().mockResolvedValue({ found: false }),
  playGameTrack: vi.fn().mockResolvedValue(undefined),
  stopGameTrack: vi.fn().mockResolvedValue(undefined),
  fadeOutGameTrack: vi.fn().mockResolvedValue(undefined),
}));

import { fuzzyMatchLyric, isDecadeClose, parseDecadeFromInput } from '../music-games/shared.js';
import { FinishTheLyricGame, DecadeChallengeGame } from '../new-music-games.js';

describe('new-music-games decomposed modules', () => {
  it('supports fuzzy lyric matching and decade input parsing', () => {
    expect(fuzzyMatchLyric('feelin', 'feeling')).toBe(true);
    expect(fuzzyMatchLyric('completely wrong', 'grapevine')).toBe(false);

    expect(parseDecadeFromInput('the eighties')).toBe('1980s');
    expect(parseDecadeFromInput('definitely 1990s')).toBe('1990s');
    expect(parseDecadeFromInput('unknown era')).toBeNull();
    expect(isDecadeClose('1980s', '1990s')).toBe(true);
    expect(isDecadeClose('1960s', '1990s')).toBe(false);
  });

  it('plays FinishTheLyricGame with hints, exact scoring, and skip progression', async () => {
    const game = new FinishTheLyricGame();
    const init = await game.initialize({ rounds: 2, difficulty: 'easy' });
    expect(init.totalRounds).toBe(2);

    const expected = String(init.initialState.expectedCompletion);
    const hint = game.getHint(init.initialState);
    expect(hint).toContain('Hint 1:');

    const eval1 = await game.evaluateAnswer(expected, init.initialState, 1);
    expect(eval1.correct).toBe(true);
    expect(eval1.pointsEarned).toBe(110);
    expect(eval1.gameOver).toBe(false);

    const nextState = await game.setupNextRound(init.initialState, 2);
    const skip2 = await game.handleSkip(nextState);
    expect(skip2.correct).toBe(false);
    expect(skip2.gameOver).toBe(true);
  });

  it('plays DecadeChallengeGame and awards exact and close-decade credit', async () => {
    const game = new DecadeChallengeGame();
    const init = await game.initialize({ rounds: 2 });
    expect(init.totalRounds).toBe(2);

    const currentSong = init.initialState.currentSong as { decade: string };
    const eval1 = await game.evaluateAnswer(currentSong.decade, init.initialState, 1);
    expect(eval1.correct).toBe(true);
    expect(eval1.pointsEarned).toBe(110);

    const nextState = await game.setupNextRound(init.initialState, 2);
    const hint = game.getHint(nextState);
    expect(hint).toBeTruthy();

    const skip2 = await game.handleSkip(nextState);
    expect(skip2.gameOver).toBe(true);
  });
});
