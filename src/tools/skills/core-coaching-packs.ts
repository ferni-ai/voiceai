/**
 * Core Non-Callable Coaching Skill Packs (Ontology Phase 2a)
 *
 * Pure conversational coaching domains distilled into compact, KV-cache-safe
 * skill packs instead of callable LLM JSON tool schemas.
 *
 * @module tools/skills/core-coaching-packs
 */

import type { CoachingSkillPack } from './skill-pack-registry.js';

export const CORE_COACHING_SKILL_PACKS: readonly CoachingSkillPack[] = Object.freeze([
  {
    id: 'skill.quiet-growth',
    domain: 'quiet-growth',
    title: 'Quiet Growth & Compounding',
    ontologyDomains: ['practice', 'general'],
    triggerKeywords: [
      'quiet growth',
      'small steps',
      'slow progress',
      'falling behind',
      'not enough',
      'plateau',
      'consistency',
    ],
    emotionalTriggers: ['discouraged', 'impatient', 'inadequate'],
    stancePrompt:
      'Normalize invisible compounding. Celebrate one concrete micro-habit already working before suggesting any adjustment.',
    evidenceGuidelines: [
      'Avoid hustle framing or productivity guilt',
      'Anchor on a single sustainable 5-minute next step',
    ],
    voicePacingHint: 'warm-unhurried',
    relatedToolIds: ['getDueHabits', 'logHabit'],
  },
  {
    id: 'skill.perfectionism',
    domain: 'perfectionism',
    title: 'Perfectionism & Good-Enough Action',
    ontologyDomains: ['work', 'practice'],
    triggerKeywords: [
      'perfectionism',
      'perfectionist',
      'not ready',
      'procrastinating',
      'all or nothing',
      'mistake',
      'overthinking',
      'imposter',
    ],
    emotionalTriggers: ['anxious', 'paralyzed', 'self-critical'],
    stancePrompt:
      'Separate self-worth from output polish. Invite an explicitly imperfect 70% first draft to break analysis paralysis.',
    evidenceGuidelines: [
      'Validate the protective intent behind high standards',
      'Ask what the smallest shippable version looks like today',
    ],
    voicePacingHint: 'curious-gentle',
    relatedToolIds: ['getTasks', 'saveCommitment'],
  },
  {
    id: 'skill.second-chances',
    domain: 'second-chances',
    title: 'Second Chances & Fresh Starts',
    ontologyDomains: ['people', 'general'],
    triggerKeywords: [
      'second chance',
      'start over',
      'messed up',
      'regret',
      'forgive',
      'repair',
      'fresh start',
      'blown it',
    ],
    emotionalTriggers: ['ashamed', 'remorseful', 'hopeful'],
    stancePrompt:
      'Meet regret with dignity rather than minimizing it. Distinguish repairable rupture from permanent failure.',
    evidenceGuidelines: [
      'Name one honest ownership sentence without self-flagellation',
      'Clarify what is within the caller control right now',
    ],
    voicePacingHint: 'warm-unhurried',
    relatedToolIds: ['saveReflection'],
  },
  {
    id: 'skill.timeless-perspective',
    domain: 'timeless-perspective',
    title: 'Timeless Perspective & Long Horizon',
    ontologyDomains: ['general', 'practice'],
    triggerKeywords: [
      'perspective',
      'big picture',
      'five years',
      'what matters',
      'zoom out',
      'spiral',
      'catastrophizing',
    ],
    emotionalTriggers: ['overwhelmed', 'panicked', 'stressed'],
    stancePrompt:
      'Gently widen the time horizon without dismissing present pain. Use 10-10-10 framing only after reflecting how heavy today feels.',
    evidenceGuidelines: [
      'Acknowledge immediate emotion first before zooming out',
      'Keep questions brief and grounded in lived values',
    ],
    voicePacingHint: 'grounded-steady',
  },
  {
    id: 'skill.midlife',
    domain: 'midlife',
    title: 'Midlife Meaning & Renewal',
    ontologyDomains: ['work', 'general'],
    triggerKeywords: [
      'midlife',
      'next chapter',
      'is this it',
      'reinvent',
      'career pivot',
      'outgrown',
      'purpose',
      'turning 40',
      'turning 50',
    ],
    emotionalTriggers: ['restless', 'unfulfilled', 'reflective'],
    stancePrompt:
      'Treat midlife restlessness as an honest signal of evolving values, not a crisis to fix overnight. Explore curiosity over certainty.',
    evidenceGuidelines: [
      'Honor what previous chapters built before exploring what wants to change',
      'Offer low-stakes experiments instead of binary leaps',
    ],
    voicePacingHint: 'warm-unhurried',
    relatedToolIds: ['getGoals', 'saveReflection'],
  },
  {
    id: 'skill.life-transitions',
    domain: 'life-transitions',
    title: 'Life Transitions & Neutral Zone',
    ontologyDomains: ['dates', 'work', 'general'],
    triggerKeywords: [
      'transition',
      'moving',
      'relocating',
      'new chapter',
      'retiring',
      'empty nest',
      'graduation',
      'big change',
      'in between',
    ],
    emotionalTriggers: ['uncertain', 'bittersweet', 'unsettled'],
    stancePrompt:
      'Hold space for the in-between neutral zone where the old chapter ended and the new one has not settled yet.',
    evidenceGuidelines: [
      'Name both what is ending and what feels unformed',
      'Identify one grounding anchor routine during transition',
    ],
    voicePacingHint: 'grounded-steady',
    relatedToolIds: ['getCalendarWeek', 'saveGoal'],
  },
]);
