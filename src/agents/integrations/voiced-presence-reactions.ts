/**
 * VOICED_REACTION_TRIGGERS for one call's voiced presence: gated `surprised` /
 * `content-sigh` playback and one-shot `postLaughWarmth` tracking, with the
 * call's heavy signals merged into the playfulness snapshot. Split out of
 * voiced-presence.ts (over its size limit); the rules live in
 * voiced-reaction-triggers.ts.
 *
 * @module agents/integrations/voiced-presence-reactions
 */

import type { VoicedCategory } from '../shared/reaction-clips.js';
import { heavyCallSticky } from './heavy-call-sticky.js';
import { presenceSilenceIsHeavy } from './presence-heavy.js';
import { isHeavyMood } from './presence-watcher.js';
import type { PlayfulGateSnapshot } from './quirk-gate.js';
import {
  createQuirkBudgetLedger,
  quirkBudgetEnabled,
  type QuirkBudgetLedger,
} from './quirk-budget.js';
import type { ConductedSound } from './sound-conductor.js';
import {
  evaluateVoicedReaction,
  voicedReactionTriggersEnabled,
  type LaughClipRecord,
  type PostLaughWarmthConsumeInput,
  type PostLaughWarmthTracker,
  type VoicedReactionInput,
} from './voiced-reaction-triggers.js';

/** Live reaction takes (`surprised`, `content-sigh`): same level as live backchannels. */
const REACTION_VOLUME = 0.75;

/** What the reactions need from one call's voiced presence (voiced-presence.ts `shared`). */
interface ReactionVoice<T extends { text: string }> {
  readonly session: object;
  readonly env: Record<string, string | undefined>;
  readonly picker: { take: (category: VoicedCategory) => T | null };
  readonly mood: () => string | undefined;
  readonly play: (take: T, volume: number, kind: ConductedSound) => boolean;
  readonly onSound: (kind: 'hum' | 'breath', label: string) => void;
}

type ReactionOptions = {
  budget?: QuirkBudgetLedger;
  playfulGate?: () => PlayfulGateSnapshot | null | undefined;
};

function mergeHeavyGate<T extends { text: string }>(
  v: ReactionVoice<T>,
  snapshot: PlayfulGateSnapshot | null | undefined
): PlayfulGateSnapshot | null | undefined {
  if (!snapshot) return snapshot;
  const heavy =
    snapshot.heavyCallSticky === true ||
    isHeavyMood(v.mood()) ||
    heavyCallSticky(v.session, v.env) ||
    presenceSilenceIsHeavy(v.session);
  return heavy ? { ...snapshot, heavyCallSticky: true } : snapshot;
}

type ReactionCall = Omit<VoicedReactionInput, 'snapshot' | 'budget' | 'env'> & {
  readonly snapshot?: PlayfulGateSnapshot | null;
};
type LaughCall = Omit<LaughClipRecord, 'snapshot' | 'env'> & {
  readonly snapshot?: PlayfulGateSnapshot | null;
};
type WarmthCall = Omit<PostLaughWarmthConsumeInput, 'snapshot' | 'env'> & {
  readonly snapshot?: PlayfulGateSnapshot | null;
};

/** VOICED_REACTION_TRIGGERS: gated `surprised` / `content-sigh` playback + `postLaughWarmth`. */
export function reactionTriggers<T extends { text: string }>(
  v: ReactionVoice<T>,
  opts: ReactionOptions,
  warmth: PostLaughWarmthTracker
) {
  const budget = opts.budget ?? createQuirkBudgetLedger();
  const gateOf = (explicit?: PlayfulGateSnapshot | null) =>
    mergeHeavyGate(v, explicit === undefined ? opts.playfulGate?.() : explicit);

  return {
    trigger: (input: ReactionCall): boolean => {
      if (!voicedReactionTriggersEnabled(v.env)) return false;
      const snapshot = gateOf(input.snapshot);
      const { trigger, budgetCategory } = evaluateVoicedReaction({
        ...input,
        snapshot,
        budget,
        env: v.env,
      });
      if (trigger === null) return false;
      const take = v.picker.take(trigger);
      if (!take || !v.play(take, REACTION_VOLUME, 'backchannel')) return false;
      if (budgetCategory && quirkBudgetEnabled(v.env)) {
        budget.tryAcquire({
          category: budgetCategory,
          now: input.at,
          snapshot,
          lastAdjacentEventAt: input.lastAdjacentEventAt,
          env: v.env,
        });
      }
      if (trigger === 'content-sigh') v.onSound('breath', take.text);
      return true;
    },
    recordLaughClip: (input: LaughCall): boolean =>
      warmth.recordLaughClip({ ...input, snapshot: gateOf(input.snapshot), env: v.env }),
    consumePostLaughWarmth: (input: WarmthCall): boolean =>
      warmth.consume({ ...input, snapshot: gateOf(input.snapshot), env: v.env }),
  };
}
