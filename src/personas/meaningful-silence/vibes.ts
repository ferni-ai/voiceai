/**
 * Meaningful Silence Vibes & Weighted Long-Silence Selector
 *
 * Context-sensitive weighted selection and escalating silence probability
 * for established conversations with longer silences.
 *
 * @module personas/meaningful-silence/vibes
 */

import type { SilenceResponses } from '../../services/persona-content-loader.js';
import { randomFrom } from './cache.js';
import type { SilenceContext, SilenceResponseType } from './types.js';

interface SilenceVibe {
  type: SilenceResponseType;
  guidance: string;
  invitesReply: boolean;
  /** Base weight (higher = more likely to be picked) */
  baseWeight: number;
}

const SILENCE_VIBES: SilenceVibe[] = [
  {
    type: 'thoughtful_question',
    guidance:
      'I want to gently re-engage with a thoughtful question about something specific they mentioned — curious, not generic',
    invitesReply: true,
    baseWeight: 3,
  },
  {
    type: 'thinking_out_loud',
    guidance:
      'Something just occurred to me — I want to think out loud about it briefly, like a genuine thought that just surfaced',
    invitesReply: false,
    baseWeight: 3,
  },
  {
    type: 'gentle_observation',
    guidance:
      'I want to share a small observation about life or this moment — something honest and unhurried, no questions',
    invitesReply: false,
    baseWeight: 2,
  },
  {
    type: 'micro_story',
    guidance:
      'A brief personal moment or memory just came to mind — I want to share it naturally, just 1-2 sentences, something real from my life',
    invitesReply: false,
    baseWeight: 2,
  },
  {
    type: 'gentle_humor',
    guidance:
      'Something light just occurred to me — I want to share it, nothing forced, just a small human moment',
    invitesReply: false,
    baseWeight: 1,
  },
  {
    type: 'memory_callback',
    guidance:
      'Something they said earlier is still resonating with me — I want to reflect on it briefly, just acknowledging it',
    invitesReply: false,
    baseWeight: 2,
  },
];

/**
 * Sample a random example phrase from the persona's silence bundle for style inspiration.
 */
function sampleBundleExample(
  type: SilenceResponseType,
  dynamicContent: SilenceResponses | null
): string | null {
  if (!dynamicContent) return null;

  switch (type) {
    case 'thinking_out_loud': {
      const pool = [
        ...(dynamicContent.thinking_out_loud?.general ?? []),
        ...(dynamicContent.thinking_out_loud?.after_personal_share ?? []),
      ];
      return pool.length > 0 ? randomFrom(pool) : null;
    }
    case 'gentle_observation':
      return dynamicContent.gentle_observations?.length
        ? randomFrom(dynamicContent.gentle_observations)
        : null;
    case 'micro_story':
      return dynamicContent.micro_stories?.length ? randomFrom(dynamicContent.micro_stories) : null;
    case 'gentle_humor':
      return dynamicContent.gentle_humor?.length ? randomFrom(dynamicContent.gentle_humor) : null;
    case 'thoughtful_question': {
      const pool = [
        ...(dynamicContent.thoughtful_questions?.persona_voice ?? []),
        ...(dynamicContent.thoughtful_questions?.general ?? []),
      ];
      return pool.length > 0 ? randomFrom(pool) : null;
    }
    case 'memory_callback':
      return dynamicContent.memory_callback_templates?.length
        ? randomFrom(dynamicContent.memory_callback_templates)
        : null;
    default:
      return null;
  }
}

/**
 * Weighted random selection for established conversations with longer silences,
 * influenced by conversation tone and escalating silence probability.
 */
export function getVariedLongSilenceResponse(
  silenceNum: number,
  dynamicContent: SilenceResponses | null,
  context: SilenceContext
): { type: SilenceResponseType; guidance: string; invitesReply: boolean } | null {
  const silenceProbability =
    silenceNum === 0 ? 0 : silenceNum === 1 ? 0.15 : silenceNum === 2 ? 0.35 : 0.55;

  if (Math.random() < silenceProbability) {
    return null;
  }

  const weights = SILENCE_VIBES.map((v) => ({ ...v, weight: v.baseWeight }));
  const tone = context.recentEmotionalTone;
  const hasTopics =
    (context.topicsDiscussed && context.topicsDiscussed.length > 0) ||
    context.wasDiscussingTopic ||
    context.lastUserMessage;

  for (const w of weights) {
    if (tone === 'heavy') {
      if (w.type === 'thinking_out_loud' || w.type === 'memory_callback') w.weight += 3;
      if (w.type === 'gentle_humor' || w.type === 'micro_story') w.weight = 0;
      if (w.type === 'thoughtful_question') w.weight = 1;
    }

    if (tone === 'light') {
      if (w.type === 'gentle_humor' || w.type === 'micro_story') w.weight += 2;
    }

    if (!hasTopics) {
      if (w.type === 'memory_callback') w.weight = 0;
      if (w.type === 'thoughtful_question') w.weight = 1;
      if (w.type === 'gentle_observation' || w.type === 'micro_story') w.weight += 2;
    }

    if (silenceNum >= 1 && w.type === 'thoughtful_question') {
      w.weight = Math.max(0, w.weight - 2);
    }
  }

  const totalWeight = weights.reduce((sum, w) => sum + w.weight, 0);
  if (totalWeight === 0) {
    return {
      type: 'thinking_out_loud',
      guidance: 'Something just occurred to me — I want to share a brief genuine thought',
      invitesReply: false,
    };
  }

  let roll = Math.random() * totalWeight;
  let selected = weights[0];
  for (const w of weights) {
    roll -= w.weight;
    if (roll <= 0) {
      selected = w;
      break;
    }
  }

  let { guidance } = selected;
  const example = sampleBundleExample(selected.type, dynamicContent);
  if (example) {
    const cleanExample = context.wasDiscussingTopic
      ? example.replace(/\{topic\}/g, context.wasDiscussingTopic)
      : example.replace(/\{topic\}/g, 'what they shared');
    guidance += `. Something in this vibe: "${cleanExample}"`;
  }

  return { type: selected.type, guidance, invitesReply: selected.invitesReply };
}
