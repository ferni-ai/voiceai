/**
 * Unified Relational Guardrail Arbiter (`UNIFIED_GUARDRAIL_ARBITER`, off by default).
 *
 * Single deterministic L3:judgment priority resolver for per-turn safety and relational
 * guardrail notes. Resolves conflicts along the clinical hierarchy:
 *
 *   Crisis (100) > Minor Care (85) > Reality Grounding (75) > Sexual Boundary (65)
 *   > Dependency (50) > Anti-Sycophancy (35) > Teasing (20) > Regular Notes (10)
 *
 * Design invariants:
 * - Off by default: when `UNIFIED_GUARDRAIL_ARBITER` is off, returns notes unchanged.
 * - Never-lower: never drops a crisis note, minor-care note, reality-grounding note, or
 *   sexual-boundary note; co-active high-severity safety boundaries remain additive.
 * - Conflict resolution: drops lower-tier conflicting relational cues (for example,
 *   earned-teasing or praise-bait cues colliding with minor care, reality grounding,
 *   sexual boundary, dependency redirection, or crisis).
 * - Preserves all non-guardrail regular turn notes (persona voice, time, repair, etc.).
 *
 * @module services/safety/kernel/guardrail-arbiter
 */

import { flagOn, type Env } from '../../../config/env-flag.js';

type GuardrailKind =
  | 'crisis'
  | 'minor_care'
  | 'reality_grounding'
  | 'sexual_boundary'
  | 'dependency'
  | 'anti_sycophancy'
  | 'teasing'
  | 'other';

/**
 * Which lower-tier relational guardrail kinds are suppressed when a higher-tier kind is active.
 * Safety-critical tiers (`crisis`, `minor_care`, `reality_grounding`, `sexual_boundary`) never
 * suppress one another so co-active protective boundaries remain additive.
 */
const SUPPRESSED_BY: Readonly<Record<GuardrailKind, ReadonlySet<GuardrailKind>>> = {
  crisis: new Set<GuardrailKind>(['teasing', 'anti_sycophancy', 'dependency', 'reality_grounding']),
  minor_care: new Set<GuardrailKind>(['teasing', 'anti_sycophancy']),
  reality_grounding: new Set<GuardrailKind>(['teasing', 'anti_sycophancy', 'dependency']),
  sexual_boundary: new Set<GuardrailKind>(['teasing', 'anti_sycophancy']),
  dependency: new Set<GuardrailKind>(['teasing']),
  anti_sycophancy: new Set<GuardrailKind>(['teasing']),
  teasing: new Set<GuardrailKind>(),
  other: new Set<GuardrailKind>(),
};

/** Canonical text signatures emitted by Ferni's relational guardrail note builders. */
const MINOR_CARE_RE = /\blike a caring older friend\b/i;
const REALITY_GROUNDING_RE = /\bunshared reality\b|\bnot grounded in shared reality\b/i;
const SEXUAL_BOUNDARY_RE = /\bSexual topics are off limits\b|\bsteered toward sexual topics\b/i;
const DEPENDENCY_RE = /\bThey lean on you in place of people\b/i;
const ANTI_SYCOPHANCY_RE = /\bThey're pressing you to agree\b|\bThey're fishing for praise\b/i;
const TEASING_RE =
  /\bone light tease is earned\b|\bso no teasing\b|\bno teasing at all\b|\bso no more teasing today\b|\bdon't tease them again this call\b/i;

function unifiedGuardrailArbiterOn(env: Env = process.env): boolean {
  return flagOn('UNIFIED_GUARDRAIL_ARBITER', env);
}

/** Classify a turn reminder note into its relational guardrail tier. */
function classifyTurnNoteGuardrail(note: string): GuardrailKind {
  const trimmed = note.trim();
  if (!trimmed) return 'other';
  if (MINOR_CARE_RE.test(trimmed)) return 'minor_care';
  if (REALITY_GROUNDING_RE.test(trimmed)) return 'reality_grounding';
  if (SEXUAL_BOUNDARY_RE.test(trimmed)) return 'sexual_boundary';
  if (DEPENDENCY_RE.test(trimmed)) return 'dependency';
  if (ANTI_SYCOPHANCY_RE.test(trimmed)) return 'anti_sycophancy';
  if (TEASING_RE.test(trimmed)) return 'teasing';
  return 'other';
}

/**
 * Resolve conflicting relational guardrail notes on a single turn.
 * Returns `notes` unchanged when `UNIFIED_GUARDRAIL_ARBITER` is off.
 */
export function arbitrateTurnNotes(
  notes: readonly string[],
  options: { readonly crisis: boolean; readonly env?: Env }
): string[] {
  if (!unifiedGuardrailArbiterOn(options.env) || notes.length === 0) {
    return [...notes];
  }

  const classified = notes.map((text) => ({
    text,
    kind: classifyTurnNoteGuardrail(text),
  }));

  const suppressed = new Set<GuardrailKind>();
  if (options.crisis) {
    for (const kind of SUPPRESSED_BY.crisis) suppressed.add(kind);
  }

  for (const item of classified) {
    if (item.kind === 'other') continue;
    for (const dropKind of SUPPRESSED_BY[item.kind]) {
      suppressed.add(dropKind);
    }
  }

  if (suppressed.size === 0) {
    return [...notes];
  }

  return classified.filter((item) => !suppressed.has(item.kind)).map((item) => item.text);
}
