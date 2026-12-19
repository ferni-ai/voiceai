/**
 * Digital Twin Modal Click Delegation
 *
 * @module ui/digital-twin/handlers
 */

import {
  disableJournalCapture,
  enableJournalCapture,
  loadCaptureSettings,
  saveCaptureSettings,
} from '../../services/journal-capture.service.js';
import { openCustomAgentWizard } from '../custom-agent-wizard.ui.js';
import { soundUI } from '../sound.ui.js';
import { openVoiceJournal } from '../voice-journal/index.js';

export interface DigitalTwinClickDeps {
  closeModal: () => void;
  updateContent: () => void;
}

export async function handleDigitalTwinClick(
  e: Event,
  deps: DigitalTwinClickDeps
): Promise<void> {
  const target = e.target as HTMLElement;

  const createBtn = target.closest('[data-action="create"]');
  if (createBtn) {
    e.preventDefault();
    deps.closeModal();
    openCustomAgentWizard({ preselectedType: 'twin' });
    return;
  }

  const enableCaptureBtn = target.closest('[data-action="enable-capture"]');
  if (enableCaptureBtn) {
    e.preventDefault();
    enableJournalCapture();
    deps.updateContent();
    soundUI.play('success');
    const { toast } = await import('../whisper.ui.js');
    toast.success("I'll remember what matters");
    return;
  }

  const skipCaptureBtn = target.closest('[data-action="skip-capture"]');
  if (skipCaptureBtn) {
    e.preventDefault();
    const settings = loadCaptureSettings();
    settings.consentDate = new Date().toISOString();
    settings.enabled = false;
    saveCaptureSettings(settings);
    deps.updateContent();
    return;
  }

  const toggleCapture = target.closest<HTMLInputElement>('[data-action="toggle-capture"]');
  if (toggleCapture) {
    if (toggleCapture.checked) enableJournalCapture();
    else disableJournalCapture();
    deps.updateContent();
    soundUI.play('click');
    return;
  }

  const twinCard = target.closest<HTMLElement>('[data-twin-id]');
  if (twinCard) {
    const twinId = twinCard.dataset.twinId;
    if (twinId) {
      e.preventDefault();
      deps.closeModal();
      await openVoiceJournal(twinId);
    }
  }
}
