/**
 * Digital Twin Profile UI
 *
 * Public facade preserving backward-compatible exports while delegating
 * implementation to focused modules under `apps/web/src/ui/digital-twin-profile/`.
 *
 * @module digital-twin-profile.ui
 */

export { closeTwinProfile, openTwinProfile } from './digital-twin-profile/controller.js';
