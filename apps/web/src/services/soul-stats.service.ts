/**
 * Soul Stats Service
 *
 * Counts how often each avatar moment plays in this browser, and sends the
 * counts to POST /api/soul-stats so the admin panel can show what people's
 * avatars did in the last 24 h (#4069). Each is counted where it plays, after
 * whatever could refuse it (reduced motion, the crisis hold, a covered avatar):
 * - Micro-expressions: subliminal 40-150 ms emotional flashes
 * - Protective modes: avatar scales up, draws closer during distress
 * - Comfort pulses: warm pulsing glow during self-soothing
 * - Memory sparks: golden flash acknowledging emotional peaks
 * - Warmth blooms, growth celebrations and cameo arrivals
 * - Crisis holds: counted when a hold starts, not while it is held
 * - Name lifts, by kind: brighten, attentive, comfort
 *
 * Counts only, kept in memory: never the trigger, a session id, the uid or any
 * text, and nothing in localStorage. Sent for a signed-in person at most once a
 * minute, and when the page is hidden. A 404 (SOUL_STATS off on the server), 400
 * or 413 stops this page sending for the rest of its life.
 *
 * @module SoulStatsService
 */

import { isAvatarLab } from '../utils/avatar-lab-path.js';
import { createLogger } from '../utils/logger.js';
import { getAuthToken } from './firebase-auth.service.js';

const log = createLogger('SoulStatsService');

/** The same keys, in the same order, as the server's SOUL_COUNT_KEYS (src/api/soul-stats/). */
export const SOUL_COUNT_KEYS = [
  'micro_expression',
  'protective_mode',
  'comfort_pulse',
  'memory_spark',
  'warmth_bloom',
  'celebrate_growth',
  'cameo_arrival',
  'crisis_hold',
  'name_lift_brighten',
  'name_lift_attentive',
  'name_lift_comfort',
] as const;
export type SoulCountKey = (typeof SOUL_COUNT_KEYS)[number];
export type SoulCounts = Record<SoulCountKey, number>;

const SOUL_STATS_URL = '/api/soul-stats';
const SEND_EVERY_MS = 60_000;
/** The server refuses a count above this, so one send never carries more. */
const MAX_COUNT = 500;
/** Off on the server (404), or a body it will never take (400, 413): stop for this page. */
const STOP_STATUSES = new Set([400, 404, 413]);

const noCounts = (): SoulCounts =>
  Object.fromEntries(SOUL_COUNT_KEYS.map((k) => [k, 0])) as SoulCounts;

export const SOUL_STATS_STORAGE_KEY = 'ferni:flag:soul-stats';

/** Opt-in gate: SOUL_STATS is off in prod unless explicitly enabled via localStorage flag. */
export function isSoulStatsEnabled(): boolean {
  try {
    return localStorage.getItem(SOUL_STATS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export interface SoulStatsDeps {
  /** The signed-in person's ID token, or null when nobody is signed in. */
  getToken: () => Promise<string | null>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  setTimer: (send: () => void, ms: number) => void;
  /** Calls `send` whenever the page is hidden or unloaded. */
  onPageHide: (send: () => void) => void;
  /** Optional opt-in check; defaults to enabled when omitted in custom test deps. */
  isEnabled?: () => boolean;
}

function onPageHide(send: () => void): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.addEventListener('pagehide', send);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') send();
  });
}

const browserDeps: SoulStatsDeps = {
  getToken: () => getAuthToken(),
  fetch: (url, init) => fetch(url, init),
  setTimer: (send, ms) => void setTimeout(send, ms),
  onPageHide,
  isEnabled: isSoulStatsEnabled,
};

export class SoulStatsService {
  private pending = noCounts();
  private timerSet = false;
  private listening = false;
  private stopped = false;

  constructor(private readonly deps: SoulStatsDeps = browserDeps) {}

  recordMicroExpression(): void {
    this.add('micro_expression');
  }

  recordProtectiveMode(): void {
    this.add('protective_mode');
  }

  recordComfortPulse(): void {
    this.add('comfort_pulse');
  }

  recordMemorySpark(): void {
    this.add('memory_spark');
  }

  recordWarmthBloom(): void {
    this.add('warmth_bloom');
  }

  recordCelebrateGrowth(): void {
    this.add('celebrate_growth');
  }

  recordCameoArrival(): void {
    this.add('cameo_arrival');
  }

  /** Once per hold, when it starts. */
  recordCrisisHold(): void {
    this.add('crisis_hold');
  }

  recordNameLift(effect: 'brighten' | 'attentive' | 'comfort'): void {
    this.add(`name_lift_${effect}`);
  }

  /** Sends what is pending: nothing when disabled, every count is 0, nobody is signed in, or once stopped. */
  async send(): Promise<void> {
    if (
      this.stopped ||
      !this.isEnabled() ||
      SOUL_COUNT_KEYS.every((k) => this.pending[k] === 0)
    ) {
      return;
    }
    // Taken before any await, so a timer send and a page-hide send never carry the same counts
    const counts = this.pending;
    this.pending = noCounts();
    const token = await this.deps.getToken().catch(() => null);
    if (!token) return this.keep(counts, false); // signed out: hold them, no retry timer
    try {
      const response = await this.deps.fetch(SOUL_STATS_URL, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ counts }),
      });
      if (STOP_STATUSES.has(response.status)) {
        this.stopped = true;
        const why = { status: response.status };
        // 404 is SOUL_STATS off, as expected; a 400 or 413 means this page and the server disagree
        if (response.status === 404) {
          log.debug('Soul stats off; not sending again on this page', why);
        } else {
          log.warn('Soul stats refused; not sending again on this page', why);
        }
      } else if (!response.ok) {
        log.warn('Soul stats not stored; keeping them for the next send', {
          status: response.status,
        });
        this.keep(counts);
      }
    } catch (err) {
      log.warn('Could not send soul stats; keeping them for the next send', err);
      this.keep(counts);
    }
  }

  /** Every record call ends here, and never throws: a count must not stop a moment or a crisis hold. */
  private add(key: SoulCountKey): void {
    try {
      this.count(key);
    } catch (error) {
      log.warn('Soul stat not counted', { key, error: String(error) });
    }
  }

  private isEnabled(): boolean {
    return this.deps.isEnabled ? this.deps.isEnabled() : true;
  }

  private count(key: SoulCountKey): void {
    // The admin avatar lab plays the avatar for an admin, not for a person: it counts nothing
    if (this.stopped || !this.isEnabled() || isAvatarLab()) return;
    this.pending[key] = Math.min(MAX_COUNT, this.pending[key] + 1);
    if (!this.listening) {
      this.listening = true;
      this.deps.onPageHide(() => void this.send());
    }
    this.schedule();
  }

  /** Puts counts that were not stored back, so the next send carries them. */
  private keep(counts: SoulCounts, retry = true): void {
    for (const k of SOUL_COUNT_KEYS) {
      this.pending[k] = Math.min(MAX_COUNT, this.pending[k] + counts[k]);
    }
    if (retry) this.schedule();
  }

  private schedule(): void {
    if (this.timerSet) return;
    this.timerSet = true;
    this.deps.setTimer(() => {
      this.timerSet = false;
      void this.send();
    }, SEND_EVERY_MS);
  }
}

export const soulStatsService = new SoulStatsService();
