import { DURATION, EASING } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { rosterPreferences, type TeamMemberId } from '../../services/roster-preferences.service.js';
import {
  clearNewlyUnlocked,
  getMemberStatus,
  getTeamMember,
  TEAM_MEMBERS,
  teamUnlockService,
  type TeamMemberId as UnlockTeamMemberId,
} from '../../services/team-unlock.service.js';
import type { PersonaId } from '../../types/persona.js';
import { addClass, removeClass } from '../../utils/dom.js';
import { createLogger } from '../../utils/logger.js';
import { applyLockState } from '../team-lock-state.js';
import { toast } from '../whisper.ui.js';
import { announceToScreenReader, teamMemberElements, trackedTimeout } from './state.js';

const log = createLogger('TeamUI');

export function syncUnlockedMembersWithRoster(): boolean {
  const unlockState = teamUnlockService.getState();
  if (!unlockState) {
    log.debug('Unlock state not ready, will sync on first state change');
    return false;
  }

  let syncedCount = 0;

  for (const member of TEAM_MEMBERS) {
    if (member.id === 'ferni') continue;

    const memberId = member.id as TeamMemberId;
    const isUnlocked = unlockState.unlockedMembers.has(member.id);
    const isInRoster = rosterPreferences.isMemberVisible(memberId);

    if (isUnlocked && !isInRoster) {
      log.info('Syncing unlocked member to roster:', member.displayName);
      rosterPreferences.addMember(memberId);
      syncedCount++;
    }
  }

  if (syncedCount > 0) {
    log.info(`Synced ${syncedCount} unlocked member(s) to roster`);
  }

  return syncedCount > 0;
}

export function showLockedMemberFeedback(
  personaId: PersonaId,
  memberConfig: ReturnType<typeof getTeamMember>,
  status: ReturnType<typeof getMemberStatus>
): void {
  const element = teamMemberElements.get(personaId);

  if (element) {
    addClass(element, 'team-member--locked-feedback');
    trackedTimeout(() => removeClass(element, 'team-member--locked-feedback'), DURATION.DRAMATIC);
  }

  const name = memberConfig?.displayName || personaId;
  const message =
    status.lockReason || memberConfig?.teaserMessage || t('teamRoster.notAvailableYet', { name });

  announceToScreenReader(message);

  const progressPercent = Math.round(status.progress * 100);
  const toastMessage =
    status.progress > 0
      ? t('teamRoster.lockedWithProgress', { message, percent: progressPercent })
      : message;
  toast.show({ message: toastMessage, duration: 3500 });

  log.debug('Showed locked member feedback:', { personaId, progress: status.progress });
}

export function updateTeamMemberLockStates(
  state: ReturnType<typeof teamUnlockService.getState>
): void {
  if (!state) return;

  for (const [personaId, element] of teamMemberElements.entries()) {
    if (element.classList.contains('team-member--marketplace-agent')) continue;

    const isLocked = !state.unlockedMembers.has(personaId as UnlockTeamMemberId);
    const status = state.memberStatuses.get(personaId as UnlockTeamMemberId);

    if (isLocked) {
      addClass(element, 'team-member--locked');
      if (status && status.progress >= 0.8) {
        addClass(element, 'team-member--almost-unlocked');
      } else {
        removeClass(element, 'team-member--almost-unlocked');
      }
    } else {
      removeClass(element, 'team-member--locked', 'team-member--almost-unlocked');
    }

    applyLockState(element, personaId as UnlockTeamMemberId, isLocked, personaId === 'ferni');

    const memberConfig = getTeamMember(personaId as UnlockTeamMemberId);
    const name = memberConfig?.displayName || personaId;
    const ariaLabel = isLocked
      ? t('teamRoster.lockedAria', { name })
      : t('teamRoster.talkTo', { name });
    element.setAttribute('aria-label', ariaLabel);

    const progressRing = element.querySelector(
      '.team-progress-ring circle:last-child'
    ) as SVGCircleElement | null;
    if (progressRing && status) {
      progressRing.setAttribute('stroke-dasharray', `${status.progress * 100}, 100`);
    }

    const mysteryIndicator = element.querySelector('.team-mystery-indicator') as HTMLElement | null;
    if (mysteryIndicator) {
      mysteryIndicator.style.display = isLocked ? '' : 'none';
    }

    const progressHint = element.querySelector('.team-progress-hint') as HTMLElement | null;
    if (progressHint) {
      progressHint.style.display = isLocked ? '' : 'none';
      if (isLocked && status && status.progress > 0) {
        progressHint.textContent = t('teamRoster.percentDiscovered', {
          percent: Math.round(status.progress * 100),
        });
      }
    }
  }

  log.debug('Updated team member lock states', {
    unlocked: Array.from(state.unlockedMembers),
  });
}

export function celebrateMemberUnlock(personaId: PersonaId): void {
  const element = teamMemberElements.get(personaId);
  if (!element) return;

  const memberConfig = getTeamMember(personaId as UnlockTeamMemberId);
  const name = memberConfig?.displayName || personaId;

  log.info('Celebrating unlock:', name);
  announceToScreenReader(t('teamRoster.nowAvailable', { name }));
  addClass(element, 'team-member--just-unlocked');

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  void element
    .animate(
      [
        { transform: 'scale(1)', filter: 'brightness(1)' },
        { transform: 'scale(1.2)', filter: 'brightness(1.3)' },
        { transform: 'scale(1)', filter: 'brightness(1)' },
      ],
      {
        duration: DURATION.CELEBRATION,
        easing: EASING.SPRING,
      }
    )
    .finished.then(() => {
      removeClass(element, 'team-member--just-unlocked');
    });

  const celebrationToast = document.createElement('div');
  celebrationToast.className = 'ferni-toast ferni-toast--celebration';
  celebrationToast.innerHTML = `
    <span class="ferni-toast__message">${t('teamRoster.unlocked', { name })}</span>
  `;
  celebrationToast.style.cssText = `
    position: fixed;
    bottom: calc(80px + env(safe-area-inset-bottom, 0px));
    left: 50%;
    transform: translateX(-50%) translateY(12px);
    background: rgba(30, 30, 35, 0.75);
    backdrop-filter: blur(var(--glass-blur-medium, 16px));
    -webkit-backdrop-filter: blur(var(--glass-blur-medium, 16px));
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: var(--color-text-primary, #faf6f0);
    padding: 6px 14px;
    border-radius: 20px;
    box-shadow: var(--shadow-lg, 0 4px 20px rgba(74, 103, 65, 0.2), 0 2px 8px rgba(0, 0, 0, 0.2));
    font-size: 12px;
    font-weight: 500;
    z-index: var(--z-toast);
    opacity: 0;
    transition: opacity 0.2s ease, transform 0.2s ease;
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
  `;

  document.body.appendChild(celebrationToast);

  requestAnimationFrame(() => {
    celebrationToast.style.opacity = '1';
    celebrationToast.style.transform = 'translateX(-50%) translateY(0)';
  });

  trackedTimeout(() => {
    celebrationToast.style.opacity = '0';
    celebrationToast.style.transform = 'translateX(-50%) translateY(20px)';
    trackedTimeout(() => celebrationToast.remove(), DURATION.SLOW);
    clearNewlyUnlocked();
  }, DURATION.AMBIENT_FAST);
}
