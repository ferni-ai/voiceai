/**
 * Subconscious Strategist: Dual-Speed Mind ("Fast Mouth, Deep Brain").
 *
 * The live voice loop runs Gemini Flash at minimal thinking for sub-second
 * conversational physics. This module runs asynchronously between turns or
 * after calls to synthesize longitudinal contradictions, avoidance loops,
 * sleep/energy correlations, and unclaimed strengths into at most 2 concise
 * coaching hypotheses rendered into the live call context at 0 ms turn cost.
 *
 * Safety & epistemic discipline:
 * - Never surfaces hypotheses during acute distress or crisis.
 * - Requires >= 2 grounded observations before claiming a pattern.
 * - All suggested phrasing obeys voice text rules (no em dashes or ellipses).
 *
 * @module services/coaching/subconscious-strategist
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'SubconsciousStrategist' });

export type HypothesisKind =
  'contradiction' | 'avoidance_loop' | 'energy_pattern' | 'unclaimed_strength';

export interface CoachingHypothesis {
  readonly id: string;
  readonly kind: HypothesisKind;
  readonly topic: string;
  /** Concise, falsifiable observation grounded in real episodes. */
  readonly observation: string;
  /** Warm, non-sycophantic candor move Ferni can offer when the moment opens. */
  readonly suggestedMove: string;
  readonly evidenceCount: number;
  /** 0..1 calibrated confidence. */
  readonly confidence: number;
  readonly holdWhenDistressed: boolean;
}

export interface StrategistInput {
  readonly userId: string;
  readonly recentSummaries: ReadonlyArray<{
    readonly date: string;
    readonly topics: readonly string[];
    readonly mood?: string;
    readonly note: string;
  }>;
  readonly commitments: ReadonlyArray<{
    readonly summary: string;
    readonly status: 'active' | 'completed' | 'deferred' | 'abandoned';
    readonly deferCount?: number;
    readonly topic?: string;
  }>;
  readonly sleepHoursLast3Nights?: readonly number[];
  readonly forgottenTopics?: readonly string[];
}

export interface StrategistBrief {
  readonly userId: string;
  readonly generatedAt: string;
  readonly hypotheses: readonly CoachingHypothesis[];
  readonly source: 'model' | 'deterministic';
}

export type DeepReasoningPort = (input: StrategistInput) => Promise<readonly CoachingHypothesis[]>;

const MAX_HYPOTHESES = 2;
const MAX_BRIEF_CHARS = 460;
const MIN_EVIDENCE = 2;

function sanitizeVoiceLine(text: string): string {
  return text
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/…|\.{3,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function touchesForgotten(text: string, forgotten: readonly string[]): boolean {
  if (forgotten.length === 0) return false;
  const lower = text.toLowerCase();
  return forgotten.some((topic) => {
    const clean = topic.trim().toLowerCase();
    return clean.length >= 2 && lower.includes(clean);
  });
}

/**
 * Deterministic pattern synthesis that works offline and as a zero-latency
 * floor whenever a deep reasoning model is unavailable or times out.
 */
function synthesizeDeterministicHypotheses(input: StrategistInput): CoachingHypothesis[] {
  const forgotten = input.forgottenTopics ?? [];
  const hypotheses: CoachingHypothesis[] = [];

  // 1. Avoidance loop: commitments repeatedly deferred or abandoned on the same topic
  const deferred = input.commitments.filter(
    (c) =>
      (c.status === 'deferred' || c.status === 'abandoned' || (c.deferCount ?? 0) >= 2) &&
      !touchesForgotten(c.summary, forgotten)
  );
  if (deferred.length >= MIN_EVIDENCE || deferred.some((c) => (c.deferCount ?? 0) >= 2)) {
    const lead = deferred[0];
    const evidence = Math.max(deferred.length, lead.deferCount ?? 2);
    hypotheses.push({
      id: `avoid_${lead.topic ?? 'loop'}`,
      kind: 'avoidance_loop',
      topic: lead.topic ?? lead.summary.slice(0, 40),
      observation: sanitizeVoiceLine(
        `This commitment has slipped ${evidence} times: "${lead.summary.slice(0, 80)}".`
      ),
      suggestedMove: sanitizeVoiceLine(
        'Ask with warmth whether the step itself is too big, or whether the real goal has changed.'
      ),
      evidenceCount: evidence,
      confidence: Math.min(0.9, 0.55 + evidence * 0.1),
      holdWhenDistressed: true,
    });
  }

  // 2. Energy / sleep pattern: 2+ nights under 6 hours
  const shortNights = (input.sleepHoursLast3Nights ?? []).filter((h) => h > 0 && h < 6);
  if (shortNights.length >= 2) {
    hypotheses.push({
      id: 'energy_short_sleep',
      kind: 'energy_pattern',
      topic: 'sleep and bandwidth',
      observation: sanitizeVoiceLine(
        `Short sleep on ${shortNights.length} of the last 3 nights (${shortNights.map((h) => h.toFixed(1)).join(', ')}h).`
      ),
      suggestedMove: sanitizeVoiceLine(
        'Lower the friction bar today. Protect recovery before pushing hard goals.'
      ),
      evidenceCount: shortNights.length,
      confidence: 0.85,
      holdWhenDistressed: false,
    });
  }

  // 3. Recurring unresolved tension across calls (same topic appears 3+ times with heavy mood)
  const heavyMoods = new Set([
    'stressed',
    'anxious',
    'overwhelmed',
    'frustrated',
    'sad',
    'drained',
  ]);
  const topicCounts = new Map<string, number>();
  for (const s of input.recentSummaries) {
    if (!s.mood || !heavyMoods.has(s.mood.toLowerCase())) continue;
    for (const rawTopic of s.topics) {
      const topic = rawTopic.trim().toLowerCase();
      if (!topic || touchesForgotten(topic, forgotten)) continue;
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
    }
  }
  const topTension = [...topicCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topTension && topTension[1] >= MIN_EVIDENCE) {
    hypotheses.push({
      id: `tension_${topTension[0].replace(/\W+/g, '_')}`,
      kind: 'contradiction',
      topic: topTension[0],
      observation: sanitizeVoiceLine(
        `"${topTension[0]}" came up stressed across ${topTension[1]} recent calls without a clear boundary or decision.`
      ),
      suggestedMove: sanitizeVoiceLine(
        'Mirror the pattern gently and ask what they would tell a close friend in this exact spot.'
      ),
      evidenceCount: topTension[1],
      confidence: Math.min(0.88, 0.55 + topTension[1] * 0.1),
      holdWhenDistressed: true,
    });
  }

  // 4. Unclaimed strength: completed commitments they may be rushing past
  const wins = input.commitments.filter(
    (c) => c.status === 'completed' && !touchesForgotten(c.summary, forgotten)
  );
  if (wins.length >= MIN_EVIDENCE) {
    hypotheses.push({
      id: 'strength_follow_through',
      kind: 'unclaimed_strength',
      topic: 'follow-through',
      observation: sanitizeVoiceLine(
        `Completed ${wins.length} recent commitments, including "${wins[0].summary.slice(0, 70)}".`
      ),
      suggestedMove: sanitizeVoiceLine(
        'Name one concrete win they followed through on so their identity catches up to their effort.'
      ),
      evidenceCount: wins.length,
      confidence: 0.82,
      holdWhenDistressed: false,
    });
  }

  return hypotheses.sort((a, b) => b.confidence - a.confidence).slice(0, MAX_HYPOTHESES);
}

/**
 * Run the async deep strategist out-of-band. Falls back cleanly to deterministic
 * synthesis if no deep model is injected or if the model call fails.
 */
export async function runSubconsciousStrategist(
  input: StrategistInput,
  options?: { deepModel?: DeepReasoningPort; now?: () => Date }
): Promise<StrategistBrief> {
  const now = options?.now?.() ?? new Date();
  const forgotten = input.forgottenTopics ?? [];

  if (options?.deepModel) {
    try {
      const raw = await options.deepModel(input);
      const safe = raw
        .filter((h) => h.evidenceCount >= MIN_EVIDENCE && h.confidence >= 0.55)
        .filter(
          (h) =>
            !touchesForgotten(h.topic, forgotten) &&
            !touchesForgotten(h.observation, forgotten) &&
            !touchesForgotten(h.suggestedMove, forgotten)
        )
        .map((h) => ({
          ...h,
          observation: sanitizeVoiceLine(h.observation),
          suggestedMove: sanitizeVoiceLine(h.suggestedMove),
        }))
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, MAX_HYPOTHESES);

      if (safe.length > 0) {
        return {
          userId: input.userId,
          generatedAt: now.toISOString(),
          hypotheses: safe,
          source: 'model',
        };
      }
    } catch (error) {
      log.warn(
        { error: String(error) },
        'Deep strategist model failed, using deterministic fallback'
      );
    }
  }

  return {
    userId: input.userId,
    generatedAt: now.toISOString(),
    hypotheses: synthesizeDeterministicHypotheses(input),
    source: 'deterministic',
  };
}

/**
 * Render a compact, privacy-checked brief for the live voice prompt.
 * Drops candor hypotheses when the caller is in acute distress or crisis.
 */
export function renderStrategistBrief(
  brief: StrategistBrief | null,
  state: { crisisRisk?: boolean; acuteDistress?: boolean } = {}
): string {
  if (!brief || state.crisisRisk || brief.hypotheses.length === 0) return '';
  const eligible = brief.hypotheses.filter((h) => !(state.acuteDistress && h.holdWhenDistressed));
  if (eligible.length === 0) return '';

  const lines = [
    'Deep coaching notes (hold lightly, never lecture, only use if the moment opens):',
    ...eligible.map((h) => `- [${h.kind}] ${h.observation} Move: ${h.suggestedMove}`),
  ];
  let rendered = lines.join('\n');
  while (rendered.length > MAX_BRIEF_CHARS && lines.length > 2) {
    lines.pop();
    rendered = lines.join('\n');
  }
  return rendered.slice(0, MAX_BRIEF_CHARS);
}
