/**
 * Frontier 2027 Live Turn Directive Builder & Overnight Consolidation Loop
 *
 * Bridges per-user Frontier 2027 cognitive beliefs into live voice coaching
 * turns and nightly sleep-time consolidation without emitting raw PII.
 *
 * @module services/cognitive-loop/live-loop
 */

import {
  runSleepTimeConsolidation,
  type ConsolidationEpisode,
} from '../sleep-consolidation/index.js';
import type {
  CoachingStyleArm,
  CognitivePlaybookEntry,
  DecisionRuleEntry,
  ProspectiveIntentionEntry,
  UserCognitiveState,
} from './cognitive-store.js';

export interface LowUpliftTurnTrace {
  id: string;
  trigger: string;
  styleUsed: CoachingStyleArm;
  upliftDelta: number;
  bargeIn: boolean;
  ruptureDetected: boolean;
  highStress: boolean;
}

export interface LiveTurnCue {
  utteranceText: string;
  domain?: string;
  observedEnergy?: number;
  observedStress?: number;
  observedCognitiveLoad?: number;
  nowIso?: string;
}

export interface FrontierTurnDirective {
  selectedStyle: CoachingStyleArm;
  restraintActive: boolean;
  overloadScore: number;
  matchedPlaybooks: CognitivePlaybookEntry[];
  matchedIntentions: ProspectiveIntentionEntry[];
  matchedDecisionRules: DecisionRuleEntry[];
  promptDirective: string;
}

export interface OvernightConsolidationInput {
  nowIso?: string;
  observedDayEnergy: number;
  observedDayStress: number;
  observedDayCognitiveLoad: number;
  styleFeedback?: Partial<Record<CoachingStyleArm, number>>;
  newPlaybooks?: CognitivePlaybookEntry[];
  newCautions?: string[];
  newIntentions?: ProspectiveIntentionEntry[];
  newDecisionRules?: DecisionRuleEntry[];
  lowUpliftTraces?: LowUpliftTurnTrace[];
}

export interface OvernightConsolidationResult {
  updatedState: UserCognitiveState;
  expiredIntentionsPruned: number;
  distilledTrajectories: number;
  nextDayBrief: string;
}

const STYLE_LABELS: Record<CoachingStyleArm, string> = {
  socratic_question: 'Ask one gentle, thoughtful question instead of lecturing.',
  direct_reframe: 'Offer one calm, direct perspective shift and stop.',
  micro_action: 'Suggest one tiny two-minute next step.',
  warm_validation: 'Acknowledge how heavy this feels before suggesting anything.',
  intentional_silence: 'Keep it brief and calm. Do not add extra nudges or tasks right now.',
};

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
}

function clampSigned(value: number): number {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

function tokenizeLower(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

function hasKeywordOverlap(tokens: Set<string>, phrase: string): boolean {
  for (const t of tokenizeLower(phrase)) {
    if (tokens.has(t)) return true;
  }
  return false;
}

function selectCoachingStyle(
  styleUplift: Record<CoachingStyleArm, number>,
  restraintActive: boolean
): CoachingStyleArm {
  if (restraintActive) {
    return styleUplift.warm_validation > styleUplift.intentional_silence + 0.15
      ? 'warm_validation'
      : 'intentional_silence';
  }
  let selected: CoachingStyleArm = 'micro_action';
  let bestScore = -Infinity;
  for (const arm of Object.keys(styleUplift) as CoachingStyleArm[]) {
    if (arm === 'intentional_silence') continue;
    if (styleUplift[arm] > bestScore) {
      bestScore = styleUplift[arm];
      selected = arm;
    }
  }
  return selected;
}

/**
 * Selects the optimal coaching style and constructs a concise voice prompt
 * directive from the user's persisted cognitive state and current turn cue.
 */
export function buildFrontierTurnDirective(
  state: UserCognitiveState,
  cue: LiveTurnCue
): FrontierTurnDirective {
  const nowMs = Date.parse(cue.nowIso ?? new Date().toISOString()) || Date.now();
  const energy = clamp01(cue.observedEnergy ?? state.fastState.energy);
  const stress = clamp01(cue.observedStress ?? state.fastState.stress);
  const load = clamp01(cue.observedCognitiveLoad ?? state.fastState.cognitiveLoad);

  const overloadScore = Number(
    clamp01(0.45 * stress + 0.35 * load + 0.2 * (1 - energy)).toFixed(4)
  );
  const restraintActive = overloadScore >= 0.72;
  const selectedStyle = selectCoachingStyle(state.styleUplift, restraintActive);

  const tokens = tokenizeLower(cue.utteranceText);
  const lowerUtterance = cue.utteranceText.toLowerCase();
  const normalizedDomain = (cue.domain ?? '').trim().toLowerCase();

  const matchedPlaybooks = state.playbooks
    .filter((p) => p.confidence >= 0.5 && hasKeywordOverlap(tokens, p.trigger))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 2);

  const matchedIntentions = restraintActive
    ? []
    : state.intentions
        .filter((i) => {
          const expMs = Date.parse(i.expiresAtIso);
          if (Number.isFinite(expMs) && expMs < nowMs) return false;
          return i.cueKeywords.some((kw) => lowerUtterance.includes(kw.toLowerCase()));
        })
        .sort((a, b) => b.priority - a.priority)
        .slice(0, 2);

  const matchedDecisionRules = state.decisionRules
    .filter(
      (d) =>
        (normalizedDomain.length > 0 && d.domain === normalizedDomain) ||
        hasKeywordOverlap(tokens, `${d.domain} ${d.lesson}`)
    )
    .sort((a, b) => b.regretRisk - a.regretRisk)
    .slice(0, 2);

  const parts: string[] = [STYLE_LABELS[selectedStyle]];
  if (restraintActive) {
    parts.push(
      'User is currently carrying high cognitive load or stress. Protect their bandwidth.'
    );
  }
  for (const pb of matchedPlaybooks) parts.push(`Personal playbook: ${pb.rule}`);
  for (const intent of matchedIntentions) parts.push(`Timely reminder: ${intent.prompt}`);
  for (const dr of matchedDecisionRules) {
    parts.push(`Past ${dr.horizonDays}-day lesson (${dr.domain}): ${dr.lesson}`);
  }
  if (state.cautions.length > 0 && restraintActive) {
    parts.push(`Avoid: ${state.cautions[0]}`);
  }

  return {
    selectedStyle,
    restraintActive,
    overloadScore,
    matchedPlaybooks,
    matchedIntentions,
    matchedDecisionRules,
    promptDirective: parts.join(' ').slice(0, 800),
  };
}

function mergeById<T extends { id: string }>(existing: T[], incoming: T[] | undefined): T[] {
  const map = new Map<string, T>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming ?? []) map.set(item.id, item);
  return [...map.values()];
}

/**
 * Runs nightly sleep-time consolidation over a user's cognitive state.
 */
export function applyOvernightLoopConsolidation(
  state: UserCognitiveState,
  input: OvernightConsolidationInput
): OvernightConsolidationResult {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const dayEnergy = clamp01(input.observedDayEnergy);
  const dayStress = clamp01(input.observedDayStress);
  const dayLoad = clamp01(input.observedDayCognitiveLoad);

  const slowAlpha = 0.12;
  const fastAlpha = 0.55;
  const blend = (prev: number, next: number, alpha: number) =>
    Number(((1 - alpha) * prev + alpha * next).toFixed(4));

  const slowBaseline = {
    energy: blend(state.slowBaseline.energy, dayEnergy, slowAlpha),
    stress: blend(state.slowBaseline.stress, dayStress, slowAlpha),
    cognitiveLoad: blend(state.slowBaseline.cognitiveLoad, dayLoad, slowAlpha),
  };
  const fastState = {
    energy: blend(state.fastState.energy, dayEnergy, fastAlpha),
    stress: blend(state.fastState.stress, dayStress, fastAlpha),
    cognitiveLoad: blend(state.fastState.cognitiveLoad, dayLoad, fastAlpha),
  };

  const stt =
    input.lowUpliftTraces && input.lowUpliftTraces.length > 0
      ? runSleepTimeConsolidation(
          input.lowUpliftTraces
            .filter((t) => t.trigger.trim().length > 0)
            .map((t, idx): ConsolidationEpisode => ({
              id: t.id,
              triggerKey: t.trigger,
              triggerLabel: t.trigger.trim().slice(0, 100),
              steps: [],
              toneUsed: t.styleUsed,
              outcome: clampSigned(t.upliftDelta),
              observedDist: {
                stressed: t.highStress ? 0.8 : 0.3,
                steady: t.highStress ? 0.2 : 0.7,
              },
              timestampMs: nowMs + idx,
              bargeIn: t.bargeIn,
              ruptureDetected: t.ruptureDetected,
              highStress: t.highStress,
            })),
          { expectedDist: { stressed: 0.25, steady: 0.75 } }
        )
      : null;

  const sttPlaybooks: CognitivePlaybookEntry[] = (stt?.cautionLessons ?? []).map((lesson) => ({
    id: `stt-${lesson.triggerKey}-${lesson.avoidTone}`.slice(0, 64),
    trigger: lesson.triggerLabel,
    rule: lesson.counterfactualRule,
    confidence: lesson.confidence,
  }));
  const sttCautions = (stt?.cautionLessons ?? []).map((lesson) => lesson.lesson);

  const styleUplift: Record<CoachingStyleArm, number> = { ...state.styleUplift };
  const mergedStyleFeedback: Partial<Record<CoachingStyleArm, number>> = {
    ...(stt?.styleFeedback as Partial<Record<CoachingStyleArm, number>> | undefined),
    ...(input.styleFeedback ?? {}),
  };
  for (const arm of Object.keys(styleUplift) as CoachingStyleArm[]) {
    const obs = mergedStyleFeedback[arm];
    if (typeof obs === 'number' && Number.isFinite(obs)) {
      styleUplift[arm] = Number(clampSigned(0.75 * styleUplift[arm] + 0.25 * obs).toFixed(4));
    }
  }

  const playbooks = mergeById(state.playbooks, [...sttPlaybooks, ...(input.newPlaybooks ?? [])])
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 24);

  const cautions = [...new Set([...state.cautions, ...sttCautions, ...(input.newCautions ?? [])])]
    .filter((c) => c.trim().length > 0)
    .slice(0, 16);

  const activeIntentions: ProspectiveIntentionEntry[] = [];
  let expiredIntentionsPruned = 0;
  for (const intent of mergeById(state.intentions, input.newIntentions)) {
    const expMs = Date.parse(intent.expiresAtIso);
    if (Number.isFinite(expMs) && expMs < nowMs) {
      expiredIntentionsPruned += 1;
    } else {
      activeIntentions.push(intent);
    }
  }
  activeIntentions.sort((a, b) => b.priority - a.priority);

  const decisionRules = mergeById(state.decisionRules, input.newDecisionRules)
    .sort((a, b) => b.regretRisk - a.regretRisk)
    .slice(0, 24);

  const topStyle = selectCoachingStyle(styleUplift, false);
  const recoveryNote =
    fastState.stress >= 0.7 || fastState.energy <= 0.35
      ? 'Start gently today and protect recovery blocks.'
      : 'Energy looks steady for one focused deep-work block.';

  const nextDayBrief = `${recoveryNote} Lead with ${topStyle.replace(/_/g, ' ')}. Active playbooks: ${playbooks.length}. Armed reminders: ${activeIntentions.length}.`;

  return {
    updatedState: {
      schemaVersion: 1,
      userId: state.userId,
      updatedAtIso: nowIso,
      lastSleepRunIso: nowIso,
      slowBaseline,
      fastState,
      styleUplift,
      playbooks,
      cautions,
      intentions: activeIntentions.slice(0, 24),
      decisionRules,
      nextDayBrief,
    },
    expiredIntentionsPruned,
    distilledTrajectories: stt?.cautionLessons.length ?? 0,
    nextDayBrief,
  };
}
