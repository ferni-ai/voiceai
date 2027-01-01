/**
 * Non-Callable Coaching Skill Pack Registry
 *
 * Separates pure conversational coaching guidance from callable LLM tool
 * schemas so voice turns stay KV-cache friendly and tool selection stays
 * focused on genuine external actions and memory queries.
 *
 * @module tools/skills/skill-pack-registry
 */

import type { OntologyDomain } from '../../memory/index.js';

type VoicePacingHint =
  'warm-unhurried' | 'grounded-steady' | 'curious-gentle' | 'encouraging-clear';

export interface CoachingSkillPack {
  readonly id: string;
  readonly domain: string;
  readonly title: string;
  readonly ontologyDomains: readonly OntologyDomain[];
  readonly triggerKeywords: readonly string[];
  readonly emotionalTriggers: readonly string[];
  readonly stancePrompt: string;
  readonly evidenceGuidelines: readonly string[];
  readonly voicePacingHint: VoicePacingHint;
  readonly relatedToolIds?: readonly string[];
}

export interface SkillPackQuery {
  readonly text?: string;
  readonly activeDomains?: readonly OntologyDomain[];
  readonly detectedEmotions?: readonly string[];
  readonly limit?: number;
}

export interface SkillPackMatch {
  readonly pack: CoachingSkillPack;
  readonly score: number;
  readonly matchedSignals: readonly string[];
}

interface SkillPackRegistryStats {
  readonly totalPacks: number;
  readonly domains: readonly string[];
  readonly ontologyCoverage: Readonly<Record<string, number>>;
}

const DEFAULT_MATCH_LIMIT = 2;
const DEFAULT_DELTA_MAX_CHARS = 1_200;
const KEYWORD_WEIGHT = 3;
const EMOTION_WEIGHT = 2.5;
const DOMAIN_WEIGHT = 1.5;

function normalizeTokens(text?: string): ReadonlySet<string> {
  if (!text) return new Set();
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );
}

function validatePack(pack: CoachingSkillPack): void {
  if (!pack.id.trim()) throw new Error('CoachingSkillPack requires a non-empty id');
  if (!pack.domain.trim()) throw new Error(`Skill pack "${pack.id}" requires a non-empty domain`);
  if (!pack.stancePrompt.trim()) {
    throw new Error(`Skill pack "${pack.id}" requires a non-empty stancePrompt`);
  }
  if (pack.ontologyDomains.length === 0) {
    throw new Error(`Skill pack "${pack.id}" requires at least one ontology domain`);
  }
}

function scoreSkillPack(
  pack: CoachingSkillPack,
  lowerText: string,
  tokens: ReadonlySet<string>,
  activeDomains: ReadonlySet<string>,
  emotions: ReadonlySet<string>
): SkillPackMatch | null {
  let score = 0;
  const matchedSignals: string[] = [];

  for (const kw of pack.triggerKeywords) {
    const normalized = kw.toLowerCase();
    const hit = normalized.includes(' ') ? lowerText.includes(normalized) : tokens.has(normalized);
    if (hit) {
      score += KEYWORD_WEIGHT;
      matchedSignals.push(`kw:${normalized}`);
    }
  }

  for (const emo of pack.emotionalTriggers) {
    const normalized = emo.toLowerCase();
    if (emotions.has(normalized) || tokens.has(normalized)) {
      score += EMOTION_WEIGHT;
      matchedSignals.push(`emo:${normalized}`);
    }
  }

  for (const dom of pack.ontologyDomains) {
    if (activeDomains.has(dom)) {
      score += DOMAIN_WEIGHT;
      matchedSignals.push(`domain:${dom}`);
    }
  }

  if (score <= 0) return null;
  return { pack, score: Number(score.toFixed(2)), matchedSignals };
}

export class SkillPackRegistry {
  private readonly packs = new Map<string, CoachingSkillPack>();

  register(pack: CoachingSkillPack): void {
    validatePack(pack);
    this.packs.set(pack.id, pack);
  }

  registerMany(packs: readonly CoachingSkillPack[]): void {
    for (const pack of packs) this.register(pack);
  }

  get(id: string): CoachingSkillPack | undefined {
    return this.packs.get(id);
  }

  getByDomain(domain: string): CoachingSkillPack[] {
    const target = domain.trim().toLowerCase();
    return [...this.packs.values()].filter((p) => p.domain.toLowerCase() === target);
  }

  list(): CoachingSkillPack[] {
    return [...this.packs.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  select(query: SkillPackQuery): SkillPackMatch[] {
    const limit = Math.max(0, Math.min(query.limit ?? DEFAULT_MATCH_LIMIT, 6));
    if (limit === 0) return [];

    const lowerText = (query.text ?? '').toLowerCase();
    const tokens = normalizeTokens(query.text);
    const activeDomains = new Set((query.activeDomains ?? []).map((d) => d.toLowerCase()));
    const emotions = new Set((query.detectedEmotions ?? []).map((e) => e.toLowerCase()));

    const scored: SkillPackMatch[] = [];
    for (const pack of this.packs.values()) {
      const match = scoreSkillPack(pack, lowerText, tokens, activeDomains, emotions);
      if (match) scored.push(match);
    }

    scored.sort((a, b) => b.score - a.score || a.pack.id.localeCompare(b.pack.id));
    return scored.slice(0, limit);
  }

  /** Renders matched packs as a compact per-turn context delta without mutating static prefix. */
  renderContextDelta(
    matches: readonly SkillPackMatch[],
    maxChars = DEFAULT_DELTA_MAX_CHARS
  ): string {
    if (matches.length === 0 || maxChars <= 0) return '';
    const blocks: string[] = [];
    let used = 0;

    for (const { pack } of matches) {
      const toolsHint =
        pack.relatedToolIds !== undefined && pack.relatedToolIds.length > 0
          ? ` | tools: ${pack.relatedToolIds.join(', ')}`
          : '';
      const guidelines = pack.evidenceGuidelines.slice(0, 2).join('; ');
      const line = `[skill:${pack.id} | pacing:${pack.voicePacingHint}${toolsHint}] ${pack.stancePrompt} (${guidelines})`;
      if (used + line.length + 1 > maxChars) {
        if (blocks.length === 0) blocks.push(`${line.slice(0, Math.max(0, maxChars - 3))}...`);
        break;
      }
      blocks.push(line);
      used += line.length + 1;
    }

    return blocks.length > 0 ? `<skill_packs>\n${blocks.join('\n')}\n</skill_packs>` : '';
  }

  getStats(): SkillPackRegistryStats {
    const domains = new Set<string>();
    const ontologyCoverage: Record<string, number> = {};
    for (const pack of this.packs.values()) {
      domains.add(pack.domain);
      for (const dom of pack.ontologyDomains) {
        ontologyCoverage[dom] = (ontologyCoverage[dom] ?? 0) + 1;
      }
    }
    return {
      totalPacks: this.packs.size,
      domains: [...domains].sort(),
      ontologyCoverage,
    };
  }
}
