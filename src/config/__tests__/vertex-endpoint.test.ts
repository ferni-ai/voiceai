/**
 * Vertex hosts per location (config/vertex-endpoint.ts), and a source scan that
 * every Vertex client in src/ takes its host from there.
 *
 * `us` is the multi-region that keeps caller data's ML processing in the US; its
 * host is aiplatform.us.rep.googleapis.com, not `us-aiplatform.googleapis.com`,
 * which @google/genai 1.34 builds when left to itself.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { describe, expect, it } from 'vitest';
import {
  geminiEmbeddingLocation,
  geminiLocation,
  isVertexHost,
  vertexBaseUrl,
  vertexGenAIOptions,
  vertexHost,
} from '../vertex-endpoint.js';
import { vertexProject } from '../vertex-flag.js';
import { buildCascadeLLMOptions } from '../../agents/model-provider/cartesia-cascade.js';
import { buildNativeAudioModelOptions } from '../../agents/model-provider/gemini-native-audio.js';
import { allowOutbound } from '../../tests/outbound-guard.js';

allowOutbound(
  'builds real @google/genai clients to read the host they would send to; sends nothing'
);

describe('vertexHost', () => {
  it('maps global, the multi-regions and a region to their hosts', () => {
    expect(vertexHost('global')).toBe('aiplatform.googleapis.com');
    expect(vertexHost('us')).toBe('aiplatform.us.rep.googleapis.com');
    expect(vertexHost('eu')).toBe('aiplatform.eu.rep.googleapis.com');
    expect(vertexHost('us-central1')).toBe('us-central1-aiplatform.googleapis.com');
    expect(vertexBaseUrl('us')).toBe('https://aiplatform.us.rep.googleapis.com/');
  });

  it('recognises every host it returns, and nothing else', () => {
    for (const loc of ['global', 'us', 'eu', 'us-central1', 'us-east4']) {
      expect(isVertexHost(vertexHost(loc))).toBe(true);
    }
    expect(isVertexHost('aiplatform.evil.rep.googleapis.com')).toBe(false);
    expect(isVertexHost('generativelanguage.googleapis.com')).toBe(false);
    expect(isVertexHost('aiplatform.googleapis.com.evil.example')).toBe(false);
  });
});

describe('locations', () => {
  it('GEMINI_LOCATION defaults to global and flips to us', () => {
    expect(geminiLocation({})).toBe('global');
    expect(geminiLocation({ GEMINI_LOCATION: 'us' })).toBe('us');
  });

  it('embeddings follow GEMINI_LOCATION unless GEMINI_EMBEDDING_LOCATION is set', () => {
    expect(geminiEmbeddingLocation({})).toBe('global');
    expect(geminiEmbeddingLocation({ GEMINI_LOCATION: 'us-east5' })).toBe('us-east5');
    expect(
      geminiEmbeddingLocation({ GEMINI_LOCATION: 'us', GEMINI_EMBEDDING_LOCATION: 'us-east5' })
    ).toBe('us-east5');
  });

  it('GEMINI_LOCATION=us defaults embeddings to us-central1, never us or global', () => {
    // gemini-embedding-001 404s on the us multi-region (2026-11-01).
    expect(geminiEmbeddingLocation({ GEMINI_LOCATION: 'us' })).toBe('us-central1');
    expect(geminiEmbeddingLocation({ GEMINI_LOCATION: 'us', GEMINI_EMBEDDING_LOCATION: '' })).toBe(
      'us-central1'
    );
  });

  it('the cascade LLM follows GEMINI_LOCATION; CASCADE_LLM_LOCATION still wins', () => {
    expect(buildCascadeLLMOptions({}).location).toBe('global');
    expect(buildCascadeLLMOptions({ GEMINI_LOCATION: 'us' }).location).toBe('us');
    expect(
      buildCascadeLLMOptions({ GEMINI_LOCATION: 'us', CASCADE_LLM_LOCATION: 'us-central1' })
        .location
    ).toBe('us-central1');
  });
});

describe('vertexProject', () => {
  it('sends Vertex to VERTEX_PROJECT when set, else GOOGLE_CLOUD_PROJECT', () => {
    expect(vertexProject({ VERTEX_PROJECT: ' ferni-evals ', GOOGLE_CLOUD_PROJECT: 'p' })).toBe('ferni-evals'); // prettier-ignore
    expect(vertexProject({ VERTEX_PROJECT: '  ', GOOGLE_CLOUD_PROJECT: 'p' })).toBe('p');
    expect(vertexProject({ GOOGLE_CLOUD_PROJECT: 'p' })).toBe('p');
    expect(vertexProject({})).toBeUndefined();
  });

  it('the cascade and the Live models follow it; NATIVE_AUDIO_PROJECT still wins', () => {
    const env = { VERTEX_PROJECT: 'ferni-evals', GOOGLE_CLOUD_PROJECT: 'p' };
    expect(buildCascadeLLMOptions(env).project).toBe('ferni-evals');
    expect(buildCascadeLLMOptions({ GOOGLE_CLOUD_PROJECT: 'p' }).project).toBe('p');
    expect(buildNativeAudioModelOptions(env, '').project).toBe('ferni-evals');
    expect(buildNativeAudioModelOptions({ GOOGLE_CLOUD_PROJECT: 'p' }, '').project).toBe('p');
    expect(buildNativeAudioModelOptions({ ...env, NATIVE_AUDIO_PROJECT: 'n' }, '').project).toBe('n'); // prettier-ignore
  });
});

describe('@google/genai client host', () => {
  /** The base URL the SDK will send to (internal, but it is the thing under test). */
  const baseUrl = (ai: GoogleGenAI): string =>
    (ai as unknown as { apiClient: { getBaseUrl: () => string } }).apiClient.getBaseUrl();

  it('a client built from vertexGenAIOptions("us") sends to the multi-region host', () => {
    expect(baseUrl(new GoogleGenAI(vertexGenAIOptions('proj', 'us')))).toBe(
      'https://aiplatform.us.rep.googleapis.com/'
    );
    expect(baseUrl(new GoogleGenAI(vertexGenAIOptions('proj', 'global')))).toBe(
      'https://aiplatform.googleapis.com/'
    );
  });

  it('the SDK alone now derives the same host, so the pin is belt and braces', () => {
    const bare = baseUrl(new GoogleGenAI({ vertexai: true, project: 'proj', location: 'us' }));
    // @google/genai 3.x maps the `us`/`eu` multi-regions to the rep host itself (1.34
    // built `us-aiplatform`). If an upgrade drifts from this, the pin above still holds.
    expect(bare).toBe('https://aiplatform.us.rep.googleapis.com/');
  });
});

// ---------------------------------------------------------------------------
// Source scan: no Vertex client or Developer API caller bypasses the rules.
// ---------------------------------------------------------------------------

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SRC = join(ROOT, 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' ? [] : sourceFiles(path);
    }
    return /\.(ts|mts|js|mjs)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

/** Code only: comment lines quote SDK examples. */
function code(path: string): string {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
    .join('\n');
}

const files = sourceFiles(SRC)
  .map((p) => ({ rel: relative(ROOT, p), text: code(p) }))
  .filter((f) => !f.rel.startsWith('src/tests/')); // e2e/eval harnesses, not the app

const VERTEX_CLIENT =
  /vertexai\s*[:=]\s*true|new GoogleGenAI\((?!\s*\{\s*apiKey)|aiplatform\.|new VertexAI\(/;

/** Eval scripts that build their own Vertex clients; the sealed eval sets are skipped unread. */
const SEALED = /(^|\/)(crisis-eval|voice-eval)(\/|$)|fixtures|heldout|held-out|blind|sealed|corpus/;
function scriptSources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (SEALED.test(relative(ROOT, path))) return [];
    if (statSync(path).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' ? [] : scriptSources(path);
    }
    return /\.(ts|mts|js|mjs)$/.test(name) && !/\.test\.|\.d\.m?ts$/.test(name) ? [path] : [];
  });
}
const scriptFiles = scriptSources(join(ROOT, 'scripts')).map((p) => ({
  rel: relative(ROOT, p),
  text: code(p),
}));
/** A line that takes the Vertex project from GOOGLE_CLOUD_PROJECT, or pins johnb-2025. */
const READS_PROJECT =
  /env(\.GOOGLE_CLOUD_PROJECT|\[['"]GOOGLE_CLOUD_PROJECT['"]\])|project:\s*['"]johnb-2025['"]/;
const ROUTED = /VERTEX_PROJECT|vertexProject\(/;
const USES_HELPER = /config\/vertex-endpoint\.js|\.\/vertex-endpoint\.js|vertexOptions\(/;

/** Vertex clients that do not take the host from the helper, and why that is safe. */
const VERTEX_EXEMPT: Record<string, string> = {
  'src/config/vertex-endpoint.ts': 'the helper itself',
  'src/agents/model-provider/gemini-native-audio.ts':
    'Live API RealtimeModel; NATIVE_AUDIO_LOCATION, default us-central1 (a US region)',
  'src/agents/model-provider/gemini-live.ts':
    'Live API RealtimeModel; GOOGLE_CLOUD_LOCATION, default us-central1 (a US region)',
};

const DEVELOPER_API =
  /generativelanguage\.googleapis\.com|new GoogleGenerativeAI\(|new GoogleGenAI\(\s*\{\s*apiKey/;

/**
 * Gemini Developer API (API key) callers. Their processing location cannot be
 * chosen, so none may be added; each existing one is listed in the PR that pinned
 * Vertex to the US, with what it sends.
 */
const DEVELOPER_API_KNOWN = new Set([
  'src/cli/commands/synthetic-e2e.ts',
  'src/cli/commands/test-agents.ts',
  'src/config/gemini-config.ts',
  'src/memory/vectors/embeddings.ts',
  'src/services/self-healing/health-monitors.ts',
]);

describe('source scan', () => {
  it('finds the Vertex clients it is meant to police', () => {
    const found = files.filter((f) => VERTEX_CLIENT.test(f.text)).map((f) => f.rel);
    expect(found).toEqual(
      expect.arrayContaining([
        'src/config/gemini-config.ts',
        'src/agents/model-provider/cartesia-cascade.ts',
        'src/tools/retrieval/dense-index.ts',
      ])
    );
  });

  it('every Vertex client takes its host from config/vertex-endpoint.ts', () => {
    const bypass = files
      .filter((f) => VERTEX_CLIENT.test(f.text) && !USES_HELPER.test(f.text))
      .map((f) => f.rel)
      .filter((rel) => !(rel in VERTEX_EXEMPT));
    expect(bypass).toEqual([]);
  });

  it('every Vertex client takes its project from VERTEX_PROJECT first, line by line, in src/ and scripts/', () => {
    // Per line, not per file: a file with one routed call site and one direct read passed a
    // whole-file check (gemini-native-audio.ts, 2026-12-27). scripts/ too: local evals are what
    // VERTEX_PROJECT exists for. The sealed eval folders are never read.
    const direct = [...files, ...scriptFiles].flatMap((f) =>
      VERTEX_CLIENT.test(f.text)
        ? f.text
            .split('\n')
            .map((line, i) => ({ line, at: `${f.rel}:${i + 1}` }))
            .filter(({ line }) => READS_PROJECT.test(line) && !ROUTED.test(line))
            .map(({ at }) => at)
        : []
    );
    expect(direct).toEqual([]);
  });

  it('the project scan flags a direct read and a pinned project, and passes a routed one', () => {
    const flagged = (line: string) => READS_PROJECT.test(line) && !ROUTED.test(line);
    expect(flagged('const project = process.env.GOOGLE_CLOUD_PROJECT;')).toBe(true);
    expect(flagged("new GoogleGenAI({ vertexai: true, project: 'johnb-2025' })")).toBe(true);
    expect(flagged('project: env.VERTEX_PROJECT?.trim() || env.GOOGLE_CLOUD_PROJECT,')).toBe(false);
    expect(flagged('project: vertexProject(),')).toBe(false);
    expect(scriptFiles.some((f) => f.rel === 'scripts/relationship-eval/arc.ts')).toBe(true);
    expect(scriptFiles.some((f) => SEALED.test(f.rel))).toBe(false);
  });

  it('no new Gemini Developer API caller', () => {
    const found = files.filter((f) => DEVELOPER_API.test(f.text)).map((f) => f.rel);
    expect(found.filter((rel) => !DEVELOPER_API_KNOWN.has(rel))).toEqual([]);
  });

  it('every listed Developer API caller still is one, so a fixed file leaves the list', () => {
    const callers = new Set(files.filter((f) => DEVELOPER_API.test(f.text)).map((f) => f.rel));
    expect([...DEVELOPER_API_KNOWN].filter((rel) => !callers.has(rel))).toEqual([]);
  });
});
