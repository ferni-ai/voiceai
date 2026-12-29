/**
 * The Vertex calls behind the history checkpoints (history-checkpoint.ts): create a
 * CachedContent with the call's history, renew its TTL, delete it.
 *
 * @module agents/model-provider/history-checkpoint-vertex
 */
import { getGeminiClient } from '../../config/gemini-config.js';
import type { ExplicitCacheToolDeclaration } from './explicit-cache-context.js';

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

async function vertexClient(location: string): Promise<{
  caches?: Record<
    string,
    ((req: Record<string, unknown>) => Promise<{ name?: string; expireTime?: string }>) | undefined
  >;
} | null> {
  return (await getGeminiClient(location)) as never;
}

export const defaultVertex: CheckpointVertex = {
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
