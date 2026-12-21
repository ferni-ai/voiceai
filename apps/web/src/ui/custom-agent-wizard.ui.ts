/**
 * Custom Agent Creation Wizard UI
 *
 * A 5-step wizard for creating custom AI agents supporting voice cloning,
 * memory capture, and personality configuration.
 *
 * Public facade preserving backward-compatible exports while delegating
 * implementation to focused modules under `apps/web/src/ui/custom-agent-wizard/`.
 *
 * @module custom-agent-wizard.ui
 */

export { closeCustomAgentWizard, openCustomAgentWizard } from './custom-agent-wizard/controller.js';
export type { WizardOptions } from './custom-agent-wizard/state.js';
