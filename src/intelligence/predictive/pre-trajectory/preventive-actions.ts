/**
 * Likely trigger labels, preventive actions, and LLM prompt context formatting
 * for Pre-Trajectory Detection.
 *
 * @module intelligence/predictive/pre-trajectory/preventive-actions
 */

import {
  isNegativeTrajectory,
  type EmotionalTrajectory,
  type PrecursorSignal,
  type TrajectoryPrediction,
} from './types.js';

const PRECURSOR_TRIGGER_LABELS: Partial<Record<PrecursorSignal, string>> = {
  sleep_pattern_change: 'sleep quality changes affecting mood',
  work_stress_signals: 'accumulated work pressure',
  relationship_stress: 'relationship tension',
  anniversary_approaching: 'significant date approaching',
  social_pattern_change: 'changes in social connection',
  self_talk_shift: 'internal narrative shifting',
  rumination_increase: 'repetitive thought patterns',
};

type PreventiveActionList = TrajectoryPrediction['preventiveActions'];

const MOOD_DECLINE_ACTIONS: PreventiveActionList = [
  { action: 'Encourage connection with supportive people', effectiveness: 0.7, timing: 'now' },
  { action: 'Suggest physical activity', effectiveness: 0.6, timing: 'today' },
  { action: 'Validate current experience without fixing', effectiveness: 0.8, timing: 'ongoing' },
];

const DEFAULT_ACTIONS: PreventiveActionList = [
  { action: 'Stay present and attuned', effectiveness: 0.7, timing: 'ongoing' },
  { action: 'Create safety for expression', effectiveness: 0.8, timing: 'always' },
];

const PREVENTIVE_ACTIONS_BY_TRAJECTORY: Partial<Record<EmotionalTrajectory, PreventiveActionList>> =
  {
    mood_decline: MOOD_DECLINE_ACTIONS,
    depression_dip: MOOD_DECLINE_ACTIONS,
    anxiety_spike: [
      { action: 'Ground in present moment', effectiveness: 0.7, timing: 'now' },
      { action: 'Break down overwhelming tasks', effectiveness: 0.8, timing: 'when ready' },
      { action: 'Address specific worries directly', effectiveness: 0.6, timing: 'gently' },
    ],
    burnout_cascade: [
      { action: 'Identify one thing to let go', effectiveness: 0.8, timing: 'soon' },
      { action: 'Protect rest time', effectiveness: 0.9, timing: 'immediately' },
      { action: 'Lower expectations temporarily', effectiveness: 0.7, timing: 'this week' },
    ],
    overwhelm_building: [
      { action: 'Simplify and prioritize', effectiveness: 0.8, timing: 'now' },
      { action: 'Give permission to not be perfect', effectiveness: 0.7, timing: 'ongoing' },
      { action: 'Break things into smaller pieces', effectiveness: 0.8, timing: 'when planning' },
    ],
    withdrawal_pattern: [
      { action: "Gentle outreach (don't push)", effectiveness: 0.6, timing: 'ongoing' },
      { action: 'Maintain low-pressure connection', effectiveness: 0.7, timing: 'consistently' },
      { action: 'Validate need for space', effectiveness: 0.8, timing: 'always' },
    ],
  };

export function generateLikelyTriggers(
  activePrecursors: TrajectoryPrediction['activePrecursors']
): string[] {
  const triggers: string[] = [];
  for (const precursor of activePrecursors) {
    const label = PRECURSOR_TRIGGER_LABELS[precursor.signal];
    if (label) triggers.push(label);
  }
  return [...new Set(triggers)].slice(0, 3);
}

export function generatePreventiveActions(
  trajectory: EmotionalTrajectory
): TrajectoryPrediction['preventiveActions'] {
  const actions = PREVENTIVE_ACTIONS_BY_TRAJECTORY[trajectory] ?? DEFAULT_ACTIONS;
  return actions.map((item) => ({ ...item }));
}

export function formatPreTrajectoryContext(predictions: TrajectoryPrediction[]): string {
  const notable = predictions.filter((p) => p.severity !== 'watch');
  if (notable.length === 0) return '';

  const sections: string[] = [
    '[PRE-TRAJECTORY INTELLIGENCE - Weather Before the Storm]',
    "You see patterns forming that they can't see yet:",
    '',
  ];

  for (const pred of notable.slice(0, 3)) {
    const trajectoryName = pred.trajectory.replace(/_/g, ' ');
    sections.push(`• **${trajectoryName}** (${pred.severity})`);
    sections.push(`  - Probability: ${Math.round(pred.probability * 100)}%`);
    sections.push(`  - Expected: ${pred.expectedDuration}`);

    if (pred.activePrecursors.length > 0) {
      sections.push(`  - Key signal: ${pred.activePrecursors[0].signal.replace(/_/g, ' ')}`);
    }
    if (isNegativeTrajectory(pred.trajectory) && pred.preventiveActions.length > 0) {
      sections.push(`  - Prevention: ${pred.preventiveActions[0].action}`);
    }
    sections.push('');
  }

  sections.push(
    '**Your role:** Address gently without alarming. Create conditions for resilience.'
  );
  return sections.join('\n');
}
