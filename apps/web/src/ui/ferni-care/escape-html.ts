/**
 * Escape text from templates or saved routines before it goes into innerHTML.
 * Safe in element text and in quoted attributes (unlike the textContent ->
 * innerHTML trick, which leaves quotes alone).
 */
export function escapeHtml(value: unknown): string {
  const s = value == null ? '' : typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
