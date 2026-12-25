/**
 * Real HTTP adapters for wearable daily summaries (Oura v2, Whoop v1, Garmin Health API).
 *
 * Pure L3/HTTP module: zero Firestore imports and zero simulated/invented metrics.
 * Returns typed failure reasons on 401/403 or upstream errors so callers stay honest.
 *
 * @module services/wearable-integration/real-adapters
 */

export type LiveWearableProvider = 'oura' | 'whoop' | 'garmin';

interface WearableDailySummary {
  readonly provider: LiveWearableProvider;
  readonly date: string;
  readonly sleepHours: number | null;
  readonly sleepScore: number | null;
  readonly recoveryScore: number | null;
  readonly hrvMs: number | null;
  readonly restingHr: number | null;
  readonly steps: number | null;
  readonly activeCalories: number | null;
}

export type WearableFetchResult =
  | { readonly ok: true; readonly summary: WearableDailySummary }
  | {
      readonly ok: false;
      readonly reason: 'unauthorized' | 'http_error' | 'network_error';
      readonly status?: number;
    };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

async function fetchJson(
  url: string,
  accessToken: string,
  fetchImpl: FetchLike
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; reason: 'unauthorized' | 'http_error' | 'network_error'; status?: number }
> {
  try {
    const res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, reason: 'unauthorized', status: res.status };
    }
    if (!res.ok) return { ok: false, reason: 'http_error', status: res.status };
    const data = (await res.json()) as Record<string, unknown>;
    return { ok: true, data };
  } catch {
    return { ok: false, reason: 'network_error' };
  }
}

async function fetchOuraDaily(
  accessToken: string,
  dateIso: string,
  fetchImpl: FetchLike
): Promise<WearableFetchResult> {
  const qs = `start_date=${encodeURIComponent(dateIso)}&end_date=${encodeURIComponent(dateIso)}`;
  const [sleepRes, readyRes] = await Promise.all([
    fetchJson(
      `https://api.ouraring.com/v2/usercollection/daily_sleep?${qs}`,
      accessToken,
      fetchImpl
    ),
    fetchJson(
      `https://api.ouraring.com/v2/usercollection/daily_readiness?${qs}`,
      accessToken,
      fetchImpl
    ),
  ]);
  if (!sleepRes.ok) return sleepRes;
  const sleepRow = Array.isArray(sleepRes.data.data)
    ? (sleepRes.data.data[0] as Record<string, unknown> | undefined)
    : undefined;
  const readyRow =
    readyRes.ok && Array.isArray(readyRes.data.data)
      ? (readyRes.data.data[0] as Record<string, unknown> | undefined)
      : undefined;
  const contributors = (readyRow?.contributors ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    summary: {
      provider: 'oura',
      date: dateIso,
      sleepHours: null,
      sleepScore: numOrNull(sleepRow?.score),
      recoveryScore: numOrNull(readyRow?.score),
      hrvMs: numOrNull(contributors.hrv_balance),
      restingHr: numOrNull(contributors.resting_heart_rate),
      steps: null,
      activeCalories: null,
    },
  };
}

async function fetchWhoopDaily(
  accessToken: string,
  dateIso: string,
  fetchImpl: FetchLike
): Promise<WearableFetchResult> {
  const res = await fetchJson(
    'https://api.prod.whoop.com/developer/v1/recovery?limit=1',
    accessToken,
    fetchImpl
  );
  if (!res.ok) return res;
  const rec = Array.isArray(res.data.records)
    ? (res.data.records[0] as Record<string, unknown> | undefined)
    : undefined;
  const score = (rec?.score ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    summary: {
      provider: 'whoop',
      date: dateIso,
      sleepHours: null,
      sleepScore: null,
      recoveryScore: numOrNull(score.recovery_score),
      hrvMs: numOrNull(score.hrv_rmssd_milli),
      restingHr: numOrNull(score.resting_heart_rate),
      steps: null,
      activeCalories: null,
    },
  };
}

async function fetchGarminDaily(
  accessToken: string,
  dateIso: string,
  fetchImpl: FetchLike
): Promise<WearableFetchResult> {
  const startSec = Math.floor(Date.parse(`${dateIso}T00:00:00Z`) / 1000);
  const endSec = startSec + 86400;
  const res = await fetchJson(
    `https://apis.garmin.com/wellness-api/rest/dailies?uploadStartTimeInSeconds=${startSec}&uploadEndTimeInSeconds=${endSec}`,
    accessToken,
    fetchImpl
  );
  if (!res.ok) return res;
  const row = Array.isArray(res.data)
    ? (res.data[0] as Record<string, unknown> | undefined)
    : (res.data as Record<string, unknown>);
  const sleepSec = numOrNull(row?.sleepingSeconds);
  return {
    ok: true,
    summary: {
      provider: 'garmin',
      date: dateIso,
      sleepHours: sleepSec !== null ? Number((sleepSec / 3600).toFixed(2)) : null,
      sleepScore: null,
      recoveryScore: numOrNull(row?.bodyBatteryChargedValue),
      hrvMs: null,
      restingHr: numOrNull(row?.restingHeartRateInBeatsPerMinute),
      steps: numOrNull(row?.steps),
      activeCalories: numOrNull(row?.activeKilocalories),
    },
  };
}

export async function fetchWearableDailySummary(
  provider: LiveWearableProvider,
  accessToken: string,
  dateIso = new Date().toISOString().slice(0, 10),
  fetchImpl: FetchLike = fetch
): Promise<WearableFetchResult> {
  if (provider === 'oura') return fetchOuraDaily(accessToken, dateIso, fetchImpl);
  if (provider === 'whoop') return fetchWhoopDaily(accessToken, dateIso, fetchImpl);
  return fetchGarminDaily(accessToken, dateIso, fetchImpl);
}
