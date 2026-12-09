import { ANIMATION_PRESET, DURATION, EASING } from '../../config/animation-constants.js';
import { getPersona } from '../../config/personas.js';
import type { PersonaId } from '../../types/persona.js';
import { trackedTimeout } from './state.js';

export {
  disposeTeamAnimations,
  playStepBack,
  playStepForward,
  playTeamCheer,
  startMagneticHover,
  stopMagneticHover,
  updateMagneticPull,
} from './animations-interactions.js';

export function createEnergyTransfer(
  fromEl: HTMLElement,
  toEl: HTMLElement,
  toPersonaId: PersonaId
): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const fromRect = fromEl.getBoundingClientRect();
  const toRect = toEl.getBoundingClientRect();

  const persona = getPersona(toPersonaId);
  const color = persona.colors?.primary ?? 'var(--persona-primary)';
  const glow = persona.colors?.glow ?? 'var(--persona-glow)';

  const orb = document.createElement('div');
  orb.className = 'energy-orb';
  orb.style.cssText = `
    position: fixed;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: radial-gradient(circle, ${color} 0%, transparent 70%);
    box-shadow: 0 0 20px ${glow}, 0 0 40px ${glow}, 0 0 60px ${glow};
    pointer-events: none;
    z-index: var(--z-modal);
    transform: translate(-50%, -50%);
    left: ${fromRect.left + fromRect.width / 2}px;
    top: ${fromRect.top + fromRect.height / 2}px;
  `;

  document.body.appendChild(orb);

  const startX = fromRect.left + fromRect.width / 2;
  const startY = fromRect.top + fromRect.height / 2;
  const endX = toRect.left + toRect.width / 2;
  const endY = toRect.top + toRect.height / 2;
  const midX = (startX + endX) / 2;
  const midY = Math.min(startY, endY) - 30;

  orb.animate(
    [
      {
        left: `${startX}px`,
        top: `${startY}px`,
        transform: 'translate(-50%, -50%) scale(0.5)',
        opacity: 0,
      },
      {
        left: `${startX}px`,
        top: `${startY}px`,
        transform: 'translate(-50%, -50%) scale(1.2)',
        opacity: 1,
        offset: 0.15,
      },
      {
        left: `${midX}px`,
        top: `${midY}px`,
        transform: 'translate(-50%, -50%) scale(1.5)',
        opacity: 1,
        offset: 0.5,
      },
      {
        left: `${endX}px`,
        top: `${endY}px`,
        transform: 'translate(-50%, -50%) scale(1.2)',
        opacity: 1,
        offset: 0.85,
      },
      {
        left: `${endX}px`,
        top: `${endY}px`,
        transform: 'translate(-50%, -50%) scale(2)',
        opacity: 0,
      },
    ],
    {
      duration: ANIMATION_PRESET.TEAM_SELECT.duration + DURATION.FAST,
      easing: EASING.SPRING,
      fill: 'forwards',
    }
  );

  let particleCount = 0;
  const maxParticles = 8;
  const particleInterval = setInterval(() => {
    if (particleCount >= maxParticles) {
      clearInterval(particleInterval);
      return;
    }

    const t = particleCount / maxParticles;
    const x = (1 - t) * (1 - t) * startX + 2 * (1 - t) * t * midX + t * t * endX;
    const y = (1 - t) * (1 - t) * startY + 2 * (1 - t) * t * midY + t * t * endY;

    createTrailParticle(x, y, color);
    particleCount++;
  }, DURATION.MICRO - 10);

  trackedTimeout(() => orb.remove(), DURATION.DRAMATIC);
}

function createTrailParticle(x: number, y: number, color: string): void {
  const particle = document.createElement('div');
  particle.style.cssText = `
    position: fixed;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: ${color};
    pointer-events: none;
    z-index: var(--z-modal);
    left: ${x}px;
    top: ${y}px;
    transform: translate(-50%, -50%);
    opacity: 0.8;
  `;

  document.body.appendChild(particle);

  particle.animate(
    [
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 0.8 },
      { transform: 'translate(-50%, -50%) scale(0)', opacity: 0 },
    ],
    {
      duration: ANIMATION_PRESET.TEAM_SELECT.duration,
      easing: EASING.EASE_OUT,
    }
  );

  trackedTimeout(() => particle.remove(), ANIMATION_PRESET.TEAM_SELECT.duration);
}
