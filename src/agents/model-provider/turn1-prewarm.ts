/**
 * Bounded, fail-safe Turn-1 prewarm executed in parallel with greeting playback.
 *
 * Cuts cold Turn-1 latency (2.5-2.7 s -> steady with Turn 2-3's ~1.3 s) without
 * changing reply behavior or spending LLM tokens:
 * - Refreshes LLM transport/OAuth2 connections (`llm.prewarm()`) during greeting
 *   playback so sockets don't age past Node's 4 s idle timeout before Turn 1.
 * - Pre-converts `agent.toolCtx` Zod schemas into `DeclarationCache` so Turn 1
 *   does not convert 65-88 tools synchronously on the event loop.
 * - Pre-opens the Cartesia TTS WebSocket even when the greeting came from audio cache.
 * - Pre-builds the Vertex/GenAI clients off Turn 1's critical path.
 *
 * @module agents/model-provider/turn1-prewarm
 */

import type { llm } from '@livekit/agents';
import { getGeminiClient } from '../../config/gemini-config.js';
import { geminiLocation } from '../../config/vertex-endpoint.js';
import { createLogger } from '../../utils/safe-logger.js';
import { FastLaneLLM } from './fast-lane.js';
import { forwardPrewarm } from './forward-prewarm.js';
import { prewarmSharedDeclarations } from './gemini-declarations.js';
import { HedgedLLM } from './hedged-llm.js';

const log = createLogger({ module: 'Turn1Prewarm' });
const DEFAULT_STEP_TIMEOUT_MS = 4_000;

type Env = Record<string, string | undefined>;

interface PrewarmAgentView {
  readonly llm?: unknown;
  readonly toolCtx?: llm.ToolContext;
}

interface PrewarmSessionView {
  readonly llm?: unknown;
  readonly currentAgent?: PrewarmAgentView;
}

export interface Turn1PrewarmDeps {
  prewarmDeclarations?: (toolCtx: llm.ToolContext | undefined, env: Env) => Promise<number>;
  prewarmTts?: () => Promise<void> | void;
  prewarmVertexClient?: () => Promise<boolean>;
  prewarmGenAiClient?: (env: Env) => Promise<unknown>;
  stepTimeoutMs?: number;
}

export interface Turn1PrewarmResult {
  readonly ran: boolean;
  readonly llmWarmed: boolean;
  readonly declarations: number;
  readonly ttsWarmed: boolean;
  readonly vertexWarmed: boolean;
  readonly genaiWarmed: boolean;
  readonly durationMs: number;
}

const warmedTargets = new WeakSet<object>();
const llmPrewarmWarned = new WeakSet<object>();

const SKIPPED: Turn1PrewarmResult = {
  ran: false,
  llmWarmed: false,
  declarations: 0,
  ttsWarmed: false,
  vertexWarmed: false,
  genaiWarmed: false,
  durationMs: 0,
};

async function defaultPrewarmTts(): Promise<void> {
  const { prewarmTTSGateway } = await import('../../speech/tts-gateway/index.js');
  prewarmTTSGateway();
}

async function defaultPrewarmVertexClient(): Promise<boolean> {
  const { warmVertexClient } = await import('../../services/llm-utils.js');
  return warmVertexClient();
}

async function defaultPrewarmGenAiClient(env: Env): Promise<unknown> {
  return getGeminiClient(geminiLocation(env));
}

/** Flatten FastLaneLLM / HedgedLLM wrappers into unique leaf models so shared backups aren't prewarmed twice. */
function collectLeafModels(models: readonly unknown[], seen = new Set<object>()): object[] {
  const leaves: object[] = [];
  const visit = (m: unknown): void => {
    if (typeof m !== 'object' || m === null || seen.has(m)) return;
    seen.add(m);
    if (m instanceof FastLaneLLM) {
      visit(m.fast);
      visit(m.main);
      return;
    }
    if (m instanceof HedgedLLM) {
      visit(m.primary);
      visit(m.backup);
      return;
    }
    leaves.push(m);
  };
  for (const m of models) visit(m);
  return leaves;
}

function hasPrewarmableModel(models: readonly unknown[]): boolean {
  return models.some(
    (m) =>
      typeof m === 'object' &&
      m !== null &&
      typeof (m as { prewarm?: unknown }).prewarm === 'function'
  );
}

async function runStep<T>(
  name: string,
  fn: () => Promise<T> | T,
  fallback: T,
  timeoutMs: number
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const work = Promise.resolve().then(fn);
    // Avoid unhandled rejection if the timeout settles the race first.
    work.catch(() => undefined);
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`step timed out after ${timeoutMs}ms`)), timeoutMs);
      timer.unref?.();
    });
    return await Promise.race([work, timeout]);
  } catch (error: unknown) {
    log.warn({ step: name, error: String(error) }, 'Turn-1 prewarm step failed');
    return fallback;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function resolveTargets(
  session: unknown
): { agent?: PrewarmAgentView; models: object[]; dedupeTarget: object } | null {
  if (typeof session !== 'object' || session === null) return null;
  const s = session as PrewarmSessionView;
  let agent: PrewarmAgentView | undefined;
  let sessionLlm: unknown;
  try {
    // LiveKit AgentSession.currentAgent throws when the session is no longer running.
    agent = s.currentAgent;
    sessionLlm = s.llm;
  } catch (error: unknown) {
    log.debug({ error: String(error) }, 'Turn-1 prewarm skipped: session not running');
    return null;
  }
  const models = [agent?.llm, sessionLlm].filter(
    (m): m is object => typeof m === 'object' && m !== null
  );
  if (!agent && models.length === 0) return null;
  return { agent, models, dedupeTarget: agent ?? s };
}

function isUnitTestEnv(env: Env): boolean {
  return Boolean(
    env.VITEST || env.NODE_ENV === 'test' || process.env.VITEST || process.env.NODE_ENV === 'test'
  );
}

/**
 * Pre-warm LLM transport, tool declarations, Cartesia TTS socket, and Vertex
 * clients in parallel while the greeting plays. Idempotent per agent/session;
 * never attaches session listeners and never throws.
 */
export async function prewarmTurn1Pipeline(
  session: unknown,
  env: Env = process.env,
  deps: Turn1PrewarmDeps = {}
): Promise<Turn1PrewarmResult> {
  const target = resolveTargets(session);
  if (!target || warmedTargets.has(target.dedupeTarget)) return SKIPPED;
  warmedTargets.add(target.dedupeTarget);

  const started = Date.now();
  const timeoutMs = Math.max(1, deps.stepTimeoutMs ?? DEFAULT_STEP_TIMEOUT_MS);
  const leafModels = collectLeafModels(target.models);
  const llmWarmed = hasPrewarmableModel(leafModels);
  if (llmWarmed) forwardPrewarm('Turn1Prewarm', leafModels, llmPrewarmWarned);

  const skipDefaultOutbound = isUnitTestEnv(env);
  const prewarmDeclarations = deps.prewarmDeclarations ?? prewarmSharedDeclarations;
  const prewarmTts = deps.prewarmTts ?? (skipDefaultOutbound ? undefined : defaultPrewarmTts);
  const prewarmVertex =
    deps.prewarmVertexClient ?? (skipDefaultOutbound ? undefined : defaultPrewarmVertexClient);
  const prewarmGenAi =
    deps.prewarmGenAiClient ?? (skipDefaultOutbound ? undefined : defaultPrewarmGenAiClient);

  const [declarations, ttsWarmed, vertexWarmed, genaiClient] = await Promise.all([
    runStep(
      'declarations',
      async () => prewarmDeclarations(target.agent?.toolCtx, env),
      0,
      timeoutMs
    ),
    prewarmTts
      ? runStep(
          'tts',
          async () => {
            await prewarmTts();
            return true;
          },
          false,
          timeoutMs
        )
      : false,
    prewarmVertex ? runStep('vertex_client', async () => prewarmVertex(), false, timeoutMs) : false,
    prewarmGenAi ? runStep('genai_client', async () => prewarmGenAi(env), null, timeoutMs) : null,
  ]);

  const result: Turn1PrewarmResult = {
    ran: true,
    llmWarmed,
    declarations,
    ttsWarmed,
    vertexWarmed,
    genaiWarmed: genaiClient !== null && genaiClient !== undefined,
    durationMs: Date.now() - started,
  };
  log.info(result, 'TURN1_PREWARM');
  return result;
}
