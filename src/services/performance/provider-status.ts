/**
 * Provider status feeds for the ops orchestrator.
 *
 * Which feeds get polled comes from the configured voice pipeline
 * (`voicePipeline()`), so the check can't drift away from what calls use. The default
 * Cartesia cascade is LiveKit + Cartesia (STT and TTS) + Gemini on Vertex; OpenAI is
 * polled only when the OpenAI realtime pipeline is configured. Observability only.
 *
 * Two feed formats:
 * - Statuspage v2 summary (LiveKit, Cartesia, OpenAI): `status.indicator` plus `components`.
 * - Google Cloud (`incidents.json`): a list of incidents, not Statuspage. An incident with no
 *   `end` is active; it counts when it names a watched product and our region (or none, or
 *   global).
 *
 * @module services/performance/provider-status
 */

import { voicePipeline, type ModelProviderIdSync } from '../../config/model-provider-config.js';

type ProviderId = 'livekit' | 'cartesia' | 'vertex' | 'openai';
type ProviderState = 'operational' | 'degraded' | 'down' | 'unknown';

interface ProviderStatus {
  provider: string;
  status: ProviderState;
  /** Components (Statuspage) or products (Google Cloud) that are not operational. */
  components: string[];
  checkedAt: Date;
}

type Feed =
  | { kind: 'statuspage'; label: string; url: string; relevant?: RegExp }
  | { kind: 'google-cloud'; label: string; url: string; productIds: readonly string[] };

const PROVIDER_FEEDS: Record<ProviderId, Feed> = {
  livekit: {
    kind: 'statuspage',
    label: 'LiveKit',
    url: 'https://status.livekit.io/api/v2/summary.json',
  },
  cartesia: {
    kind: 'statuspage',
    label: 'Cartesia',
    url: 'https://status.cartesia.ai/api/v2/summary.json',
    // Cartesia's page reports "none" while one product is degraded: follow the speech components.
    relevant: /speech to text|text to speech|\bapi\b/i,
  },
  openai: {
    kind: 'statuspage',
    label: 'OpenAI',
    url: 'https://status.openai.com/api/v2/summary.json',
  },
  vertex: {
    kind: 'google-cloud',
    label: 'Vertex AI (Gemini)',
    url: 'https://status.cloud.google.com/incidents.json',
    // Product ids are stable; titles get renamed ("Vertex Gemini API" now shows as "Gemini on Agent Platform").
    productIds: ['Z0FZJAMvEB4j3NbCJs6B'],
  },
};

/** Providers each pipeline depends on. A new pipeline must be listed here to compile. */
const PIPELINE_PROVIDERS = {
  'cartesia-cascade': ['livekit', 'cartesia', 'vertex'],
  'gemini-native-audio': ['livekit', 'vertex', 'cartesia'],
  'gemini-live': ['livekit', 'vertex'],
  'openai-realtime': ['livekit', 'openai'],
} as const satisfies Record<ModelProviderIdSync, readonly ProviderId[]>;

type Env = Readonly<Record<string, string | undefined>>;

function configuredProviders(env: Env = process.env): readonly ProviderId[] {
  return PIPELINE_PROVIDERS[voicePipeline(env)];
}

interface Parsed {
  status: ProviderState;
  components: string[];
}

const UNKNOWN: Parsed = { status: 'unknown', components: [] };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function statuspageState(indicator: unknown): ProviderState {
  switch (indicator) {
    case 'none':
      return 'operational';
    case 'minor':
      return 'degraded';
    case 'major':
    case 'critical':
      return 'down';
    default:
      return 'unknown';
  }
}

const RANK: Record<ProviderState, number> = { operational: 0, unknown: 1, degraded: 2, down: 3 };

function componentState(status: unknown): ProviderState {
  switch (status) {
    case 'operational':
    case 'under_maintenance':
      return 'operational';
    case 'degraded_performance':
    case 'partial_outage':
      return 'degraded';
    case 'major_outage':
      return 'down';
    default:
      return 'unknown';
  }
}

/**
 * The overall indicator, raised to the worst component we depend on when the feed names them
 * (`relevant`): a page can say "none" while the speech API is degraded.
 */
function parseStatuspage(payload: unknown, relevant?: RegExp): Parsed {
  const body = record(payload);
  if (!body) return UNKNOWN;
  const listed = (Array.isArray(body.components) ? body.components : []).flatMap((c) => {
    const item = record(c);
    return item && typeof item.name === 'string'
      ? [{ name: item.name.trim(), state: componentState(item.status) }]
      : [];
  });
  const notOperational = listed.filter((c) => c.state !== 'operational');
  const ours = relevant ? notOperational.filter((c) => relevant.test(c.name)) : notOperational;
  let status = statuspageState(record(body.status)?.indicator);
  if (relevant) for (const c of ours) if (RANK[c.state] > RANK[status]) status = c.state;
  const named = ours.length > 0 || status === 'operational' ? ours : notOperational;
  return { status, components: named.map((c) => c.name) };
}

function googleState(status: unknown): ProviderState {
  switch (status) {
    case 'SERVICE_OUTAGE':
      return 'down';
    case 'SERVICE_DISRUPTION':
      return 'degraded';
    case 'SERVICE_INFORMATION':
    case 'AVAILABLE':
      return 'operational';
    default:
      return 'unknown';
  }
}

function names(list: unknown): Array<{ id: string; title: string }> {
  return (Array.isArray(list) ? list : []).flatMap((x) => {
    const item = record(x);
    if (!item || typeof item.id !== 'string') return [];
    const title = item.current_title ?? item.title;
    return [{ id: item.id, title: typeof title === 'string' ? title.trim() : item.id }];
  });
}

function parseGoogleCloudIncidents(
  payload: unknown,
  productIds: readonly string[],
  region: string
): Parsed {
  // The real feed carries months of past incidents, so a list with none is broken or cut off.
  if (!Array.isArray(payload) || !payload.some((e) => typeof record(e)?.id === 'string')) {
    return UNKNOWN;
  }
  let status: ProviderState = 'operational';
  const components = new Set<string>();
  for (const entry of payload) {
    const incident = record(entry);
    if (!incident || incident.end) continue;
    const products = names(incident.affected_products).filter((p) => productIds.includes(p.id));
    const places = names(incident.currently_affected_locations);
    const ours =
      places.length === 0 || places.some((p) => p.id === region || /^global$/i.test(p.id));
    if (products.length === 0 || !ours) continue;
    const state = googleState(
      record(incident.most_recent_update)?.status ?? incident.status_impact
    );
    if (state === 'operational') continue;
    if (RANK[state] > RANK[status]) status = state;
    products.forEach((p) => components.add(p.title));
  }
  return { status, components: [...components] };
}

interface CheckOptions {
  env?: Env;
  fetchFn?: (url: string, init: { signal: AbortSignal }) => Promise<Response>;
  timeoutMs?: number;
}

async function checkOne(id: ProviderId, options: CheckOptions): Promise<ProviderStatus> {
  const feed = PROVIDER_FEEDS[id];
  const env = options.env ?? process.env;
  const fetchFn = options.fetchFn ?? ((url, init) => fetch(url, init));
  let parsed = UNKNOWN;
  try {
    const response = await fetchFn(feed.url, {
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });
    if (response.ok) {
      const body: unknown = await response.json();
      parsed =
        feed.kind === 'statuspage'
          ? parseStatuspage(body, feed.relevant)
          : parseGoogleCloudIncidents(
              body,
              feed.productIds,
              env.GOOGLE_CLOUD_LOCATION || 'us-central1'
            );
    }
  } catch {
    // Unreachable or unreadable feed: report unknown, never throw into the orchestrator.
  }
  return { provider: feed.label, ...parsed, checkedAt: new Date() };
}

/** Polls the feed of every provider the configured pipeline uses. */
export function checkProviderStatuses(options: CheckOptions = {}): Promise<ProviderStatus[]> {
  return Promise.all(configuredProviders(options.env).map((id) => checkOne(id, options)));
}

/** "Cartesia (degraded: Speech to Text (US), Text to Speech (US))": provider, state, components. */
export function describeProviderIssue(s: ProviderStatus): string {
  return s.components.length > 0
    ? `${s.provider} (${s.status}: ${s.components.join(', ')})`
    : `${s.provider} (${s.status})`;
}
