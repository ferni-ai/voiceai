/**
 * Digital Twin Profile Modal Controller & Navigation
 *
 * @module digital-twin-profile/controller
 */

import { t } from '../../i18n/index.js';
import { getCustomAgent } from '../../services/custom-agent.service.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { handleProfileModalClick } from './actions.js';
import { loadExistingProfile, saveProfileToAgent } from './data.js';
import {
  renderBackgroundSection,
  renderIntroSection,
  renderMannerismsSection,
} from './sections-early.js';
import {
  renderCommunicationSection,
  renderInterestsSection,
  renderReviewSection,
  renderValuesSection,
} from './sections-late.js';
import { getTwinProfileFormStyles } from './styles-forms.js';
import { getTwinProfileReviewStyles } from './styles-review.js';
import { getTwinProfileShellStyles } from './styles-shell.js';
import { PROFILE_SECTIONS, createEmptyProfile, profileState } from './types.js';

const log = createLogger('DigitalTwinProfileUI');

function getProfileStyles(): string {
  return [
    getTwinProfileShellStyles(),
    getTwinProfileFormStyles(),
    getTwinProfileReviewStyles(),
  ].join('\n');
}

function updateProgress(): void {
  const progressFill = profileState.profileModal?.querySelector(
    '#progress-fill'
  ) as HTMLElement | null;
  const progressSteps = profileState.profileModal?.querySelector('#progress-steps');
  if (!progressFill || !progressSteps) return;

  const currentIndex = PROFILE_SECTIONS.indexOf(profileState.currentSection);
  const progress = ((currentIndex + 1) / PROFILE_SECTIONS.length) * 100;
  progressFill.style.width = `${progress}%`;

  progressSteps.innerHTML = PROFILE_SECTIONS.map(
    (_section, i) => `
    <div class="progress-step ${i <= currentIndex ? 'progress-step--complete' : ''} ${
      i === currentIndex ? 'progress-step--current' : ''
    }">
      ${i + 1}
    </div>
  `
  ).join('');
}

function renderSection(): void {
  const content = profileState.profileModal?.querySelector('#profile-content');
  if (!content) return;

  const btnBack = profileState.profileModal?.querySelector('#btn-back') as HTMLButtonElement | null;
  const btnNext = profileState.profileModal?.querySelector('#btn-next') as HTMLButtonElement | null;

  if (btnBack) {
    btnBack.style.visibility = profileState.currentSection === 'intro' ? 'hidden' : 'visible';
  }
  if (btnNext) {
    btnNext.textContent =
      profileState.currentSection === 'review'
        ? t('digitalTwinProfile.saveProfile')
        : t('digitalTwinProfile.continue');
  }

  switch (profileState.currentSection) {
    case 'intro':
      content.innerHTML = renderIntroSection();
      break;
    case 'background':
      content.innerHTML = renderBackgroundSection();
      break;
    case 'mannerisms':
      content.innerHTML = renderMannerismsSection();
      break;
    case 'communication':
      content.innerHTML = renderCommunicationSection();
      break;
    case 'values':
      content.innerHTML = renderValuesSection();
      break;
    case 'interests':
      content.innerHTML = renderInterestsSection();
      break;
    case 'review':
      content.innerHTML = renderReviewSection();
      break;
  }
}

function goToNextSection(): void {
  if (profileState.currentSection === 'review') {
    void saveProfileToAgent(closeTwinProfile);
    return;
  }

  const currentIndex = PROFILE_SECTIONS.indexOf(profileState.currentSection);
  const nextSection = PROFILE_SECTIONS[currentIndex + 1];
  if (nextSection) {
    profileState.currentSection = nextSection;
    renderSection();
    updateProgress();
    soundUI.play('click');
  }
}

function goToPreviousSection(): void {
  const currentIndex = PROFILE_SECTIONS.indexOf(profileState.currentSection);
  const prevSection = PROFILE_SECTIONS[currentIndex - 1];
  if (prevSection) {
    profileState.currentSection = prevSection;
    renderSection();
    updateProgress();
    soundUI.play('click');
  }
}

function handleModalKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') closeTwinProfile();
}

function ensureModalExists(): HTMLElement {
  if (profileState.profileModal) return profileState.profileModal;

  document.querySelectorAll('.twin-profile-overlay').forEach((el) => el.remove());

  const modal = document.createElement('div');
  modal.className = 'twin-profile-overlay';
  modal.innerHTML = `
    <div class="profile-backdrop" data-action="close" role="button" tabindex="0"></div>
    <div class="profile-container" role="dialog" aria-modal="true" aria-labelledby="profile-title">
      <header class="profile-header">
        <div class="profile-header-content">
          <h2 class="profile-title" id="profile-title">${t('digitalTwinProfile.title')}</h2>
          <p class="profile-subtitle">${t('digitalTwinProfile.subtitle')}</p>
        </div>
        <button class="profile-close" data-action="close" aria-label="${t('accessibility.close')}">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </header>

      <div class="profile-progress">
        <div class="progress-bar">
          <div class="progress-fill" id="progress-fill"></div>
        </div>
        <div class="progress-steps" id="progress-steps"></div>
      </div>

      <main class="profile-content" id="profile-content"></main>

      <footer class="profile-footer">
        <button class="profile-btn profile-btn--secondary" id="btn-back" data-action="back">
          ${t('digitalTwinProfile.back')}
        </button>
        <button class="profile-btn profile-btn--primary" id="btn-next" data-action="next">
          ${t('digitalTwinProfile.continue')}
        </button>
      </footer>
    </div>
  `;

  modal.addEventListener('click', (e) =>
    handleProfileModalClick(e, {
      onClose: closeTwinProfile,
      onNext: goToNextSection,
      onBack: goToPreviousSection,
      onRender: renderSection,
    })
  );
  modal.addEventListener('keydown', handleModalKeydown);

  if (!document.getElementById('twin-profile-styles')) {
    const styleSheet = document.createElement('style');
    styleSheet.id = 'twin-profile-styles';
    styleSheet.textContent = getProfileStyles();
    document.head.appendChild(styleSheet);
  }

  document.body.appendChild(modal);
  profileState.profileModal = modal;
  return modal;
}

export async function openTwinProfile(agentId: string): Promise<void> {
  const modal = ensureModalExists();

  try {
    const agent = await getCustomAgent(agentId);
    if (!agent) {
      log.error('Agent not found:', agentId);
      const { toast } = await import('../whisper.ui.js');
      toast.error(t('toasts.agentNotFound'));
      return;
    }

    if (agent.type !== 'twin') {
      const { toast } = await import('../whisper.ui.js');
      toast.warning(t('toasts.profileSetupTwinOnly'));
      return;
    }

    profileState.currentAgent = agent;
    await loadExistingProfile(agent);

    profileState.currentSection = 'intro';
    renderSection();
    updateProgress();

    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    soundUI.play('switch');
  } catch (error) {
    log.error('Failed to open twin profile:', error);
    const { toast } = await import('../whisper.ui.js');
    toast.error(t('toasts.couldNotOpenProfileSetup'));
  }
}

export function closeTwinProfile(): void {
  if (!profileState.profileModal) return;

  profileState.profileModal.classList.remove('open');
  document.body.style.overflow = '';
  profileState.currentAgent = null;
  profileState.profile = createEmptyProfile();
  profileState.currentSection = 'intro';
  soundUI.play('switch');
}
