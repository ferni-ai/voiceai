/**
 * The "What Ferni remembers" panel shows each fact as the caller's words, as
 * plain text, with where it came from and, when known, how long ago.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/i18n/index.js', () => ({ t: (key: string) => key }));
vi.mock('../../../src/ui/whisper.ui.js', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../src/utils/api.js', () => ({
  apiGet: vi.fn(),
  apiDelete: vi.fn(),
  apiPatch: vi.fn(),
}));
vi.mock('../../../src/ui/memory/memory-correction.ui.js', () => ({ openCorrectionModal: vi.fn() }));

import { cleanupFerniKnowsUI, openFerniKnowsPanel } from '../../../src/ui/memory/ferni-knows.ui.js';
import { toKnowledgeItem, type RememberedFact } from '../../../src/ui/memory/remembered.js';

afterEach(() => {
  cleanupFerniKnowsUI();
  document.body.replaceChildren();
});

/** Open the panel with one fact and return its row's two lines. */
function showOne(fact: RememberedFact): { row: HTMLElement; words: string; meta: string } {
  openFerniKnowsPanel([toKnowledgeItem(fact)]);
  const row = document.querySelector<HTMLElement>('.knowledge-item');
  if (!row) throw new Error('no row rendered');
  const [words, meta] = [...row.querySelectorAll('p')].map((p) => (p.textContent ?? '').trim());
  return { row, words: words ?? '', meta: meta ?? '' };
}

describe('What Ferni remembers panel', () => {
  it('shows a fact with markup in it as the literal text', () => {
    const { row, words } = showOne({ id: 'a', subject: 'you', detail: '<b>"x"</b>' });
    expect(words).toBe('<b>"x"</b>');
    expect(row.querySelector('b')).toBeNull();
  });

  it('shows no age when the fact has no date', () => {
    expect(
      toKnowledgeItem({ id: 'b', subject: 'you', detail: 'likes tea' }).learnedAt
    ).toBeUndefined();
    const { meta } = showOne({ id: 'b', subject: 'you', detail: 'likes tea' });
    expect(meta).toBe('ferniKnows.ferniNoticed');
  });

  it('still shows the age of a dated fact', () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const { meta } = showOne({
      id: 'c',
      subject: 'you',
      detail: 'likes tea',
      learnedAt: twoDaysAgo,
    });
    expect(meta).toBe('ferniKnows.ferniNoticed • 2 days ago');
  });

  it('says where the fact came from instead of a percentage', () => {
    expect(showOne({ id: 'd', subject: 'you', detail: 'likes tea', fromYou: true }).meta).toBe(
      'ferniKnows.toldFerni'
    );
    cleanupFerniKnowsUI();
    expect(showOne({ id: 'e', subject: 'you', detail: 'likes tea' }).meta).toBe(
      'ferniKnows.ferniNoticed'
    );
  });
});
