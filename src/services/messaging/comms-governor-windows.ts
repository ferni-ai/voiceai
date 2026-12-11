/**
 * Pure IANA quiet-window evaluation and budget-cap resolution for CommsGovernor.
 * Zero I/O, zero wall clock, zero env, zero randomness.
 *
 * @module services/messaging/comms-governor-windows
 */
import { isValidTimeZone, wallTimeIn, zonedWallTimeToUtc } from '../../utils/time-zone.js';
import type {
  CommsBudgetCaps,
  CommsChannel,
  CommsDecision,
  CommsGovernorPrefs,
  CommsProactiveFrequency,
  CommsQuietWindow,
} from './comms-governor-types.js';

const HOUR_MS = 3_600_000;
const DEFAULT_MIN_SPACING_MS = 4 * HOUR_MS;
const DEFAULT_QUIET_WINDOW: CommsQuietWindow = {
  startHour: 21,
  startMinute: 0,
  endHour: 8,
  endMinute: 0,
};
const FALLBACK_COAST_ZONES: readonly string[] = ['America/New_York', 'America/Los_Angeles'];

const FREQUENCY_PRESETS: Readonly<Record<CommsProactiveFrequency, CommsBudgetCaps>> = {
  off: { daily: 0, weekly: 0, minSpacingMs: 0 },
  light: { daily: 1, weekly: 3, minSpacingMs: DEFAULT_MIN_SPACING_MS },
  gentle: { daily: 2, weekly: 6, minSpacingMs: DEFAULT_MIN_SPACING_MS },
  normal: { daily: 3, weekly: 10, minSpacingMs: DEFAULT_MIN_SPACING_MS },
};

const TIER_PRESETS: Readonly<Record<string, CommsBudgetCaps>> = {
  free: { daily: 1, weekly: 4, minSpacingMs: DEFAULT_MIN_SPACING_MS },
  plus: { daily: 2, weekly: 6, minSpacingMs: DEFAULT_MIN_SPACING_MS },
  pro: { daily: 2, weekly: 6, minSpacingMs: DEFAULT_MIN_SPACING_MS },
  family: { daily: 3, weekly: 8, minSpacingMs: DEFAULT_MIN_SPACING_MS },
};

function nonNegInt(v: number | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
}

export function resolveCaps(prefs: CommsGovernorPrefs): CommsBudgetCaps {
  const tierKey = prefs.tier?.trim().toLowerCase();
  const base = prefs.proactiveFrequency
    ? FREQUENCY_PRESETS[prefs.proactiveFrequency]
    : ((tierKey ? TIER_PRESETS[tierKey] : undefined) ?? FREQUENCY_PRESETS.gentle);
  const minSpacingMs =
    typeof prefs.minSpacingMs === 'number' &&
    Number.isFinite(prefs.minSpacingMs) &&
    prefs.minSpacingMs >= 0
      ? prefs.minSpacingMs
      : base.minSpacingMs;
  return {
    daily: nonNegInt(prefs.maxPerDay, base.daily),
    weekly: nonNegInt(prefs.maxPerWeek, base.weekly),
    minSpacingMs,
  };
}

function isValidClock(hour: number, minute: number): boolean {
  return (
    Number.isInteger(hour) &&
    hour >= 0 &&
    hour <= 23 &&
    Number.isInteger(minute) &&
    minute >= 0 &&
    minute <= 59
  );
}

function windowHoldEnd(now: Date, zone: string, window: CommsQuietWindow): Date | null {
  if (!isValidClock(window.startHour, window.startMinute)) return null;
  if (!isValidClock(window.endHour, window.endMinute)) return null;
  const startMin = window.startHour * 60 + window.startMinute;
  const endMin = window.endHour * 60 + window.endMinute;
  if (startMin === endMin) return null;

  const local = wallTimeIn(now, zone);
  const nowMin = local.hour * 60 + local.minute;
  const wraps = startMin > endMin;
  const inWindow = wraps
    ? nowMin >= startMin || nowMin < endMin
    : nowMin >= startMin && nowMin < endMin;
  if (!inWindow) return null;

  const addDay = wraps && nowMin >= startMin ? 1 : 0;
  return zonedWallTimeToUtc(
    {
      year: local.year,
      month: local.month,
      day: local.day + addDay,
      hour: window.endHour,
      minute: window.endMinute,
    },
    zone
  );
}

function latestQuietEnd(
  now: Date,
  zone: string,
  windows: readonly CommsQuietWindow[]
): Date | null {
  let latest: Date | null = null;
  for (const w of windows) {
    const end = windowHoldEnd(now, zone, w);
    if (end && (!latest || end.getTime() > latest.getTime())) latest = end;
  }
  return latest;
}

export function checkQuietGate(
  now: Date,
  timeZone: string | undefined,
  prefs: CommsGovernorPrefs,
  channel: CommsChannel
): CommsDecision | null {
  const windows = prefs.quietWindows ?? [DEFAULT_QUIET_WINDOW];
  if (isValidTimeZone(timeZone)) {
    const end = latestQuietEnd(now, timeZone, windows);
    return end ? { action: 'hold', reason: 'quiet-hours', channel, holdUntil: end } : null;
  }
  if (!prefs.allowCoastFallback) {
    return { action: 'hold', reason: 'no-timezone', channel };
  }
  let latest: Date | null = null;
  for (const coast of FALLBACK_COAST_ZONES) {
    const end = latestQuietEnd(now, coast, windows);
    if (end && (!latest || end.getTime() > latest.getTime())) latest = end;
  }
  return latest ? { action: 'hold', reason: 'quiet-hours', channel, holdUntil: latest } : null;
}
