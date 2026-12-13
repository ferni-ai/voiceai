/**
 * Provider status feeds: which feeds the pipeline polls, and how each feed's payload maps to
 * operational / degraded / down / unknown. Payloads are recorded 2026-12-05 from the public
 * feeds (trimmed), or derived from a recording where noted; no test touches the network.
 * Everything goes through checkProviderStatuses, the one function production calls.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkProviderStatuses,
  describeProviderIssue,
  healthServices,
} from '../provider-status.js';

function feed(name: string): any {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(`./provider-status-feeds/${name}`, import.meta.url)), 'utf8')
  );
}

const respond = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

const QUIET = { status: { indicator: 'none' } };

/** Polls with `body(url)` answering every feed; returns what was asked and what came back. */
async function poll(
  body: (url: string) => unknown = () => QUIET,
  env: Record<string, string> = {}
) {
  const urls: string[] = [];
  const results = await checkProviderStatuses({
    env,
    fetchFn: (url) => {
      urls.push(url);
      return respond(body(url));
    },
  });
  const by = (provider: string) => results.find((r) => r.provider === provider)!;
  return { urls, results, by, providers: results.map((r) => r.provider) };
}

/** What the Cartesia Statuspage feed says, the other feeds quiet. */
async function cartesia(payload: unknown) {
  const { by } = await poll((url) => (url.includes('cartesia') ? payload : QUIET));
  return by('Cartesia');
}

/** What the Vertex feed says, given the incidents Google lists. */
async function vertex(incidents: unknown, env: Record<string, string> = {}) {
  const { by } = await poll((url) => (url.includes('google') ? incidents : QUIET), env);
  return by('Vertex AI (Gemini)');
}

const REGION = { id: 'us-central1', title: 'Iowa (us-central1)' };

/** The recorded 2026-02-27 incident that names Vertex Gemini API, made active in `places`. */
function activeVertexIncident(
  status: string,
  places: Array<{ id: string; title: string }> = [REGION]
) {
  const base = feed('google-incidents.json').find((i: any) => i.id === '41E5S3mkTGDfkZuJZH5k');
  const { end: _end, ...open } = base;
  return {
    ...open,
    currently_affected_locations: places,
    most_recent_update: { ...base.most_recent_update, status },
  };
}

describe('which providers the pipeline polls', () => {
  it('default Cartesia cascade is LiveKit + Cartesia + Vertex, no Deepgram, no OpenAI', async () => {
    const { providers, urls } = await poll();
    expect(providers).toEqual(['LiveKit', 'Cartesia', 'Vertex AI (Gemini)']);
    expect(urls.sort()).toEqual([
      'https://status.cartesia.ai/api/v2/summary.json',
      'https://status.cloud.google.com/incidents.json',
      'https://status.livekit.io/api/v2/summary.json',
    ]);
  });

  it('OpenAI is polled only when the OpenAI realtime pipeline is configured', async () => {
    const openai = await poll(undefined, { VOICE_PIPELINE: 'openai-realtime' });
    expect(openai.providers).toEqual(['LiveKit', 'OpenAI', 'Cartesia']);
    for (const pipeline of ['gemini-live', 'gemini-native-audio', 'cartesia-cascade', 'other']) {
      const { providers } = await poll(undefined, { VOICE_PIPELINE: pipeline });
      expect(providers).not.toContain('OpenAI');
    }
  });

  it('every pipeline polls LiveKit over HTTPS and none polls Deepgram', async () => {
    for (const pipeline of [
      'cartesia-cascade',
      'gemini-native-audio',
      'gemini-live',
      'openai-realtime',
    ]) {
      const { urls, providers } = await poll(undefined, { VOICE_PIPELINE: pipeline });
      expect(providers).toContain('LiveKit');
      for (const url of urls) {
        expect(url).toMatch(/^https:\/\//);
        expect(url).not.toMatch(/deepgram/i);
      }
    }
  });

  it('the Gemini pipelines poll Vertex and Cartesia (gemini-live speaks through Cartesia TTS)', async () => {
    for (const pipeline of ['gemini-live', 'gemini-native-audio']) {
      const { providers } = await poll(undefined, { VOICE_PIPELINE: pipeline });
      expect(providers, pipeline).toEqual(['LiveKit', 'Vertex AI (Gemini)', 'Cartesia']);
    }
  });

  it('every pipeline polls Cartesia: the text-only ones speak through its TTS', async () => {
    for (const pipeline of [
      'cartesia-cascade',
      'gemini-native-audio',
      'gemini-live',
      'openai-realtime',
    ]) {
      const { providers } = await poll(undefined, { VOICE_PIPELINE: pipeline });
      expect(providers, pipeline).toContain('Cartesia');
    }
  });
});

describe('Statuspage summary (LiveKit, Cartesia, OpenAI)', () => {
  const recorded = feed('cartesia-summary.json');

  it('recorded Cartesia summary reads operational with no components listed', async () => {
    const result = await cartesia(recorded);
    expect([result.status, result.components]).toEqual(['operational', []]);
  });

  it.each([
    ['none', 'operational'],
    ['minor', 'degraded'],
    ['major', 'down'],
    ['critical', 'down'],
    ['maintenance', 'unknown'],
    ['bogus', 'unknown'],
    ['constructor', 'unknown'],
    [undefined, 'unknown'],
  ])('indicator %s maps to %s', async (indicator, expected) => {
    const result = await cartesia({ ...recorded, status: { ...recorded.status, indicator } });
    expect(result.status).toBe(expected);
  });

  it('names the components that are not operational (derived: two down, one under maintenance)', async () => {
    const result = await cartesia({
      ...recorded,
      status: { description: 'Partial System Outage', indicator: 'major' },
      components: recorded.components.map((c: any) =>
        c.name === 'Speech to Text (US)' || c.name === 'Text to Speech (US)'
          ? { ...c, status: 'partial_outage' }
          : c.name === 'Playground'
            ? { ...c, status: 'under_maintenance' }
            : c
      ),
    });
    expect([result.status, result.components]).toEqual([
      'down',
      ['Text to Speech (US)', 'Speech to Text (US)'],
    ]);
    expect(describeProviderIssue(result)).toBe(
      'Cartesia (down: Text to Speech (US), Speech to Text (US))'
    );
  });

  it('indicator none with a degraded speech component reads degraded and names it', async () => {
    const component = (name: string, status: string) => ({
      ...recorded,
      components: recorded.components.map((c: any) => (c.name === name ? { ...c, status } : c)),
    });
    const stt = await cartesia(component('Speech to Text (US)', 'degraded_performance'));
    expect([stt.status, stt.components]).toEqual(['degraded', ['Speech to Text (US)']]);
    const tts = await cartesia(component('Text to Speech (EU)', 'major_outage'));
    expect([tts.status, tts.components]).toEqual(['down', ['Text to Speech (EU)']]);
    expect(describeProviderIssue(stt)).toBe('Cartesia (degraded: Speech to Text (US))');
    const planned = await cartesia(component('Speech to Text (EU)', 'under_maintenance'));
    expect([planned.status, planned.components]).toEqual(['operational', []]);
    const partial = await cartesia(component('Speech to Text (APAC)', 'partial_outage'));
    expect([partial.status, partial.components]).toEqual(['degraded', ['Speech to Text (APAC)']]);
  });

  it('a degraded component we do not use does not move Cartesia, and says nothing', async () => {
    const result = await cartesia({
      ...recorded,
      components: recorded.components.map((c: any) =>
        c.name === 'Playground' ? { ...c, status: 'degraded_performance' } : c
      ),
    });
    expect([result.status, result.components]).toEqual(['operational', []]);
  });

  it('overall minor with only a component we do not use degraded reads degraded and names nothing', async () => {
    const result = await cartesia({
      ...recorded,
      status: { description: 'Minor Service Outage', indicator: 'minor' },
      components: recorded.components.map((c: any) =>
        c.name === 'Playground' || c.name === 'Voice Cloning'
          ? { ...c, status: 'degraded_performance' }
          : c
      ),
    });
    expect([result.status, result.components]).toEqual(['degraded', []]);
    expect(describeProviderIssue(result)).toBe('Cartesia (degraded)');
  });

  it('overall minor names only the speech components, not an unused one degraded beside them', async () => {
    const result = await cartesia({
      ...recorded,
      status: { description: 'Minor Service Outage', indicator: 'minor' },
      components: recorded.components.map((c: any) =>
        c.name === 'Playground' || c.name === 'Speech to Text (US)'
          ? { ...c, status: 'degraded_performance' }
          : c
      ),
    });
    expect(describeProviderIssue(result)).toBe('Cartesia (degraded: Speech to Text (US))');
  });

  it('LiveKit has no component filter, so it names its degraded components', async () => {
    const page = {
      status: { indicator: 'minor' },
      components: [
        { name: 'Japan - Egress', status: 'partial_outage' },
        { name: 'Agents', status: 'operational' },
      ],
    };
    const { by } = await poll((url) => (url.includes('livekit') ? page : QUIET));
    expect(describeProviderIssue(by('LiveKit'))).toBe('LiveKit (degraded: Japan - Egress)');
  });

  it('LiveKit and OpenAI still follow the overall indicator, not their components', async () => {
    const page = {
      status: { indicator: 'none' },
      components: [{ name: 'Japan - Egress', status: 'major_outage' }],
    };
    const { by } = await poll(() => page, { VOICE_PIPELINE: 'openai-realtime' });
    expect([by('LiveKit').status, by('OpenAI').status]).toEqual(['operational', 'operational']);
  });

  it('a payload that is not a Statuspage object is unknown', async () => {
    for (const bad of [null, 'ok', 42, [], {}]) {
      expect((await cartesia(bad)).status).toBe('unknown');
    }
  });
});

describe('Google Cloud incidents.json (Vertex Gemini API)', () => {
  it('recorded feed has no active incident, so Vertex reads operational', async () => {
    const result = await vertex(feed('google-incidents.json'));
    expect([result.status, result.components]).toEqual(['operational', []]);
  });

  it.each([
    ['SERVICE_DISRUPTION', 'degraded'],
    ['SERVICE_OUTAGE', 'down'],
    ['SERVICE_INFORMATION', 'operational'],
    ['AVAILABLE', 'operational'],
    ['SOMETHING_NEW', 'unknown'],
  ])('an active incident whose latest update is %s reads %s', async (update, expected) => {
    const result = await vertex([activeVertexIncident(update)]);
    expect(result.status).toBe(expected);
    expect(result.components).toEqual(
      expected === 'operational' ? [] : ['Gemini on Agent Platform']
    );
  });

  it('an incident with an end time is over, whatever its last update said', async () => {
    const over = { ...activeVertexIncident('SERVICE_OUTAGE'), end: '2026-02-27T14:35:00+00:00' };
    expect((await vertex([over])).status).toBe('operational');
  });

  it('ignores an active incident that names other products only', async () => {
    const storage = feed('google-incidents.json').find((i: any) => i.id === 'mSFVt6PiP557bjRyYsut');
    const { end: _end, ...open } = storage;
    const active = {
      ...open,
      most_recent_update: { ...storage.most_recent_update, status: 'SERVICE_OUTAGE' },
    };
    expect((await vertex([active])).status).toBe('operational');
  });

  it('counts a global incident and one with no location, ignores another region', async () => {
    const london = [{ id: 'europe-west2', title: 'London (europe-west2)' }];
    const at = async (places: Array<{ id: string; title: string }>, env = {}) =>
      (await vertex([activeVertexIncident('SERVICE_DISRUPTION', places)], env)).status;
    expect(await at([{ id: 'global', title: 'Global' }])).toBe('degraded');
    expect(await at([])).toBe('degraded');
    expect(await at(london)).toBe('operational');
    expect(await at(london, { GOOGLE_CLOUD_LOCATION: 'europe-west2' })).toBe('degraded');
  });

  it('the worst active incident wins', async () => {
    const result = await vertex([
      activeVertexIncident('SERVICE_DISRUPTION'),
      activeVertexIncident('SERVICE_OUTAGE'),
    ]);
    expect([result.status, result.components]).toEqual(['down', ['Gemini on Agent Platform']]);
  });

  it('an empty list, or one with no valid incident, is unknown: the real feed lists history', async () => {
    for (const broken of [[], [null, 3, 'x', {}]]) {
      expect((await vertex(broken)).status).toBe('unknown');
    }
  });

  it('a payload that is not an incident list is unknown, and junk entries are skipped', async () => {
    for (const bad of [null, {}, 'ok', 7]) {
      expect((await vertex(bad)).status).toBe('unknown');
    }
    const recorded = feed('google-incidents.json');
    expect((await vertex([null, ...recorded, 3, 'x', {}])).status).toBe('operational');
  });
});

describe('a feed that cannot be read', () => {
  it('errors, times out or returns junk as unknown, never a thrown error', async () => {
    const failures = [
      () => respond({}, false),
      () => Promise.reject(new Error('network down')),
      () =>
        Promise.resolve({
          ok: true,
          json: () => Promise.reject(new SyntaxError('bad')),
        } as Response),
    ];
    for (const fetchFn of failures) {
      const results = await checkProviderStatuses({ env: {}, fetchFn });
      expect(results.map((r) => r.status)).toEqual(['unknown', 'unknown', 'unknown']);
    }
  });
});

describe('health monitors derived from the pipeline', () => {
  it.each([
    ['cartesia-cascade', ['livekit', 'cartesia', 'gemini']],
    ['gemini-native-audio', ['livekit', 'gemini', 'cartesia']],
    ['gemini-live', ['livekit', 'gemini', 'cartesia']],
    ['openai-realtime', ['livekit', 'openai', 'cartesia']],
    [undefined, ['livekit', 'cartesia', 'gemini']],
  ])('pipeline %s is probed through %j', (pipeline, expected) => {
    expect(healthServices({ VOICE_PIPELINE: pipeline })).toEqual(expected);
  });

  it('every pipeline probes Cartesia: the text-only ones speak through its TTS', () => {
    for (const pipeline of [
      'cartesia-cascade',
      'gemini-native-audio',
      'gemini-live',
      'openai-realtime',
    ]) {
      expect(healthServices({ VOICE_PIPELINE: pipeline }), pipeline).toContain('cartesia');
    }
  });

  it('no pipeline probes Deepgram', () => {
    for (const pipeline of [
      'cartesia-cascade',
      'gemini-native-audio',
      'gemini-live',
      'openai-realtime',
    ]) {
      expect(healthServices({ VOICE_PIPELINE: pipeline })).not.toContain('deepgram');
    }
  });
});

describe('why a feed reads unknown', () => {
  type FetchFn = NonNullable<NonNullable<Parameters<typeof checkProviderStatuses>[0]>['fetchFn']>;
  const reasons = async (fetchFn: FetchFn) =>
    (await checkProviderStatuses({ env: {}, fetchFn })).map((r) => [r.status, r.reason]);

  it('an HTTP error says which status', async () => {
    const answer = () => Promise.resolve({ ok: false, status: 503 } as Response);
    expect(await reasons(answer)).toEqual(Array(3).fill(['unknown', 'HTTP 503']));
  });

  it('a feed that cannot be fetched says what failed, without the url', async () => {
    const answer = () => Promise.reject(new TypeError('fetch failed: https://x.test/secret'));
    expect(await reasons(answer)).toEqual(Array(3).fill(['unknown', 'TypeError']));
  });

  it('a body that is not JSON says so', async () => {
    const answer = () =>
      Promise.resolve({
        ok: true,
        json: () => Promise.reject(new SyntaxError('Unexpected token <')),
      } as Response);
    expect(await reasons(answer)).toEqual(Array(3).fill(['unknown', 'SyntaxError']));
  });

  it('a readable feed with an unexpected shape says so, and a known status carries no reason', async () => {
    const { results } = await poll((url) => (url.includes('google') ? [] : QUIET));
    const byProvider = Object.fromEntries(results.map((r) => [r.provider, [r.status, r.reason]]));
    expect(byProvider).toEqual({
      LiveKit: ['operational', undefined],
      Cartesia: ['operational', undefined],
      'Vertex AI (Gemini)': ['unknown', 'unexpected feed shape'],
    });
  });
});
