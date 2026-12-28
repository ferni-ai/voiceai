/**
 * Life Transitions Tool Parameter Schemas
 *
 * Zod input schemas for all 13 life-transitions domain tools.
 *
 * @module tools/domains/life-transitions/transition-schemas
 */

import { z } from 'zod';

export const acknowledgeTransitionParameters = z.object({
  transitionDescription: z.string().describe("What transition they're going through"),
  howLong: z.string().optional().describe("How long they've been in this transition"),
  howTheyreFeeling: z.string().optional().describe("How they're feeling about it"),
});

export const transitionStageParameters = z.object({
  whatTheyreExperiencing: z.string().describe("What they're experiencing in this transition"),
  howLongInTransition: z.string().optional().describe("How long they've been in transition"),
});

export const grieveWhatWasParameters = z.object({
  whatYoureLosing: z.string().describe("What they're losing or have lost in this transition"),
  theTransition: z.string().optional().describe('What transition is causing this loss'),
  isHappyTransition: z
    .boolean()
    .optional()
    .describe('Is this a "happy" transition like wedding, baby, promotion?'),
});

export const holdDualEmotionsParameters = z.object({
  emotion1: z.string().describe("First emotion they're feeling"),
  emotion2: z.string().describe('Second, seemingly conflicting emotion'),
  situation: z.string().optional().describe('What situation is triggering these feelings'),
});

export const navigateAmbiguousLossParameters = z.object({
  typeOfLoss: z.string().describe("What kind of ambiguous loss they're experiencing"),
  whatMakesItHard: z.string().optional().describe('What makes this particular loss so difficult'),
});

export const exploreIdentityShiftParameters = z.object({
  focus: z.enum(['past', 'present', 'future']).describe('Which aspect of identity to explore'),
  specificQuestion: z
    .string()
    .optional()
    .describe("Any specific identity question they're wrestling with"),
});

export const whoAmIBecomingParameters = z.object({
  glimpsesTheyveNoticed: z
    .string()
    .optional()
    .describe("Any glimpses they've noticed of their new self"),
  whatTheyHope: z.string().optional().describe("What they hope about who they're becoming"),
  whatTheyFear: z.string().optional().describe("What they fear about who they're becoming"),
});

export const honorWhoYouWereParameters = z.object({
  pastIdentity: z.string().describe("The identity or version of self they're leaving behind"),
  whatItGaveThem: z.string().optional().describe('What that identity gave them'),
});

export const findMeaningInTransitionParameters = z.object({
  theTransition: z.string().describe("What transition they're going through"),
  whatFeelsMeaningless: z
    .string()
    .optional()
    .describe('What aspects feel meaningless or purposeless'),
});

export const createTransitionRitualParameters = z.object({
  ritualType: z
    .enum(['ending', 'beginning', 'neutral_zone'])
    .describe('What phase of transition to mark'),
  theTransition: z.string().describe("What transition they're going through"),
  elements: z.string().optional().describe('Any specific elements they want included'),
});

export const preserveWhatMattersParameters = z.object({
  theTransition: z.string().describe("What transition they're going through"),
  whatMatters: z.string().optional().describe("What they've identified as mattering"),
});

export const embraceUncertaintyParameters = z.object({
  whatFeelsUncertain: z.string().describe('What feels most uncertain'),
  howTheyreCoping: z.string().optional().describe("How they're currently coping with uncertainty"),
});

export const adaptToNewNormalParameters = z.object({
  whatChanged: z.string().describe('What major thing changed'),
  whatStruggling: z.string().optional().describe('What specific adjustments are hardest'),
  howLongSince: z.string().optional().describe('How long since the change'),
});
