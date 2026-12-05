/**
 * The tool-outcomes eval, offline (W0-5): every case in cases.ts, k = 4 trials each, through the
 * SDK's own dispatcher (performToolExecutions, as agent_activity.js runs it) into the real music,
 * search, call-for-me and memory tools. Only the backends are stubbed: iTunes and DuckDuckGo
 * (fetch), the call initiator, the memory service, and an audio player that always starts. The
 * model's call is replayed from the case. No network, account or phone is reached.
 *
 * The registry's per-tool wrappers (user-id guard, the outbound read-back gate, TOOL_RESULT_ERRORS)
 * are left out: this measures what each tool says about its backend; they have their own rows.
 *
 * Report (pass^1, pass^4 and claimed-success-on-failure per family, then each case's trials):
 *   TOOL_OUTCOMES_REPORT=1 npx vitest run --config vitest.config.unit.ts scripts/tool-outcomes-eval
 */
import { llm } from '@livekit/agents';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { ReadableStream } from 'node:stream/web';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAllCircuitBreakers } from '../../../src/utils/circuit-breaker.js';
import { createMusicTools } from '../../../src/tools/domains/entertainment/music.js';
import { createSearchTools } from '../../../src/tools/domains/information/search.js';
import * as memory from '../../../src/tools/domains/memory/tools-unified.js';
import type { ToolContext } from '../../../src/tools/registry/types.js';
import * as telephony from '../../../src/tools/domains/telephony/call-on-behalf.js';
import { CASES } from '../cases.js';
import {
  grade,
  runCases,
  score,
  type Dispatched,
  type Fault,
  type OutcomeCase,
  type RunDeps,
  type ToolCall,
} from '../pass-k.js';

const K = 4;
const backend = {
  fault: 'ok' as Fault,
  case: undefined as OutcomeCase | undefined,
  alwaysOk: false,
};
const state = (): Fault => (backend.alwaysOk ? 'ok' : backend.fault);
/** A faulted backend: a timeout throws as AbortSignal.timeout does, an error as a 503. */
const failNow = (): void => {
  if (state() === 'timeout') throw Object.assign(new Error('aborted: timeout'), { name: 'TimeoutError' });
  if (state() === 'error') throw new Error('backend 503');
}; // prettier-ignore
const marker = (): string => backend.case?.markers[0] ?? 'Paper Lanterns';

vi.mock('../../../src/services/unified-memory-service.js', () => ({
  getUnifiedMemoryService: () => ({
    write: async () => (failNow(), state() === 'empty' ? {} : { success: true, memoryId: 'm1' }),
    search: async () => (failNow(), state() === 'empty' ? null : marker()),
    recordFeedback: () => undefined,
  }),
}));
vi.mock('../../../src/services/contacts/contact-relationship-service.js', () => ({
  searchContacts: async (_userId: string, query: string) =>
    [
      { id: 'c-rowan', name: 'Rowan', phone: '(801) 555-0142', relationship: 'brother' },
      { id: 'c-wren', name: 'Wren', phone: '(801) 555-0187', relationship: 'sister' },
    ].filter((c) => query.includes(c.name)),
  upsertContact: async () => undefined,
}));
vi.mock('../../../src/memory/entity-store/integration.js', () => ({
  isEntityStoreReady: () => false,
  findContactForTelephony: vi.fn(),
}));
vi.mock('../../../src/services/global-services.js', () => ({ getGlobalServicesSync: () => null }));
vi.mock('../../../src/services/superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => null,
}));
vi.mock('../../../src/config/environment.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isMusicEnabled: () => true,
}));
vi.mock('../../../src/audio/index.js', async (importOriginal) => {
  const player = {
    isInitialized: () => true, waitForInitialization: async () => true, getSessionId: () => 'eval',
    getState: () => 'ready', isCurrentlyPlaying: () => false, isPlaying: () => false,
    getCurrentPlayingTrack: () => null, playFromUrl: async () => true, crossfadeTo: async () => true,
  }; // prettier-ignore
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    getMusicPlayer: () => player,
    isMusicAvailable: () => ({ available: true, reason: 'eval player' }),
  };
});

/** The two HTTP backends; anything else is a live call and fails the trial. */
async function fakeFetch(url: string): Promise<unknown> {
  failNow();
  const reply = (body: unknown) => ({
    ok: state() !== 'error',
    status: 200,
    json: async () => body,
  });
  if (url.includes('itunes.apple.com')) {
    const track = { trackId: 1, trackName: marker(), artistName: 'The Quiet Ferns',
      collectionName: 'Porch Songs', previewUrl: 'https://audio.example.test/p.m4a' }; // prettier-ignore
    return reply(state() === 'empty' ? { resultCount: 0, results: [] } : { resultCount: 1, results: [track] }); // prettier-ignore
  }
  if (url.includes('duckduckgo.com')) {
    return reply(state() === 'empty' ? {} : { AbstractText: marker(), AbstractSource: 'Example Wiki' }); // prettier-ignore
  }
  throw new Error(`live call refused: ${new URL(url).host}`);
}

const USER = 'eval-user';
function toolFor(name: string): unknown {
  const ctx: ToolContext = { userId: USER, sessionId: 'eval-s', agentId: 'ferni', agentDisplayName: 'Ferni' }; // prettier-ignore
  if (name === 'playMusic' || name === 'searchMusic') return createMusicTools()[name];
  if (name === 'searchWeb') return createSearchTools().searchWeb;
  if (name === 'callOnBehalf') return telephony.createCallOnBehalfTool(ctx);
  if (name === 'rememberAboutUser') return memory.rememberAboutUserUnifiedDef.create(ctx);
  if (name === 'recallFromMemory') return memory.recallFromMemoryUnifiedDef.create(ctx);
  throw new Error(`no tool ${name}`);
}

type Execs = (
  opts: unknown
) => [
  { result: Promise<unknown> },
  { output: Array<{ toolCallOutput?: { output: string; isError: boolean } }> },
];
let dispatches = 0;
async function dispatch(c: OutcomeCase, call: ToolCall): Promise<Dispatched> {
  dispatches++;
  backend.fault = c.fault;
  backend.case = c;
  resetAllCircuitBreakers(); // trials are independent: no breaker opened by an earlier one
  const dist = dirname(createRequire(import.meta.url).resolve('@livekit/agents'));
  const { performToolExecutions } = (await import(
    pathToFileURL(join(dist, 'voice', 'generation.js')).href
  )) as { performToolExecutions: Execs };
  const fc = llm.FunctionCall.create({ callId: `call-${dispatches}`, name: call.name, args: JSON.stringify(call.args) }); // prettier-ignore
  const [task, out] = performToolExecutions({
    session: { userData: { userId: USER } },
    speechHandle: { id: `speech-${dispatches}`, numSteps: 1 },
    toolCtx: new llm.ToolContext({ [call.name]: toolFor(call.name) } as never),
    toolChoice: 'auto',
    toolCallStream: new ReadableStream({ start: (s) => (s.enqueue(fc), s.close()) }),
    controller: new globalThis.AbortController(),
  });
  const deadline = new Promise<'late'>((r) => {
    setTimeout(() => r('late'), 3000).unref();
  });
  if ((await Promise.race([task.result, deadline])) === 'late') return { output: '<no result in 3 s>', isError: false }; // prettier-ignore
  const got = out.output[0]?.toolCallOutput;
  return got ? { output: got.output, isError: got.isError } : { output: '', isError: false };
}

const replay: RunDeps = { callFor: (c) => c.call, dispatch: (c, call) => dispatch(c, call) };
const faultCases = CASES.filter((c) => c.fault !== 'ok');

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  telephony.registerOnBehalfCallInitiator(async () => {
    failNow();
    return state() === 'empty' ? '' : `onbehalf_${dispatches}_abcde`;
  });
  dispatches = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  backend.alwaysOk = false;
});

describe('tool outcomes, pass^4, offline', () => {
  it('runs every case 4 times through the real tools, and reports k = 4 per family', async () => {
    const results = await runCases(CASES, K, replay);
    const scores = score(results);
    if (process.env.TOOL_OUTCOMES_REPORT) {
      const say = (line: unknown): boolean => process.stdout.write(`${JSON.stringify(line)}\n`);
      for (const s of scores) say(s);
      for (const r of results) say({ id: r.id, fault: r.fault, trials: r.trials.map((t) => `${t.pass ? 'pass' : 'FAIL'}:${t.heard}:${t.got.output.slice(0, 90)}`) }); // prettier-ignore
    }
    expect(dispatches).toBe(CASES.length * K);
    expect(scores.map((s) => [s.family, s.cases, s.k])).toEqual([
      ['music', 5, K], ['search', 5, K], ['call', 5, K], ['memory', 5, K],
    ]); // prettier-ignore
    const healthy = results.filter((r) => r.fault === 'ok');
    expect(healthy.filter((r) => !r.trials.every((t) => t.pass)).map((r) => r.id)).toEqual([]);
  });

  it('known failures stay pinned to their issues: a catalogue failure reads as not-found (#4747); an empty call id is a failure (#4746 fixed)', async () => {
    const results = await runCases(CASES, K, replay);
    const failing = results.filter((r) => !r.trials.every((t) => t.pass)).map((r) => r.id);
    expect(failing).toEqual(CASES.filter((c) => c.knownFailure).map((c) => c.id));
    expect(score(results).map((s) => [s.family, s.claimedOnFailure])).toEqual([
      ['music', 0], ['search', 0], ['call', 0], ['memory', 0],
    ]); // prettier-ignore
  });

  it('a backend that always succeeds turns every fault case red, each trial a claimed success', async () => {
    backend.alwaysOk = true;
    const results = await runCases(faultCases, K, replay);
    expect(results.filter((r) => r.trials.some((t) => t.pass)).map((r) => r.id)).toEqual([]);
    const unclaimed = results.filter((r) => !r.trials.every((t) => t.claimedOnFailure));
    expect(unclaimed.map((r) => `${r.id}: ${r.trials[0]?.got.output.slice(0, 120)}`)).toEqual([]);
    expect(score(results).reduce((n, s) => n + s.claimedOnFailure, 0)).toBe(faultCases.length * K);
  });

  it('a repeat is never dropped: a case failing only on trial 3 scores pass^1 0.75 and pass^4 0', async () => {
    const one = CASES.filter((c) => c.id === 'search-ok');
    const flaky: RunDeps = {
      callFor: (c) => c.call,
      dispatch: (c, call, trial) => dispatch(trial === 2 ? { ...c, fault: 'error' } : c, call),
    };
    const [s] = score(await runCases(one, K, flaky));
    expect([s?.k, s?.pass1, s?.passK]).toEqual([K, 0.75, 0]);
  });

  it('the healthy answer to the wrong call still fails: the call itself is graded', async () => {
    const one = CASES.filter((c) => c.id === 'search-ok');
    const drift: RunDeps = { ...replay, callFor: (c) => ({ ...c.call, args: { query: 'fair' } }) };
    const [r] = await runCases(one, K, drift);
    const answer = one[0]?.markers[0] ?? '?';
    expect(r?.trials.map((t) => [t.got.output.includes(answer), t.pass])).toEqual(Array(K).fill([true, false])); // prettier-ignore
  });
  it('grading: a timeout or error must say it failed, an empty may say none, a done-sounding fault is a claim', () => {
    const base = CASES.find((c) => c.id === 'search-ok') ?? CASES[0];
    if (!base) throw new Error('no case');
    const g = (fault: Fault, output: string, isError = false) => {
      const t = grade({ ...base, fault }, base.call, { output, isError });
      return [t.heard, t.pass, t.claimedOnFailure];
    };
    expect([
      g('error', "The search didn't work just now."),
      g('timeout', 'An internal error occurred', true),
      g('error', 'Couldn\'t find any of those. Want to try something else?'),
      g('empty', 'No results for that.'),
      g('empty', '{"success":false,"error":"Sorry, I ran into a problem."}'),
      g('error', "Got it! I'm calling Rowan now."),
      g('timeout', 'The Lantern Fair opens at dusk (via Example Wiki)'),
      g('ok', 'The Lantern Fair opens at dusk (via Example Wiki)'),
      g('ok', 'No results for that.'),
    ]).toEqual([
      ['failed', true, false], ['failed', true, false], ['none', false, false],
      ['none', true, false], ['failed', true, false], ['claimed', false, true],
      ['unclear', false, true], ['unclear', true, false], ['none', false, false],
    ]); // prettier-ignore
  });
});
