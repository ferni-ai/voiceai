/**
 * Life Transitions Domain Tools
 *
 * Tools for navigating the emotional journey through major life changes.
 * Wisdom tables, Zod schemas, and pure response formatters live in sibling
 * modules; this entrypoint owns the 13 ToolDefinitions and domain export.
 */

import { llm } from '@livekit/agents';
import { createDomainExport } from '../../registry/loader.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { persistKeyMoment, type ToolCtxWithUserData } from '../shared/persistence.js';
import {
  formatAdaptToNewNormal,
  formatCreateTransitionRitual,
  formatEmbraceUncertainty,
  formatExploreIdentityShift,
  formatFindMeaningInTransition,
  formatHonorWhoYouWere,
  formatPreserveWhatMatters,
  formatWhoAmIBecoming,
} from './transition-integration-builders.js';
import {
  formatAcknowledgeTransition,
  formatGrieveWhatWas,
  formatHoldDualEmotions,
  formatNavigateAmbiguousLoss,
  formatTransitionStage,
  identifyTransitionType,
} from './transition-recognition-builders.js';
import {
  acknowledgeTransitionParameters,
  adaptToNewNormalParameters,
  createTransitionRitualParameters,
  embraceUncertaintyParameters,
  exploreIdentityShiftParameters,
  findMeaningInTransitionParameters,
  grieveWhatWasParameters,
  holdDualEmotionsParameters,
  honorWhoYouWereParameters,
  navigateAmbiguousLossParameters,
  preserveWhatMattersParameters,
  transitionStageParameters,
  whoAmIBecomingParameters,
} from './transition-schemas.js';

const acknowledgeTransitionDef: ToolDefinition = {
  id: 'acknowledgeTransition',
  name: 'Acknowledge Transition',
  description: 'Acknowledge and validate the magnitude of a life transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'validation', 'recognition', 'support'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('acknowledgeTransition'),
      parameters: acknowledgeTransitionParameters,
      execute: async ({ transitionDescription, howLong, howTheyreFeeling }, { ctx: toolCtx }) => {
        const transitionType = identifyTransitionType(transitionDescription);
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'life-transitions',
          type: 'milestone',
          summary: `User acknowledged life transition: ${transitionDescription}`,
          emotionalWeight: 'heavy',
          topics: ['transition', transitionType, 'life-change'],
        });
        return formatAcknowledgeTransition({
          transitionDescription,
          transitionType,
          howLong,
          howTheyreFeeling,
        });
      },
    }),
};

const transitionStageDef: ToolDefinition = {
  id: 'transitionStage',
  name: 'Transition Stage',
  description: 'Help identify where user is in the transition process',
  domain: 'life-transitions',
  additionalDomains: ['second-chances', 'grief', 'meaning'],
  tags: ['life-transitions', 'stages', 'understanding', 'bridges-model'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('transitionStage'),
      parameters: transitionStageParameters,
      execute: async ({ whatTheyreExperiencing }) => formatTransitionStage(whatTheyreExperiencing),
    }),
};

const grieveWhatWasDef: ToolDefinition = {
  id: 'grieveWhatWas',
  name: 'Grieve What Was',
  description: 'Honor the grief that comes with transition, even "happy" ones',
  domain: 'life-transitions',
  additionalDomains: ['grief', 'second-chances', 'meaning'],
  tags: ['life-transitions', 'grief', 'processing', 'loss'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('grieveWhatWas'),
      parameters: grieveWhatWasParameters,
      execute: async ({ whatYoureLosing, isHappyTransition }, { ctx: toolCtx }) => {
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'life-transitions',
          type: 'shared_vulnerability',
          summary: `User processing grief about losing: ${whatYoureLosing}`,
          emotionalWeight: 'heavy',
          topics: ['grief', 'transition', 'loss'],
        });
        return formatGrieveWhatWas(whatYoureLosing, isHappyTransition);
      },
    }),
};

const holdDualEmotionsDef: ToolDefinition = {
  id: 'holdDualEmotions',
  name: 'Hold Dual Emotions',
  description: 'Help user hold two seemingly contradictory emotions at once',
  domain: 'life-transitions',
  tags: ['life-transitions', 'emotions', 'complexity', 'both-and'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('holdDualEmotions'),
      parameters: holdDualEmotionsParameters,
      execute: async ({ emotion1, emotion2, situation }) =>
        formatHoldDualEmotions(emotion1, emotion2, situation),
    }),
};

const navigateAmbiguousLossDef: ToolDefinition = {
  id: 'navigateAmbiguousLoss',
  name: 'Navigate Ambiguous Loss',
  description: 'Support for losses that lack clear endings or closure',
  domain: 'life-transitions',
  tags: ['life-transitions', 'ambiguous-loss', 'grief', 'no-closure'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('navigateAmbiguousLoss'),
      parameters: navigateAmbiguousLossParameters,
      execute: async ({ typeOfLoss, whatMakesItHard }, { ctx: toolCtx }) => {
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'life-transitions',
          type: 'concern',
          summary: `User processing ambiguous loss: ${typeOfLoss}`,
          emotionalWeight: 'heavy',
          topics: ['ambiguous-loss', 'grief', 'no-closure'],
        });
        return formatNavigateAmbiguousLoss(typeOfLoss, whatMakesItHard);
      },
    }),
};

const exploreIdentityShiftDef: ToolDefinition = {
  id: 'exploreIdentityShift',
  name: 'Explore Identity Shift',
  description: 'Explore how identity is changing through transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'identity', 'exploration', 'who-am-i'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('exploreIdentityShift'),
      parameters: exploreIdentityShiftParameters,
      execute: async ({ focus, specificQuestion }) =>
        formatExploreIdentityShift(focus, specificQuestion),
    }),
};

const whoAmIBecomingDef: ToolDefinition = {
  id: 'whoAmIBecoming',
  name: 'Who Am I Becoming',
  description: 'Explore the emerging new identity through transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'identity', 'future-self', 'becoming'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('whoAmIBecoming'),
      parameters: whoAmIBecomingParameters,
      execute: async ({ glimpsesTheyveNoticed, whatTheyHope, whatTheyFear }, { ctx: toolCtx }) => {
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'life-transitions',
          type: 'breakthrough',
          summary: "User exploring who they're becoming in transition",
          emotionalWeight: 'medium',
          topics: ['identity', 'future-self', 'becoming'],
        });
        return formatWhoAmIBecoming({ glimpsesTheyveNoticed, whatTheyHope, whatTheyFear });
      },
    }),
};

const honorWhoYouWereDef: ToolDefinition = {
  id: 'honorWhoYouWere',
  name: 'Honor Who You Were',
  description: 'Appreciate and thank the past version of self',
  domain: 'life-transitions',
  tags: ['life-transitions', 'identity', 'past-self', 'gratitude'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('honorWhoYouWere'),
      parameters: honorWhoYouWereParameters,
      execute: async ({ pastIdentity, whatItGaveThem }) =>
        formatHonorWhoYouWere(pastIdentity, whatItGaveThem),
    }),
};

const findMeaningInTransitionDef: ToolDefinition = {
  id: 'findMeaningInTransition',
  name: 'Find Meaning in Transition',
  description: 'Explore what meaning or purpose can be found in this transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'meaning', 'purpose', 'wisdom'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('findMeaningInTransition'),
      parameters: findMeaningInTransitionParameters,
      execute: async ({ theTransition, whatFeelsMeaningless }, { ctx: toolCtx }) => {
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'life-transitions',
          type: 'breakthrough',
          summary: `User seeking meaning in transition: ${theTransition}`,
          emotionalWeight: 'medium',
          topics: ['meaning', 'purpose', 'transition'],
        });
        return formatFindMeaningInTransition(theTransition, whatFeelsMeaningless);
      },
    }),
};

const createTransitionRitualDef: ToolDefinition = {
  id: 'createTransitionRitual',
  name: 'Create Transition Ritual',
  description: 'Design a ritual to mark the transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'ritual', 'ceremony', 'marking'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('createTransitionRitual'),
      parameters: createTransitionRitualParameters,
      execute: async ({ ritualType, theTransition, elements }) =>
        formatCreateTransitionRitual(ritualType, theTransition, elements),
    }),
};

const preserveWhatMattersDef: ToolDefinition = {
  id: 'preserveWhatMatters',
  name: 'Preserve What Matters',
  description: 'Identify what to carry forward through the transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'values', 'preservation', 'intentional'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('preserveWhatMatters'),
      parameters: preserveWhatMattersParameters,
      execute: async ({ theTransition, whatMatters }, { ctx: toolCtx }) => {
        persistKeyMoment(toolCtx as ToolCtxWithUserData, {
          domain: 'life-transitions',
          type: 'decision',
          summary: `User identifying what to preserve through: ${theTransition}`,
          emotionalWeight: 'medium',
          topics: ['values', 'preservation', 'intentional-transition'],
        });
        return formatPreserveWhatMatters(whatMatters);
      },
    }),
};

const embraceUncertaintyDef: ToolDefinition = {
  id: 'embraceUncertainty',
  name: 'Embrace Uncertainty',
  description: 'Support for sitting with not-knowing during transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'uncertainty', 'unknown', 'patience'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('embraceUncertainty'),
      parameters: embraceUncertaintyParameters,
      execute: async ({ whatFeelsUncertain, howTheyreCoping }) =>
        formatEmbraceUncertainty(whatFeelsUncertain, howTheyreCoping),
    }),
};

const adaptToNewNormalDef: ToolDefinition = {
  id: 'adaptToNewNormal',
  name: 'Adapt to New Normal',
  description: 'Practical support for adjusting to life after transition',
  domain: 'life-transitions',
  tags: ['life-transitions', 'adaptation', 'new-normal', 'practical'],
  create: (_ctx: ToolContext): Tool =>
    llm.tool({
      description: getToolDescription('adaptToNewNormal'),
      parameters: adaptToNewNormalParameters,
      execute: async ({ whatChanged, whatStruggling, howLongSince }) =>
        formatAdaptToNewNormal({ whatChanged, whatStruggling, howLongSince }),
    }),
};

const lifeTransitionsTools: ToolDefinition[] = [
  acknowledgeTransitionDef,
  transitionStageDef,
  grieveWhatWasDef,
  holdDualEmotionsDef,
  navigateAmbiguousLossDef,
  exploreIdentityShiftDef,
  whoAmIBecomingDef,
  honorWhoYouWereDef,
  findMeaningInTransitionDef,
  createTransitionRitualDef,
  preserveWhatMattersDef,
  embraceUncertaintyDef,
  adaptToNewNormalDef,
];

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'life-transitions',
  lifeTransitionsTools
);

export default getToolDefinitions;
