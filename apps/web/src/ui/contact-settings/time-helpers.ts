/**
 * Time option and timezone formatting helpers for Contact Settings UI.
 *
 * @module ui/contact-settings/time-helpers
 */

import { t } from '../../i18n/index.js';

/** Format hour for display (12-hour with AM/PM) */
export function formatHour(hour: number): string {
  const am = t('contactSettings.time.am', 'AM');
  const pm = t('contactSettings.time.pm', 'PM');
  if (hour === 0) return `12:00 ${am}`;
  if (hour === 12) return `12:00 ${pm}`;
  if (hour < 12) return `${hour}:00 ${am}`;
  return `${hour - 12}:00 ${pm}`;
}

/** Generate time options for the quiet hours selects */
export function generateTimeOptions(selectedValue: string): string {
  const options: string[] = [];
  for (let hour = 0; hour < 24; hour++) {
    const value = `${hour.toString().padStart(2, '0')}:00`;
    const label = formatHour(hour);
    const selected = value === selectedValue ? 'selected' : '';
    options.push(`<option value="${value}" ${selected}>${label}</option>`);
  }
  return options.join('');
}

/** Format timezone for display */
export function formatTimezone(timezone: string): string {
  try {
    // Get abbreviated timezone name
    const formatter = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      timeZoneName: 'short',
    });
    const parts = formatter.formatToParts(new Date());
    const tzPart = parts.find((p) => p.type === 'timeZoneName');
    return tzPart?.value || timezone.replace(/_/g, ' ');
  } catch {
    return timezone.replace(/_/g, ' ');
  }
}
