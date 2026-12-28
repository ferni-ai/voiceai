/**
 * The one quiet-hours window: the one saved in "How I reach you"
 * (/api/user/preferences quietHoursStart/End). Texts and calls already follow
 * it on the server; a notification shown in the browser follows it too, so
 * no second window is kept in this browser.
 *
 * @module services/quiet-hours-window
 */

import { apiGet } from '../utils/api.js';
import { isWithinQuietHours } from './timezone.service.js';

interface PrefsAnswer {
  preferences?: { quietHoursStart?: string; quietHoursEnd?: string };
}

/** Whether the saved window covers now. No saved window, or no answer, means not quiet. */
export async function isQuietNow(): Promise<boolean> {
  const res = await apiGet<PrefsAnswer>('/api/user/preferences'); // never throws: { ok: false }
  const prefs = res.ok ? res.data?.preferences : undefined;
  if (!prefs?.quietHoursStart || !prefs.quietHoursEnd) return false;
  return isWithinQuietHours(prefs.quietHoursStart, prefs.quietHoursEnd);
}
