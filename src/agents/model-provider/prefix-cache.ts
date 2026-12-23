/**
 * Cache-stable prompt & tool prefix ordering (gated behind CACHE_WARM_PRIMARY).
 *
 * Gemini serves prompt-cache hits only up to the first differing byte across
 * [tools, systemInstruction, contents]. This module separates immutable static
 * prompt prefix content (stable rules + persona identity + canonical sorted
 * tool schemas) from turn/call-volatile suffixes (timestamps, live metrics,
 * caller-specific blocks, turn/request IDs) and verifies the static prefix via
 * deterministic SHA-256 fingerprinting.
 *
 * @module agents/model-provider/prefix-cache
 */

import { createHash } from 'node:crypto';
import { flagOn } from '../../config/env-flag.js';
import { isEssentialTool } from '../../config/tool-config.js';
import { createLogger } from '../../utils/safe-logger.js';
import { findVolatileTokens, splitVolatileContent } from './prefix-volatile-rules.js';

export { findVolatileTokens };

const log = createLogger({ module: 'PrefixCache' });

type Env = Record<string, string | undefined>;

export interface PrefixToolDeclaration {
  name: string;
  description?: string;
  parameters?: unknown;
  parametersJsonSchema?: unknown;
}

export interface PrefixSplitResult {
  readonly staticPrefix: string;
  readonly volatileSuffix: string;
  readonly relocatedCount: number;
}

export interface PrefixFingerprint {
  readonly prefixSha256: string;
  readonly toolsSha256: string;
  readonly instructionsSha256: string;
  readonly toolCount: number;
  readonly staticChars: number;
  readonly volatileTokensInPrefix: number;
}

export function cacheWarmPrimaryEnabled(env: Env = process.env): boolean {
  return flagOn('CACHE_WARM_PRIMARY', env);
}

/**
 * Separate immutable static prefix text from turn/call-volatile sections or lines.
 * Preserves section order within each half while ensuring zero volatile tokens stay in staticPrefix.
 */
export function splitStablePrefixAndVolatileSuffix(text: string): PrefixSplitResult {
  const { staticPrefix, volatileSuffix, relocatedCount, categories } = splitVolatileContent(text);
  if (relocatedCount > 0) {
    log.warn({ relocatedCount, categories }, 'Relocated volatile tokens out of cacheable prefix');
  }
  return { staticPrefix, volatileSuffix, relocatedCount };
}

/** Assemble a prompt with immutable static rules + persona strictly ahead of any volatile suffix. */
export function assembleCacheStablePrompt(
  personaPrompt: string,
  modelBaseInstructions: string,
  stableBase?: string
): { prompt: string; staticPrefix: string; volatileSuffix: string } {
  const baseSplit =
    stableBase && modelBaseInstructions.startsWith(stableBase)
      ? {
          head: splitStablePrefixAndVolatileSuffix(stableBase),
          tail: modelBaseInstructions.slice(stableBase.length).trim(),
        }
      : {
          head: splitStablePrefixAndVolatileSuffix(modelBaseInstructions),
          tail: '',
        };
  const personaSplit = splitStablePrefixAndVolatileSuffix(personaPrompt);

  const staticParts = [baseSplit.head.staticPrefix, personaSplit.staticPrefix].filter(Boolean);
  const staticPrefix = staticParts.join('\n\n---\n\n');
  const volatileParts = [
    baseSplit.head.volatileSuffix,
    baseSplit.tail,
    personaSplit.volatileSuffix,
  ].filter(Boolean);
  const volatileSuffix = volatileParts.join('\n\n');
  const prompt = volatileSuffix ? `${staticPrefix}\n\n${volatileSuffix}` : staticPrefix;
  return { prompt, staticPrefix, volatileSuffix };
}

export function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJsonValue);
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) sorted[key] = canonicalizeJsonValue(entry);
    }
    return sorted;
  }
  return value;
}

const byName = (a: PrefixToolDeclaration, b: PrefixToolDeclaration): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/**
 * Deterministic tool declaration ordering: essential tools first (sorted by name),
 * then non-essential tools (sorted by name), with deeply sorted schema keys.
 */
export function canonicalizeDeclarations<T extends PrefixToolDeclaration>(
  declarations: readonly T[]
): T[] {
  const essential: T[] = [];
  const other: T[] = [];
  for (const decl of declarations) {
    const normalized: T = {
      ...decl,
      ...(decl.parameters !== undefined && {
        parameters: canonicalizeJsonValue(decl.parameters),
      }),
      ...(decl.parametersJsonSchema !== undefined && {
        parametersJsonSchema: canonicalizeJsonValue(decl.parametersJsonSchema),
      }),
    };
    if (isEssentialTool(decl.name)) essential.push(normalized);
    else other.push(normalized);
  }
  essential.sort(byName);
  other.sort(byName);
  return [...essential, ...other];
}

function sha256Hex(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Compute a deterministic cache-key fingerprint over canonical tool declarations and static prefix. */
export function computePrefixFingerprint(input: {
  staticPrefix: string;
  declarations: readonly PrefixToolDeclaration[];
}): PrefixFingerprint {
  const canonicalTools = canonicalizeDeclarations(input.declarations);
  const toolsSha256 = sha256Hex(JSON.stringify(canonicalTools));
  const instructionsSha256 = sha256Hex(input.staticPrefix);
  const prefixSha256 = sha256Hex(`${toolsSha256}:${instructionsSha256}`);
  const volatileTokensInPrefix = findVolatileTokens(input.staticPrefix).length;
  return {
    prefixSha256,
    toolsSha256,
    instructionsSha256,
    toolCount: canonicalTools.length,
    staticChars: input.staticPrefix.length,
    volatileTokensInPrefix,
  };
}
