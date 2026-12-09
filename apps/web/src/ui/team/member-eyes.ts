import { isPanelVisible } from '../../config/menu-visibility.js';
import { getPersonaColorConfig } from '../../config/persona-colors.js';
import { t } from '../../i18n/index.js';
import type { ApiAgent } from '../../services/agents.service.js';
import { rosterPreferences, type TeamMemberId } from '../../services/roster-preferences.service.js';
import { TEAM_MEMBERS, teamUnlockService } from '../../services/team-unlock.service.js';
import { addListener } from '../../utils/dom.js';
import { createLogger } from '../../utils/logger.js';
import { openMarketplace } from '../lazy-screens.js';
import { toast } from '../whisper.ui.js';
import { cleanupFunctions, getRosterContainer } from './state.js';

const log = createLogger('TeamUI');
const SVG_NS = 'http://www.w3.org/2000/svg';

export function getFirstName(fullName: string): string {
  return fullName.split(' ')[0] ?? fullName;
}

export function createAvatarEyesSVG(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'team-avatar-eyes');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(SVG_NS, 'defs');
  const gradient = document.createElementNS(SVG_NS, 'linearGradient');
  gradient.setAttribute('id', 'rosterEyeFill');
  gradient.setAttribute('x1', '0%');
  gradient.setAttribute('y1', '0%');
  gradient.setAttribute('x2', '0%');
  gradient.setAttribute('y2', '100%');

  const stop1 = document.createElementNS(SVG_NS, 'stop');
  stop1.setAttribute('offset', '0%');
  stop1.setAttribute('stop-color', 'var(--color-avatar-eye-light, #ffffff)');
  const stop2 = document.createElementNS(SVG_NS, 'stop');
  stop2.setAttribute('offset', '100%');
  stop2.setAttribute('stop-color', 'var(--color-avatar-eye-shade, #f0f0f0)');

  gradient.appendChild(stop1);
  gradient.appendChild(stop2);
  defs.appendChild(gradient);
  svg.appendChild(defs);

  const leftEye = document.createElementNS(SVG_NS, 'ellipse');
  leftEye.setAttribute('class', 'eye-main eye-left');
  leftEye.setAttribute('cx', '36');
  leftEye.setAttribute('cy', '47');
  leftEye.setAttribute('rx', '8');
  leftEye.setAttribute('ry', '10');
  leftEye.setAttribute('fill', 'url(#rosterEyeFill)');

  const leftSparkle = document.createElementNS(SVG_NS, 'circle');
  leftSparkle.setAttribute('class', 'sparkle sparkle-left');
  leftSparkle.setAttribute('cx', '34');
  leftSparkle.setAttribute('cy', '43');
  leftSparkle.setAttribute('r', '2');
  leftSparkle.setAttribute('fill', 'white');

  const rightEye = document.createElementNS(SVG_NS, 'ellipse');
  rightEye.setAttribute('class', 'eye-main eye-right');
  rightEye.setAttribute('cx', '64');
  rightEye.setAttribute('cy', '47');
  rightEye.setAttribute('rx', '8');
  rightEye.setAttribute('ry', '10');
  rightEye.setAttribute('fill', 'url(#rosterEyeFill)');

  const rightSparkle = document.createElementNS(SVG_NS, 'circle');
  rightSparkle.setAttribute('class', 'sparkle sparkle-right');
  rightSparkle.setAttribute('cx', '62');
  rightSparkle.setAttribute('cy', '43');
  rightSparkle.setAttribute('r', '2');
  rightSparkle.setAttribute('fill', 'white');

  svg.appendChild(leftEye);
  svg.appendChild(leftSparkle);
  svg.appendChild(rightEye);
  svg.appendChild(rightSparkle);

  return svg;
}

export function getAddableMemberIds(): string[] {
  const unlockState = teamUnlockService.getState();
  if (!unlockState) return [];
  return TEAM_MEMBERS.filter(
    (m) =>
      m.id !== 'ferni' &&
      unlockState.unlockedMembers.has(m.id) &&
      !rosterPreferences.isMemberVisible(m.id as TeamMemberId)
  ).map((m) => m.id);
}

export function createAddableTeamMemberElement(
  member: (typeof TEAM_MEMBERS)[number],
  agent?: ApiAgent
): HTMLElement {
  const element = document.createElement('div');
  element.className = 'team-member team-member--addable';
  element.setAttribute('data-persona-id', member.id);
  element.setAttribute('role', 'button');
  element.setAttribute('tabindex', '0');
  element.setAttribute('aria-label', t('teamRoster.addToTeam', { name: member.displayName }));

  const colors = agent?.colors || getPersonaColorConfig(member.id);
  const gradient =
    colors?.gradient ||
    `linear-gradient(135deg, ${colors?.secondary || 'var(--persona-secondary, #3d5a35)'}, ${colors?.primary || 'var(--persona-primary, #4a6741)'})`;

  const displayName = member.displayName;
  const initials = member.displayName
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  element.innerHTML = `
    <div class="team-avatar-container">
      <div class="team-avatar-ring team-avatar-ring--addable"></div>
      <div class="team-avatar team-avatar--addable" data-persona="${member.id}" style="--persona-gradient: ${gradient};">
        ${initials}
      </div>
      <div class="team-add-badge" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
          <line x1="12" y1="5" x2="12" y2="19"></line>
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
      </div>
    </div>
    <span class="team-name">${displayName}</span>
  `;

  return element;
}

export function attachAddableMemberListener(
  element: HTMLElement,
  member: (typeof TEAM_MEMBERS)[number]
): void {
  const memberId = member.id as TeamMemberId;

  const handleAdd = () => {
    log.info('Adding member to roster from home screen:', member.displayName);
    rosterPreferences.addMember(memberId);

    void import('../sound.ui.js').then(({ soundUI }) => {
      soundUI.play('success');
    });

    toast.show({ message: t('toasts.addedToTeam', { name: member.displayName }), duration: 2500 });
  };

  cleanupFunctions.push(
    addListener(element, 'click', (e) => {
      e.stopPropagation();
      handleAdd();
    })
  );

  cleanupFunctions.push(
    addListener(element, 'keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleAdd();
      }
    })
  );
}

export function addMarketplaceButton(): void {
  const rosterContainer = getRosterContainer();
  if (!rosterContainer || !isPanelVisible('marketplace')) return;
  if (document.getElementById('marketplaceBtn')) return;

  const marketplaceBtn = document.createElement('button');
  marketplaceBtn.id = 'marketplaceBtn';
  marketplaceBtn.className = 'team-member team-member--marketplace';
  marketplaceBtn.setAttribute('role', 'button');
  marketplaceBtn.setAttribute('tabindex', '0');
  marketplaceBtn.setAttribute('aria-label', t('teamRoster.addMoreAgents'));
  marketplaceBtn.innerHTML = `
    <div class="team-avatar-container">
      <div class="team-avatar-ring marketplace-ring"></div>
      <div class="team-avatar marketplace-avatar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="12" y1="5" x2="12" y2="19"></line>
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
      </div>
    </div>
    <span class="team-name">${t('teamRoster.more')}</span>
  `;

  rosterContainer.appendChild(marketplaceBtn);

  cleanupFunctions.push(
    addListener(marketplaceBtn, 'click', (e) => {
      e.stopPropagation();
      void openMarketplace();
    })
  );

  cleanupFunctions.push(
    addListener(marketplaceBtn, 'touchend', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void openMarketplace();
    })
  );

  log.debug('Added marketplace button to roster');
}
