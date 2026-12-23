/**
 * Mood acting wiring: every expression the face shows is handed to mood
 * acting, which acts only while its switch is on (mood-acting.test.ts).
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/utils/logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { moodActing } from '../../../src/ui/avatar-motion/mood-acting-hook.js';

describe('expression engine to mood acting', () => {
  it('hands each new expression to mood acting', async () => {
    const act = vi.spyOn(moodActing, 'act');
    document.body.innerHTML = `
      <div id="coach"><div class="avatar-container"><div id="avatarRing"></div><div id="coachAvatar"></div></div></div>`;
    const fx = await import('../../../src/ui/ferni-expressions.ui.js');
    fx.initFerniExpressions();
    fx.setExpression('curious');
    fx.setExpression('sad');
    expect(act.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['curious', 'sad']));
  });
});
