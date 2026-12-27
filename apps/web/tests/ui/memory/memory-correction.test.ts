/**
 * The "fix this memory" modal shows the fact and pre-fills the edit box with
 * the caller's own words, exactly as written, as plain text.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/i18n/index.js', () => ({ t: (key: string) => key }));

import {
  cleanupMemoryCorrectionUI,
  openCorrectionModal,
} from '../../../src/ui/memory/memory-correction.ui.js';

afterEach(() => {
  cleanupMemoryCorrectionUI();
  document.body.replaceChildren();
});

function open(content: string): HTMLElement {
  openCorrectionModal(
    { id: 'm1', content, category: 'fact', confidence: 0.9, source: 'inferred' },
    vi.fn()
  );
  const card = document.querySelector<HTMLElement>('.correction-card');
  if (!card) throw new Error('modal did not open');
  return card;
}

describe('memory correction modal', () => {
  it('shows the current fact as its literal words', () => {
    const content = '<b>x</b><img src=x onerror=1>';
    const card = open(content);
    const block = card.children[1] as HTMLElement;
    expect(block.querySelector('b, img')).toBeNull();
    const paras = block.querySelectorAll('p');
    expect(paras[paras.length - 1]?.textContent).toBe(content);
  });

  it('pre-fills the edit box with the fact, whatever characters it holds', () => {
    const content = 'a</textarea><img src=x onerror=1>';
    open(content);
    expect(document.querySelector('img')).toBeNull();
    const box = document.getElementById('corrected-content') as HTMLTextAreaElement | null;
    expect(box?.value).toBe(content);
  });
});
