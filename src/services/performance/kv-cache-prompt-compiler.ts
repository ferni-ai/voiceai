/**
 * Prefix-Stable KV-Cache Prompt Compiler.
 *
 * Separates LLM prompt assembly into three strictly ordered tiers designed to
 * achieve >85% Vertex context-cache hit rates:
 *   1. Static Persona + Tool Schema Prefix (canonicalized, immutable per version)
 *   2. Session-Stable User Profile Block (canonicalized, pinned per call session)
 *   3. Compact Per-Turn Delta (strictly after the KV-cache breakpoint)
 *
 * Tracks prefix stability and cached-token ratio across turns per session
 * without storing raw transcripts or PII.
 *
 * @module services/performance/kv-cache-prompt-compiler
 */

export interface KvCachePromptInput {
  readonly sessionId: string;
  readonly personaVersion: string;
  readonly staticPersonaPrompt: string;
  readonly toolSchemaSignatures?: readonly string[];
  readonly sessionProfileFacts: Readonly<Record<string, string>>;
  readonly turnDelta: string;
}

interface CompiledKvPrompt {
  readonly staticPrefixHash: string;
  readonly cacheablePrefixHash: string;
  readonly cacheablePrefixTokens: number;
  readonly turnDeltaTokens: number;
  readonly cachedTokenRatio: number;
  readonly compiledPrompt: string;
  readonly cacheBreakpointOffset: number;
}

interface KvCacheSessionStats {
  readonly sessionId: string;
  readonly turnsCompiled: number;
  readonly prefixHits: number;
  readonly hitRate: number;
  readonly avgCachedTokenRatio: number;
  readonly lastBustReason: 'none' | 'cold_start' | 'static_prefix_changed' | 'profile_mutated';
}

interface SessionCacheTrack {
  lastStaticHash: string;
  lastPrefixHash: string;
  turns: number;
  hits: number;
  sumCachedRatio: number;
  lastBustReason: KvCacheSessionStats['lastBustReason'];
}

const MAX_TRACKED_SESSIONS = 256;

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/** Deterministic 64-bit-wide hex fingerprint (dual independent FNV-1a lanes). */
function fingerprint64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 2246822519);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function canonicalizeProfile(facts: Readonly<Record<string, string>>): string {
  const keys = Object.keys(facts).sort();
  if (keys.length === 0) return '';
  return keys.map((k) => `${k.trim()}: ${facts[k].trim()}`).join('\n');
}

/**
 * Compile a prompt into strictly prefix-stable cacheable prefix + compact turn
 * delta, computing deterministic cache hashes and token-ratio telemetry.
 */
export function compilePrefixStablePrompt(input: KvCachePromptInput): CompiledKvPrompt {
  const sortedTools = [...(input.toolSchemaSignatures ?? [])].map((t) => t.trim()).sort();
  const staticBlock = [
    `[PERSONA_V:${input.personaVersion.trim()}]`,
    input.staticPersonaPrompt.trim(),
    ...(sortedTools.length > 0 ? [`[TOOLS]\n${sortedTools.join('\n')}`] : []),
  ].join('\n\n');

  const profileBlock = canonicalizeProfile(input.sessionProfileFacts);
  const cacheablePrefix = profileBlock
    ? `${staticBlock}\n\n[SESSION_PROFILE]\n${profileBlock}`
    : staticBlock;

  const delta = input.turnDelta.trim();
  const separator = '\n\n[TURN_DELTA]\n';
  const compiledPrompt = `${cacheablePrefix}${separator}${delta}`;

  const cacheablePrefixTokens = estimateTokens(cacheablePrefix);
  const turnDeltaTokens = estimateTokens(delta);
  const totalTokens = Math.max(1, cacheablePrefixTokens + turnDeltaTokens);

  return {
    staticPrefixHash: fingerprint64(staticBlock),
    cacheablePrefixHash: fingerprint64(cacheablePrefix),
    cacheablePrefixTokens,
    turnDeltaTokens,
    cachedTokenRatio: round4(cacheablePrefixTokens / totalTokens),
    compiledPrompt,
    cacheBreakpointOffset: cacheablePrefix.length,
  };
}

class KvCacheStabilityTracker {
  private readonly sessions = new Map<string, SessionCacheTrack>();

  record(sessionId: string, compiled: CompiledKvPrompt): KvCacheSessionStats {
    const existing = this.sessions.get(sessionId);
    if (!existing) {
      if (this.sessions.size >= MAX_TRACKED_SESSIONS) {
        const oldestKey = this.sessions.keys().next().value;
        if (oldestKey !== undefined) this.sessions.delete(oldestKey);
      }
      const created: SessionCacheTrack = {
        lastStaticHash: compiled.staticPrefixHash,
        lastPrefixHash: compiled.cacheablePrefixHash,
        turns: 1,
        hits: 0,
        sumCachedRatio: compiled.cachedTokenRatio,
        lastBustReason: 'cold_start',
      };
      this.sessions.set(sessionId, created);
      return this.toStats(sessionId, created);
    }

    existing.turns += 1;
    existing.sumCachedRatio += compiled.cachedTokenRatio;

    if (existing.lastPrefixHash === compiled.cacheablePrefixHash) {
      existing.hits += 1;
      existing.lastBustReason = 'none';
    } else if (existing.lastStaticHash !== compiled.staticPrefixHash) {
      existing.lastBustReason = 'static_prefix_changed';
    } else {
      existing.lastBustReason = 'profile_mutated';
    }

    existing.lastStaticHash = compiled.staticPrefixHash;
    existing.lastPrefixHash = compiled.cacheablePrefixHash;
    return this.toStats(sessionId, existing);
  }

  reset(): void {
    this.sessions.clear();
  }

  private toStats(sessionId: string, track: SessionCacheTrack): KvCacheSessionStats {
    const warmTurns = Math.max(0, track.turns - 1);
    return {
      sessionId,
      turnsCompiled: track.turns,
      prefixHits: track.hits,
      hitRate: warmTurns === 0 ? 0 : round4(track.hits / warmTurns),
      avgCachedTokenRatio: round4(track.sumCachedRatio / track.turns),
      lastBustReason: track.lastBustReason,
    };
  }
}

const defaultTracker = new KvCacheStabilityTracker();

export function getKvCacheStabilityTracker(): KvCacheStabilityTracker {
  return defaultTracker;
}
