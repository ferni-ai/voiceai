/**
 * "Ferni's on it" Done Today & Needs You card (Web UI).
 *
 * Renders the `ownerReports` payload returned by GET /api/on-it using design
 * tokens only (`var(--color-*)`, `var(--space-*)`, `var(--radius-*)`) and
 * XSS-safe DOM node creation (`textContent`, never `innerHTML`).
 *
 * @module web/ui/on-it-done-reports
 */

import { apiGet } from '../utils/api.js';

export interface WebOnItReportItem {
  readonly key: string;
  readonly source: 'workflow' | 'routine' | 'goal' | 'errand' | 'reminder';
  readonly headline: string;
  readonly at: string;
  readonly told: 'text' | 'push' | 'app' | null;
}

export interface WebOnItReportsSummary {
  readonly doneToday: readonly WebOnItReportItem[];
  readonly needsYou: readonly WebOnItReportItem[];
}

function el(doc: Document, tag: string, styleText: string, text?: string): HTMLElement {
  const node = doc.createElement(tag);
  if (styleText) node.setAttribute('style', styleText);
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildSection(
  doc: Document,
  heading: string,
  items: readonly WebOnItReportItem[],
  accentVar: string
): HTMLElement {
  const section = el(doc, 'section', 'display:flex;flex-direction:column;gap:var(--space-2,8px);');
  section.setAttribute('data-on-it-section', heading.toLowerCase().replace(/\s+/g, '-'));

  const title = el(
    doc,
    'h3',
    `margin:0;font-size:var(--text-sm);font-weight:600;letter-spacing:0.02em;color:var(${accentVar});`,
    heading
  );
  section.appendChild(title);

  const list = el(
    doc,
    'ul',
    'list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:var(--space-2,8px);'
  );
  for (const item of items) {
    const row = el(
      doc,
      'li',
      'padding:var(--space-3,12px);border-radius:var(--radius-md,12px);background:var(--color-surface-raised,var(--color-surface));border:1px solid var(--color-border);display:flex;flex-direction:column;gap:4px;'
    );
    row.setAttribute('data-report-key', item.key);
    row.appendChild(
      el(
        doc,
        'span',
        'color:var(--color-text-primary);font-size:var(--text-base);line-height:1.4;',
        item.headline
      )
    );
    row.appendChild(
      el(doc, 'span', 'color:var(--color-text-secondary);font-size:var(--text-xs);', item.source)
    );
    list.appendChild(row);
  }
  section.appendChild(list);
  return section;
}

/**
 * Render the "Ferni's on it" Done Today + Needs You card, or null if empty.
 */
export function renderOnItDoneReportsCard(
  summary: WebOnItReportsSummary | null | undefined,
  doc: Document = document
): HTMLElement | null {
  if (!summary) return null;
  if (summary.doneToday.length === 0 && summary.needsYou.length === 0) return null;

  const card = el(
    doc,
    'article',
    'display:flex;flex-direction:column;gap:var(--space-4,16px);padding:var(--space-4,16px);border-radius:var(--radius-lg,16px);background:var(--color-surface);border:1px solid var(--color-border);box-shadow:var(--shadow-sm);'
  );
  card.setAttribute('data-testid', 'on-it-done-reports-card');
  card.appendChild(
    el(
      doc,
      'h2',
      'margin:0;font-size:var(--text-lg);font-weight:600;color:var(--color-text-primary);',
      "Ferni's on it"
    )
  );

  if (summary.needsYou.length > 0) {
    card.appendChild(buildSection(doc, 'Needs you', summary.needsYou, '--color-warning'));
  }
  if (summary.doneToday.length > 0) {
    card.appendChild(buildSection(doc, 'Done today', summary.doneToday, '--color-accent'));
  }

  return card;
}

export const ON_IT_PANEL_STORAGE_KEY = 'ferni:flag:on-it-panel';

export function onItPanelEnabled(): boolean {
  try {
    const override = localStorage.getItem(ON_IT_PANEL_STORAGE_KEY);
    if (override === 'true') return true;
    if (override === 'false') return false;
  } catch {
    // Storage can throw in private mode; fall back to the build default.
  }
  return import.meta.env.VITE_FERNI_ON_IT === 'true';
}

/**
 * Fetch GET /api/on-it and prepend the "Ferni's on it" card into `container`
 * when the feature flag is enabled and the signed-in caller has active reports.
 * Returns false without issuing a request when the flag is off (zero 404 noise).
 */
export async function mountOnItDoneReportsSection(
  container: Element,
  doc: Document = document
): Promise<boolean> {
  if (!onItPanelEnabled()) return false;
  try {
    const res = await apiGet<{ ownerReports?: WebOnItReportsSummary }>('/api/on-it');
    if (!res.ok || !res.data?.ownerReports) return false;
    if (!container.isConnected) return false;
    container.querySelector('[data-testid="on-it-done-reports-card"]')?.remove();
    const card = renderOnItDoneReportsCard(res.data.ownerReports, doc);
    if (!card) return false;
    container.prepend(card);
    return true;
  } catch {
    return false;
  }
}
