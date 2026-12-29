/**
 * LLM_HISTORY_CHECKPOINT=on (off by default): on a long call, the call's history so far is
 * cached on Vertex too, not only the system prompt and tools (explicit-cache-llm.ts).
 *
 * The explicit cache covers the fixed prefix, and Gemini's implicit cache does not add to it
 * while `cachedContent` is set, so every history token is billed and read at the uncached rate
 * on every turn, and a long call's prompt grows with it. A checkpoint is a call-scoped
 * CachedContent of the prefix, the tools and the history up to the latest caller turn. Later
 * turns attach it and send only what came after, with the turn's session context note after
 * the cached history instead of before it.
 *
 * Kept cheap (the costs thread's terms, 2026-12-29): one only once the uncached history passes
 * MIN_HISTORY_TOKENS, a new one at most every EVERY_TURNS caller turns, a short TTL refreshed
 * only while the call is live, and every checkpoint deleted when the call ends
 * (dropHistoryCheckpoints, from close-agent-session.ts). The checkpoints are process-wide, so
 * this runs only while a worker serves one call at a time (cohort-flags.ts oneCallPerProcess).
 *
 * @module agents/model-provider/history-checkpoint
 */

import { createHash } from 'node:crypto';
import { llm } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import { getGeminiClient } from '../../config/gemini-config.js';
import { oneCallPerProcess } from '../../services/platform/cohort-flags.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  buildCachedChatContext,
  type ExplicitCacheToolDeclaration,
} from './explicit-cache-context.js';

const log = createLogger({ module: 'HistoryCheckpoint' });

const MIN_HISTORY_TOKENS = 4_000;
const EVERY_TURNS = 3;
const TTL_SECONDS = 600;
/** Refresh once less than this is left, and stop using one this close to expiry. */
const REFRESH_LEFT_MS = 300_000;
const EXPIRY_SAFETY_MS = 60_000;
/** A superseded checkpoint can still be read by a request in flight. */
const SUPERSEDED_GRACE_MS = 60_000;

export function historyCheckpointOn(env: Env = process.env): boolean {
  return flagOn('LLM_HISTORY_CHECKPOINT', env) && oneCallPerProcess(env);
}

export interface CheckpointBase {
  model: string;
  location: string;
  staticPrefix: string;
  canonicalTools: ExplicitCacheToolDeclaration[];
  /** The explicit prefix cache's key: a checkpoint is only used with the prefix it was made on. */
  prefixKey: string;
}

export interface CheckpointVertex {
  create: (input: {
    model: string;
    location: string;
    systemInstruction: string;
    declarations: ExplicitCacheToolDeclaration[];
    contents: Array<{ role: string; parts: unknown }>;
    ttlSeconds: number;
  }) => Promise<{ name: string; expireTimeMs?: number } | null>;
  update: (input: { name: string; location: string; ttlSeconds: number }) => Promise<unknown>;
  remove: (input: { name: string; location: string }) => Promise<unknown>;
}

interface Checkpoint {
  name: string;
  location: string;
  prefixKey: string;
  /** chatCtx.items index where the uncached tail starts (a caller turn). */
  tailFrom: number;
  /** Hash of the covered items, so an edited history (a cut reply) stops using it. */
  coveredHash: string;
  expiresAtMs: number;
  refreshing: boolean;
}

const isCallerTurn = (item: unknown): boolean => {
  const m = item as { type?: string; role?: string } | undefined;
  return m?.type === 'message' && m.role === 'user';
};

/** What the model reads of an item, for the coverage hash and the token estimate. */
function itemText(item: unknown): string {
  const i = item as {
    type?: string;
    role?: string;
    textContent?: string | null;
    name?: string;
    args?: string;
    output?: string;
  };
  return `${i.type ?? ''}|${i.role ?? ''}|${i.textContent ?? ''}|${i.name ?? ''}|${i.args ?? ''}|${i.output ?? ''}`;
}

function coverage(
  items: readonly unknown[],
  from: number,
  to: number
): { hash: string; chars: number } {
  const h = createHash('sha256');
  let chars = 0;
  for (let i = from; i < to; i += 1) {
    const text = itemText(items[i]);
    chars += text.length;
    h.update(text).update('\u0000');
  }
  return { hash: h.digest('hex'), chars };
}

async function vertexClient(location: string): Promise<{
  caches?: Record<
    string,
    ((req: Record<string, unknown>) => Promise<{ name?: string; expireTime?: string }>) | undefined
  >;
} | null> {
  return (await getGeminiClient(location)) as never;
}

const defaultVertex: CheckpointVertex = {
  create: async (input) => {
    const created = await (
      await vertexClient(input.location)
    )?.caches?.create?.({
      model: input.model,
      config: {
        systemInstruction: input.systemInstruction,
        ...(input.declarations.length > 0 && {
          tools: [{ functionDeclarations: input.declarations }],
        }),
        contents: input.contents,
        ttl: `${input.ttlSeconds}s`,
        displayName: 'ferni-history-checkpoint',
      },
    });
    const ms = created?.expireTime ? Date.parse(created.expireTime) : Number.NaN;
    return created?.name
      ? { name: created.name, expireTimeMs: Number.isFinite(ms) ? ms : undefined }
      : null;
  },
  update: async ({ name, location, ttlSeconds }) =>
    (await vertexClient(location))?.caches?.update?.({ name, config: { ttl: `${ttlSeconds}s` } }),
  remove: async ({ name, location }) => (await vertexClient(location))?.caches?.delete?.({ name }),
};

/** The history checkpoints of the call in this process. */
class HistoryCheckpoints {
  private current: Checkpoint | null = null;
  private creating = false;
  private readonly live = new Map<string, string>(); // name -> location, every one not yet deleted

  constructor(
    private readonly vertex: CheckpointVertex,
    private readonly now: () => number
  ) {}

  /**
   * The checkpoint this request can use (the items index its uncached tail starts at), or
   * null. Starts a newer one in the background when one is due.
   */
  pick(
    chatCtx: llm.ChatContext,
    leadingCount: number,
    base: CheckpointBase
  ): { name: string; tailFrom: number } | null {
    const { items } = chatCtx;
    let cut = -1;
    for (let i = items.length - 1; i > leadingCount; i -= 1) {
      if (isCallerTurn(items[i])) {
        cut = i;
        break;
      }
    }
    const usable = this.usable(items, leadingCount, base);
    if (cut > 0) this.maybeStart(chatCtx, leadingCount, cut, base, usable);
    return usable ? { name: usable.name, tailFrom: usable.tailFrom } : null;
  }

  private usable(
    items: readonly unknown[],
    leadingCount: number,
    base: CheckpointBase
  ): Checkpoint | null {
    const c = this.current;
    if (!c || c.prefixKey !== base.prefixKey || c.tailFrom > items.length) return null;
    if (c.expiresAtMs - this.now() < EXPIRY_SAFETY_MS) return null;
    if (!isCallerTurn(items[c.tailFrom])) return null;
    // The leading system prompt is not covered here: prefixKey checks it.
    if (coverage(items, leadingCount, c.tailFrom).hash !== c.coveredHash) return null;
    if (c.expiresAtMs - this.now() < REFRESH_LEFT_MS) this.refresh(c);
    return c;
  }

  private maybeStart(
    chatCtx: llm.ChatContext,
    leadingCount: number,
    cut: number,
    base: CheckpointBase,
    usable: Checkpoint | null
  ): void {
    if (this.creating) return;
    const from = usable?.tailFrom ?? leadingCount;
    let turns = 0;
    for (let i = from; i < cut; i += 1) if (isCallerTurn(chatCtx.items[i])) turns += 1;
    if (usable && turns < EVERY_TURNS) return;
    const covered = coverage(chatCtx.items, leadingCount, cut);
    if (covered.chars / 4 < MIN_HISTORY_TOKENS) return;
    this.creating = true;
    void this.create(chatCtx, leadingCount, cut, base, covered.hash).finally(() => {
      this.creating = false;
    });
  }

  private async create(
    chatCtx: llm.ChatContext,
    leadingCount: number,
    cut: number,
    base: CheckpointBase,
    coveredHash: string
  ): Promise<void> {
    try {
      const head = new llm.ChatContext();
      head.items.push(...chatCtx.items.slice(0, cut));
      const [turns] = (await buildCachedChatContext(head, leadingCount, '').toProviderFormat(
        'google'
      )) as [Array<{ role: string; parts: unknown }>, unknown];
      const created = await this.vertex.create({
        model: base.model,
        location: base.location,
        systemInstruction: base.staticPrefix,
        declarations: base.canonicalTools,
        contents: turns.map((t) => ({ role: t.role, parts: t.parts })),
        ttlSeconds: TTL_SECONDS,
      });
      if (!created?.name) return;
      this.live.set(created.name, base.location);
      const previous = this.current;
      this.current = {
        name: created.name,
        location: base.location,
        prefixKey: base.prefixKey,
        tailFrom: cut,
        coveredHash,
        expiresAtMs: created.expireTimeMs ?? this.now() + TTL_SECONDS * 1000,
        refreshing: false,
      };
      log.info({ tailFrom: cut, location: base.location }, 'History checkpoint created');
      if (previous) setTimeout(() => void this.remove(previous.name), SUPERSEDED_GRACE_MS).unref();
    } catch (error) {
      log.warn(
        { error: String(error) },
        'History checkpoint not created; the prefix cache still applies'
      );
    }
  }

  private refresh(c: Checkpoint): void {
    if (c.refreshing) return;
    c.refreshing = true;
    void this.vertex
      .update({ name: c.name, location: c.location, ttlSeconds: TTL_SECONDS })
      .then(() => {
        c.expiresAtMs = this.now() + TTL_SECONDS * 1000;
      })
      .catch((error: unknown) =>
        log.warn({ error: String(error) }, 'History checkpoint TTL not refreshed')
      )
      .finally(() => {
        c.refreshing = false;
      });
  }

  private async remove(name: string): Promise<boolean> {
    const location = this.live.get(name);
    if (location === undefined) return false;
    this.live.delete(name);
    if (this.current?.name === name) this.current = null;
    try {
      await this.vertex.remove({ name, location });
      return true;
    } catch (error) {
      log.warn({ error: String(error) }, 'History checkpoint not deleted; its TTL ends it');
      return false;
    }
  }

  /** Delete every checkpoint of the call. Resolves to how many were deleted. */
  async dropAll(): Promise<number> {
    this.current = null;
    const results = await Promise.all([...this.live.keys()].map(async (name) => this.remove(name)));
    return results.filter(Boolean).length;
  }
}

let shared: HistoryCheckpoints | null = null;

/** The process's checkpoints; tests pass their own Vertex and clock. */
export function historyCheckpoints(
  vertex: CheckpointVertex = defaultVertex,
  now: () => number = Date.now
): HistoryCheckpoints {
  shared ??= new HistoryCheckpoints(vertex, now);
  return shared;
}

/** At call end: delete every checkpoint, so none is left billing storage. Never throws. */
export async function dropHistoryCheckpoints(): Promise<number> {
  const all = shared;
  shared = null;
  return all ? all.dropAll() : 0;
}
