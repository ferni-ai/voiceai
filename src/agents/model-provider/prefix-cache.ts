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

const log = createLogger({ module: 'PrefixCache' });

type Env = Record<string, string | undefined>;

export interface PrefixToolDeclaration {
  name: string;
  description?: string;
  parameters?: unknown;
  parametersJsonSchema?: unknown;
}

type VolatileTokenCategory =
  | 'iso_timestamp'
  | 'epoch_ms'
  | 'clock_time'
  | 'calendar_date_banner'
  | 'turn_id'
  | 'uuid'
  | 'live_metrics';

interface VolatileTokenMatch {
  readonly category: VolatileTokenCategory;
  readonly index: number;
  readonly length: number;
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

const VOLATILE_PATTERNS: ReadonlyArray<{
  readonly category: VolatileTokenCategory;
  readonly pattern: RegExp;
}> = [
  {
    category: 'iso_timestamp',
    pattern: /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?\b/g,
  },
  {
    category: 'epoch_ms',
    pattern: /\b(?:timestamp|epoch|nowMs|createdAt|updatedAt)\s*[:=]\s*\d{10,13}\b/gi,
  },
  { category: 'clock_time', pattern: /\b(?:1[0-2]|0?[1-9]):[0-5]\d\s*(?:AM|PM)\b/gi },
  {
    category: 'calendar_date_banner',
    pattern: /\b(?:Today is|For the caller it's|Current Date & Time)\b/gi,
  },
  {
    category: 'turn_id',
    pattern:
      /\b(?:turn[_-]?id|speech[_-]?id|request[_-]?id|session[_-]?id|call[_-]?id|trace[_-]?id|nonce|random[_-]?id)\s*[:=]\s*[A-Za-z0-9._-]{4,}\b/gi,
  },
  {
    category: 'uuid',
    pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi,
  },
  {
    category: 'live_metrics',
    pattern: /\[(?:TURN_METRICS|LIVE_METRICS|LIVE_CONTEXT|TURN_CONTEXT)\b/gi,
  },
];

const VOLATILE_HEADING =
  /^#{1,3}\s+(?:Current Date & Time|Who You(?:'re| Are) Talking To|Where They Are|Texts you sent them before this call|Your Notes On This Caller|What You Keep From This Call|Live Turn|Active Session|Turn (?:Context|State)|Live Metrics)\b/i;
const TURN_CONTEXT_PREFIX = '[Background on what they said just above';

export function cacheWarmPrimaryEnabled(env: Env = process.env): boolean {
  return flagOn('CACHE_WARM_PRIMARY', env);
}

/** Scan text for volatile tokens that would break prompt-prefix caching. Returns spans only (never raw text). */
export function findVolatileTokens(text: string): VolatileTokenMatch[] {
  if (!text) return [];
  const matches: VolatileTokenMatch[] = [];
  for (const { category, pattern } of VOLATILE_PATTERNS) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      matches.push({ category, index: m.index, length: m[0].length });
    }
  }
  return matches.sort((a, b) => a.index - b.index);
}

function isVolatileBlock(block: string): boolean {
  const trimmed = block.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith(TURN_CONTEXT_PREFIX)) return true;
  if (VOLATILE_HEADING.test(trimmed)) return true;
  return false;
}

/**
 * Separate immutable static prefix text from turn/call-volatile sections or lines.
 * Preserves section order within each half while ensuring zero volatile tokens stay in staticPrefix.
 */
export function splitStablePrefixAndVolatileSuffix(text: string): PrefixSplitResult {
  const trimmed = text.trim();
  if (!trimmed) return { staticPrefix: '', volatileSuffix: '', relocatedCount: 0 };

  const blocks = trimmed.split(/\n{2,}/);
  const staticBlocks: string[] = [];
  const volatileBlocks: string[] = [];
  const categories = new Set<VolatileTokenCategory>();
  let relocatedCount = 0;
  let inVolatileSection = false;

  for (const rawBlock of blocks) {
    const block = rawBlock.trim();
    if (!block) continue;
    if (block === '---') {
      if (inVolatileSection) {
        // Keep volatile tail sticky across section dividers so unheaded per-caller
        // context after a volatile heading never leaks back into staticPrefix.
        volatileBlocks.push(block);
      } else if (staticBlocks.length > 0) {
        staticBlocks.push(block);
      }
      continue;
    }
    if (isVolatileBlock(block)) {
      if (staticBlocks[staticBlocks.length - 1] === '---') staticBlocks.pop();
      inVolatileSection = true;
      volatileBlocks.push(block);
      relocatedCount += 1;
      for (const m of findVolatileTokens(block)) categories.add(m.category);
      continue;
    }
    if (inVolatileSection && !/^#{1,3}\s+/.test(block)) {
      volatileBlocks.push(block);
      continue;
    }
    inVolatileSection = false;

    const blockMatches = findVolatileTokens(block);
    if (blockMatches.length === 0) {
      staticBlocks.push(block);
      continue;
    }
    const keptLines: string[] = [];
    const movedLines: string[] = [];
    for (const line of block.split('\n')) {
      const lineMatches = findVolatileTokens(line);
      if (lineMatches.length > 0 || line.trim().startsWith(TURN_CONTEXT_PREFIX)) {
        movedLines.push(line);
        relocatedCount += lineMatches.length || 1;
        for (const m of lineMatches) categories.add(m.category);
      } else {
        keptLines.push(line);
      }
    }
    if (keptLines.length > 0) staticBlocks.push(keptLines.join('\n'));
    if (movedLines.length > 0) volatileBlocks.push(movedLines.join('\n'));
  }

  if (relocatedCount > 0) {
    log.warn(
      { relocatedCount, categories: [...categories].sort() },
      'Relocated volatile tokens out of cacheable prefix'
    );
  }

  return {
    staticPrefix: staticBlocks.join('\n\n').trim(),
    volatileSuffix: volatileBlocks.join('\n\n').trim(),
    relocatedCount,
  };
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
