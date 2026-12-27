/**
 * Continuous Global Workspace Theory (GWT) Competition & Ignition Engine
 *
 * Pure L3 domain model implementing Baars / Dehaene Global Workspace dynamics:
 * - Multiple specialist modules (`somatic`, `calendar`, `ambient`, `goal`) emit
 *   candidate workspace proposals from real `AmbientState` + `UserCognitiveState`.
 * - Dynamic ignition threshold rises under high stress, DND/focus/meeting
 *   boundaries, and broadcast refractory windows.
 * - Winner-take-all lateral inhibition grants at most ONE conscious broadcast
 *   slot while holding runners-up in a decaying subconscious buffer.
 *
 * Pure module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/sentient-mind/gwt-competition
 */

import type { AmbientState } from '../ambient-mode/types.js';
import type { ProspectiveIntentionEntry } from '../cognitive-loop/index.js';
import { evaluateSurpriseGate } from '../sleep-consolidation/index.js';

type SpecialistKind = 'somatic' | 'calendar' | 'ambient' | 'goal';

interface WorkspaceProposal {
  readonly id: string;
  readonly specialist: SpecialistKind;
  readonly summary: string;
  readonly salience: number;
  readonly urgency: number;
  readonly cueKeywords: readonly string[];
  readonly createdAtIso: string;
}

interface ScoredProposal extends WorkspaceProposal {
  readonly ignitionEnergy: number;
}

export interface GlobalWorkspaceSnapshot {
  readonly schemaVersion: 1;
  readonly updatedAtIso: string;
  readonly ignitionThreshold: number;
  readonly ignited: ScoredProposal | null;
  readonly subconsciousBuffer: readonly ScoredProposal[];
  readonly lastBroadcastIso: string | null;
  readonly totalIgnitions: number;
}

interface GwtCompetitionInput {
  readonly ambientState: Partial<AmbientState>;
  readonly stress: number;
  readonly energy: number;
  readonly cognitiveLoad: number;
  readonly activeIntentions: readonly ProspectiveIntentionEntry[];
  readonly priorSnapshot: GlobalWorkspaceSnapshot | null;
  readonly nowIso: string;
}

const SPECIALIST_PRIOR = {
  expectedDist: {
    ambient: 0.4,
    calendar: 0.25,
    somatic: 0.2,
    goal: 0.15,
  },
};

const MAX_BUFFER_ITEMS = 6;
const REFRACTORY_MS = 45 * 60_000;
const STALE_THOUGHT_MS = 24 * 3_600_000;

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

function round4(v: number): number {
  return Number(clamp01(v).toFixed(4));
}

function cleanText(v: string, maxLen: number): string {
  return v.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/** Extracts specialist proposals strictly from real `AmbientState` & cognitive state. */
function collectSpecialistProposals(input: GwtCompetitionInput): WorkspaceProposal[] {
  const { ambientState, stress, energy, activeIntentions, nowIso } = input;
  const nowMs = Date.parse(nowIso) || Date.now();
  const proposals: WorkspaceProposal[] = [];

  // 1. Somatic specialist: late-night wakefulness or acute strain/depletion
  if (ambientState.timeOfDay === 'late_night' && ambientState.deviceActive) {
    proposals.push({
      id: 'somatic-late-night',
      specialist: 'somatic',
      summary: 'Still up late on their device; keep tone extra gentle and protect rest.',
      salience: clamp01(0.76 + 0.18 * stress),
      urgency: 0.85,
      cueKeywords: ['sleep', 'late', 'tired', 'night'],
      createdAtIso: nowIso,
    });
  } else if (stress >= 0.72 || energy <= 0.32) {
    proposals.push({
      id: 'somatic-recovery',
      specialist: 'somatic',
      summary: 'Elevated strain or low energy reserve; prioritize brevity and decompression.',
      salience: clamp01(Math.max(stress, 1 - energy)),
      urgency: 0.75,
      cueKeywords: ['energy', 'stress', 'break', 'overwhelmed'],
      createdAtIso: nowIso,
    });
  }

  // 2. Calendar / boundary specialist: post-meeting or active transition awareness
  if (ambientState.inMeeting && ambientState.meetingEndsAt) {
    const endsMs = Date.parse(ambientState.meetingEndsAt);
    if (Number.isFinite(endsMs) && endsMs > nowMs && endsMs - nowMs <= 30 * 60_000) {
      proposals.push({
        id: 'calendar-meeting-wrap',
        specialist: 'calendar',
        summary: 'Coming out of a scheduled meeting soon; leave space to decompress if they call.',
        salience: 0.62,
        urgency: 0.6,
        cueKeywords: ['meeting', 'work', 'call', 'schedule'],
        createdAtIso: nowIso,
      });
    }
  }

  // 3. Ambient-transition specialist: workout momentum or transit window
  if (ambientState.locationType === 'gym' || ambientState.activityType === 'running') {
    proposals.push({
      id: 'ambient-workout',
      specialist: 'ambient',
      summary: 'Active workout momentum; match upbeat energy without piling on tasks.',
      salience: 0.56,
      urgency: 0.45,
      cueKeywords: ['gym', 'workout', 'run', 'energy'],
      createdAtIso: nowIso,
    });
  } else if (ambientState.locationType === 'transit' && ambientState.activityType !== 'driving') {
    proposals.push({
      id: 'ambient-transit',
      specialist: 'ambient',
      summary: 'In transit window; good moment for a light check-in if they reach out.',
      salience: 0.52,
      urgency: 0.45,
      cueKeywords: ['commute', 'travel', 'transit'],
      createdAtIso: nowIso,
    });
  }

  // 4. Prospective-goal specialist: fixed server-authored cue only (never copies stored prompt text)
  const active = activeIntentions
    .filter((i) => {
      const exp = Date.parse(i.expiresAtIso);
      return Number.isFinite(exp) && exp > nowMs && i.prompt.trim().length > 0;
    })
    .sort((a, b) => b.priority - a.priority);
  const topGoal = active[0];
  if (topGoal) {
    proposals.push({
      id: `goal-${cleanText(topGoal.id, 40)}`,
      specialist: 'goal',
      summary:
        'An active upcoming follow-through thread is open; check in gently if it fits naturally.',
      salience: clamp01(topGoal.priority),
      urgency: 0.72,
      cueKeywords: [],
      createdAtIso: nowIso,
    });
  }

  return proposals;
}

/**
 * Runs GWT competition with dynamic ignition thresholding and winner-take-all
 * lateral inhibition. Returns the updated continuous workspace snapshot.
 */
export function competeInGlobalWorkspace(input: GwtCompetitionInput): GlobalWorkspaceSnapshot {
  const nowMs = Date.parse(input.nowIso) || Date.now();
  const { ambientState, priorSnapshot } = input;
  const stress = clamp01(input.stress);
  const cognitiveLoad = clamp01(input.cognitiveLoad);

  // Dynamic ignition threshold: rises under boundaries, stress, load, or recent broadcast
  let threshold = 0.52 + 0.08 * stress + 0.12 * cognitiveLoad;
  if (
    ambientState.doNotDisturbEnabled ||
    ambientState.focusModeEnabled ||
    ambientState.inMeeting ||
    ambientState.activityType === 'driving'
  ) {
    threshold += 0.36;
  }
  const lastBroadcastMs = priorSnapshot?.lastBroadcastIso
    ? Date.parse(priorSnapshot.lastBroadcastIso)
    : Number.NaN;
  if (Number.isFinite(lastBroadcastMs) && nowMs - lastBroadcastMs < REFRACTORY_MS) {
    threshold += 0.2;
  }
  const ignitionThreshold = Number(Math.min(0.98, threshold).toFixed(4));

  const freshProposals = collectSpecialistProposals(input);
  const decayedPrior: WorkspaceProposal[] = (priorSnapshot?.subconsciousBuffer ?? [])
    .filter((p) => {
      const age = nowMs - (Date.parse(p.createdAtIso) || nowMs);
      return age >= 0 && age < STALE_THOUGHT_MS;
    })
    .map((p) => ({
      id: p.id,
      specialist: p.specialist,
      summary: p.summary,
      salience: round4(p.salience * 0.85),
      urgency: round4(p.urgency * 0.9),
      cueKeywords: p.cueKeywords,
      createdAtIso: p.createdAtIso,
    }));

  // Deduplicate by proposal id, preferring fresh specialist readings
  const mergedMap = new Map<string, WorkspaceProposal>();
  for (const p of decayedPrior) mergedMap.set(p.id, p);
  for (const p of freshProposals) mergedMap.set(p.id, p);

  const scored: ScoredProposal[] = [...mergedMap.values()]
    .map((p) => {
      const surprise = evaluateSurpriseGate(SPECIALIST_PRIOR, {
        observedDist: { [p.specialist]: 0.85, ambient: p.specialist === 'ambient' ? 0.85 : 0.15 },
        explicitImportance: p.salience,
      });
      const surpriseFactor = 0.65 + 0.35 * clamp01(surprise.surpriseScore);
      const energy = round4(p.salience * surpriseFactor * (0.65 + 0.35 * p.urgency));
      return { ...p, ignitionEnergy: energy };
    })
    .sort((a, b) => b.ignitionEnergy - a.ignitionEnergy);

  const top = scored[0] ?? null;
  const ignites = top !== null && top.ignitionEnergy >= ignitionThreshold;
  const ignited = ignites ? top : null;
  const subconsciousBuffer = (ignites ? scored.slice(1) : scored).slice(0, MAX_BUFFER_ITEMS);

  return {
    schemaVersion: 1,
    updatedAtIso: input.nowIso,
    ignitionThreshold,
    ignited,
    subconsciousBuffer,
    lastBroadcastIso: ignites ? input.nowIso : (priorSnapshot?.lastBroadcastIso ?? null),
    totalIgnitions: (priorSnapshot?.totalIgnitions ?? 0) + (ignites ? 1 : 0),
  };
}

/**
 * Formats a compact continuity cue for live LLM context injection from a fresh
 * ignited Global Workspace snapshot, or `''` when nothing ignited or stale.
 */
export function formatGlobalWorkspacePrompt(
  snapshot: GlobalWorkspaceSnapshot | null,
  nowMs = Date.now()
): string {
  if (!snapshot?.ignited) return '';
  const age = nowMs - (Date.parse(snapshot.ignited.createdAtIso) || 0);
  if (!Number.isFinite(age) || age < 0 || age > STALE_THOUGHT_MS) return '';

  const lines = [
    '[CONTINUOUS GLOBAL WORKSPACE — Subtle Continuity Cue]',
    `Focus thread (${snapshot.ignited.specialist}): ${cleanText(snapshot.ignited.summary, 200)}`,
  ];
  const secondary = snapshot.subconsciousBuffer[0];
  if (secondary) {
    lines.push(`Background note: ${cleanText(secondary.summary, 140)}`);
  }
  lines.push(
    "Use naturally only if it fits the moment; don't bring up background context unprompted, and answer honestly if asked."
  );
  return lines.join('\n');
}
