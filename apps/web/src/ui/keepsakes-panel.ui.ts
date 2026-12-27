/**
 * Keepsake Artifacts Web UI:
 * - "What shifted today" 3-line post-call reflection cards
 * - Monthly "Who you are becoming" narrative letters
 *
 * Uses design tokens only and XSS-safe textContent DOM creation.
 *
 * @module web/ui/keepsakes-panel
 */

import { apiGet } from '../utils/api.js';

export interface WebWhatShiftedCard {
  readonly sessionId: string;
  readonly dateIso: string;
  readonly title: string;
  readonly whatWeNamed: string;
  readonly whatShifted: string;
  readonly oneTinyStep: string | null;
}

export interface WebMonthlyBecomingLetter {
  readonly userId: string;
  readonly monthLabel: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly evidenceCount: number;
}

export interface WebKeepsakesPayload {
  readonly cards: readonly WebWhatShiftedCard[];
  readonly letters: readonly WebMonthlyBecomingLetter[];
}

function el(doc: Document, tag: string, styleText: string, text?: string): HTMLElement {
  const node = doc.createElement(tag);
  if (styleText) node.setAttribute('style', styleText);
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderShiftedCard(doc: Document, card: WebWhatShiftedCard): HTMLElement {
  const item = el(
    doc,
    'article',
    'display:flex;flex-direction:column;gap:var(--space-2,8px);padding:var(--space-4,16px);border-radius:var(--radius-lg,16px);background:var(--color-surface-raised,var(--color-surface));border:1px solid var(--color-border);'
  );
  item.setAttribute('data-keepsake-card', card.sessionId);
  item.appendChild(
    el(doc, 'span', 'font-size:var(--text-xs);color:var(--color-text-secondary);', card.dateIso)
  );
  item.appendChild(
    el(
      doc,
      'h3',
      'margin:0;font-size:var(--text-base);font-weight:600;color:var(--color-text-primary);',
      card.title
    )
  );
  item.appendChild(
    el(
      doc,
      'p',
      'margin:0;font-size:var(--text-sm);color:var(--color-text-secondary);',
      `What we named: ${card.whatWeNamed}`
    )
  );
  item.appendChild(
    el(
      doc,
      'p',
      'margin:0;font-size:var(--text-base);color:var(--color-text-primary);',
      `What shifted: ${card.whatShifted}`
    )
  );
  if (card.oneTinyStep) {
    item.appendChild(
      el(
        doc,
        'p',
        'margin:0;font-size:var(--text-sm);font-weight:500;color:var(--color-accent);',
        `One tiny step: ${card.oneTinyStep}`
      )
    );
  }
  return item;
}

function renderBecomingLetter(doc: Document, letter: WebMonthlyBecomingLetter): HTMLElement {
  const details = el(
    doc,
    'details',
    'padding:var(--space-4,16px);border-radius:var(--radius-lg,16px);background:var(--color-surface);border:1px solid var(--color-border);box-shadow:var(--shadow-sm);'
  );
  details.setAttribute('data-becoming-letter', letter.monthLabel);
  details.setAttribute('open', 'true');
  details.appendChild(
    el(
      doc,
      'summary',
      'cursor:pointer;font-size:var(--text-base);font-weight:600;color:var(--color-text-primary);',
      letter.title
    )
  );
  const body = el(
    doc,
    'div',
    'margin-top:var(--space-3,12px);display:flex;flex-direction:column;gap:var(--space-2,8px);'
  );
  for (const para of letter.paragraphs) {
    body.appendChild(
      el(
        doc,
        'p',
        'margin:0;font-size:var(--text-base);line-height:1.55;color:var(--color-text-secondary);',
        para
      )
    );
  }
  details.appendChild(body);
  return details;
}

/** Render the Keepsakes panel containing shifted cards and monthly letters, or null if empty. */
export function renderKeepsakesPanel(
  payload: WebKeepsakesPayload | null | undefined,
  doc: Document = document
): HTMLElement | null {
  if (!payload || (payload.cards.length === 0 && payload.letters.length === 0)) return null;

  const container = el(
    doc,
    'section',
    'display:flex;flex-direction:column;gap:var(--space-4,16px);'
  );
  container.setAttribute('data-testid', 'keepsakes-panel');

  for (const letter of payload.letters) {
    container.appendChild(renderBecomingLetter(doc, letter));
  }
  for (const card of payload.cards) {
    container.appendChild(renderShiftedCard(doc, card));
  }

  return container;
}

export const KEEPSAKES_PANEL_STORAGE_KEY = 'ferni:flag:keepsakes-panel';

export function keepsakesPanelEnabled(): boolean {
  try {
    const override = localStorage.getItem(KEEPSAKES_PANEL_STORAGE_KEY);
    if (override === 'true') return true;
    if (override === 'false') return false;
  } catch {
    // Storage can throw in private mode; fall back to the build default.
  }
  return import.meta.env.VITE_KEEPSAKE_ARTIFACTS === 'true';
}

/**
 * Fetch GET /api/keepsakes and mount "What shifted today" cards + monthly
 * "Who you are becoming" letters inside `container` (Our Story).
 * Returns false without issuing a request when the flag is off (zero 404 noise).
 */
export async function mountKeepsakesSection(
  container: Element,
  doc: Document = document
): Promise<boolean> {
  if (!keepsakesPanelEnabled()) return false;
  try {
    const res = await apiGet<WebKeepsakesPayload>('/api/keepsakes');
    if (!res.ok || !res.data) return false;
    if (!container.isConnected) return false;
    container.querySelector('[data-testid="keepsakes-panel"]')?.remove();
    const panel = renderKeepsakesPanel(res.data, doc);
    if (!panel) return false;
    container.appendChild(panel);
    return true;
  } catch {
    return false;
  }
}
