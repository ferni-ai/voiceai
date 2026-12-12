/**
 * Lazy bootstrap for the narrative director, animation orchestrator,
 * Ferni moments, avatar sidekicks, and ritual engine.
 *
 * Grouped behind a single dynamic entry so none of these modules sit in
 * the initial entry chunk and Rollup sees no mixed static/dynamic imports.
 *
 * @module app/narrative-boot
 */

export { playBeat, updateNarrativeContext } from '../narrative/narrative-director.js';
export {
  initAnimationOrchestrator,
  animatePersonaTransition,
} from '../ui/animation-orchestrator.ui.js';
export { initFerniMoments, dispose as disposeFerniMoments } from '../ui/ferni-moments.ui.js';
export { avatarSidekicks, dispose as disposeAvatarSidekicks } from '../ui/avatar-sidekicks.ui.js';
export { wireRitualEngineToApp, getRitualEngine } from '../services/ritual-engine.service.js';
