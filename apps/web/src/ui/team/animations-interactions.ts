import { ANIMATION_PRESET, DURATION, EASING, STAGGER } from '../../config/animation-constants.js';
import type { SpeakerId } from '../../types/persona.js';
import { teamMemberElements, trackedTimeout } from './state.js';

let activeHoverAnimation: Animation | null = null;
let magneticAnimationFrame: number | null = null;

export function disposeTeamAnimations(): void {
  if (activeHoverAnimation) {
    activeHoverAnimation.cancel();
    activeHoverAnimation = null;
  }
  if (magneticAnimationFrame) {
    cancelAnimationFrame(magneticAnimationFrame);
    magneticAnimationFrame = null;
  }
}

export function startMagneticHover(element: HTMLElement): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  if (activeHoverAnimation) {
    activeHoverAnimation.cancel();
  }

  activeHoverAnimation = element.animate(
    [
      { transform: 'scale(1) translateY(0)', offset: 0 },
      { transform: 'scale(1.02) translateY(-2px)', offset: 0.4 },
      { transform: 'scale(1.05) translateY(-4px)', offset: 0.7 },
      { transform: 'scale(1.08) translateY(-6px)', offset: 1 },
    ],
    {
      duration: ANIMATION_PRESET.TEAM_HOVER.duration,
      easing: EASING.SPRING,
      fill: 'forwards',
    }
  );

  element.classList.add('pixar-hover');
}

export function stopMagneticHover(element: HTMLElement): void {
  if (magneticAnimationFrame) {
    cancelAnimationFrame(magneticAnimationFrame);
    magneticAnimationFrame = null;
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    element.style.transform = '';
    element.classList.remove('pixar-hover');
    return;
  }

  if (activeHoverAnimation) {
    activeHoverAnimation.cancel();
    activeHoverAnimation = null;
  }

  const computedStyle = getComputedStyle(element);
  const currentTransform = computedStyle.transform || 'none';

  const settleAnimation = element.animate(
    [
      { transform: currentTransform, offset: 0 },
      { transform: 'scale(1.02) translateY(-2px)', offset: 0.3 },
      { transform: 'scale(0.98) translateY(1px)', offset: 0.6 },
      { transform: 'scale(1) translateY(0)', offset: 1 },
    ],
    {
      duration: DURATION.SLOW,
      easing: EASING.STANDARD,
      fill: 'forwards',
    }
  );

  settleAnimation.onfinish = () => {
    element.style.transform = '';
  };

  element.classList.remove('pixar-hover');
}

export function updateMagneticPull(element: HTMLElement, event: MouseEvent): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  if (magneticAnimationFrame) {
    cancelAnimationFrame(magneticAnimationFrame);
  }

  magneticAnimationFrame = requestAnimationFrame(() => {
    const rect = element.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const deltaX = event.clientX - centerX;
    const deltaY = event.clientY - centerY;

    const maxOffset = 6;
    const offsetX = Math.max(-maxOffset, Math.min(maxOffset, deltaX * 0.15));
    const offsetY = Math.max(-maxOffset, Math.min(maxOffset, deltaY * 0.15));
    const rotateZ = (deltaX / rect.width) * 3;

    element.style.transform = `
      scale(1.08)
      translateX(${offsetX}px)
      translateY(${-6 + offsetY}px)
      rotateZ(${rotateZ}deg)
    `;
  });
}

export function playStepForward(personaId: SpeakerId): void {
  const element = teamMemberElements.get(personaId);
  if (!element) return;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const animation = element.animate(
    [
      { transform: 'scale(1) translateY(0) translateZ(0)', offset: 0 },
      { transform: 'scale(1.02, 0.96) translateY(2px) translateZ(0)', offset: 0.15 },
      { transform: 'scale(0.96, 1.06) translateY(-12px) translateZ(20px)', offset: 0.4 },
      { transform: 'scale(0.98, 1.04) translateY(-16px) translateZ(25px)', offset: 0.55 },
      { transform: 'scale(1.04, 0.96) translateY(-10px) translateZ(15px)', offset: 0.7 },
      { transform: 'scale(1) translateY(0)', offset: 1 },
    ],
    {
      duration: ANIMATION_PRESET.TEAM_SELECT.duration,
      easing: EASING.SPRING,
      fill: 'forwards',
    }
  );

  animation.onfinish = () => {
    element.style.transform = '';
  };
}

export function playStepBack(personaId: SpeakerId): void {
  const element = teamMemberElements.get(personaId);
  if (!element) return;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    element.style.transform = '';
    return;
  }

  const animation = element.animate(
    [
      { transform: 'scale(1.02) translateY(-4px)', offset: 0.3 },
      { transform: 'scale(0.98) translateY(1px)', offset: 0.6 },
      { transform: 'scale(1) translateY(0)', offset: 1 },
    ],
    {
      duration: ANIMATION_PRESET.TEAM_SELECT.duration - DURATION.MICRO,
      easing: EASING.STANDARD,
      fill: 'forwards',
    }
  );

  animation.onfinish = () => {
    element.style.transform = '';
  };
}

export function playTeamCheer(selectedId: SpeakerId): void {
  if (!teamMemberElements.has(selectedId)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  let delay = 0;
  const staggerMs = Math.min(
    STAGGER.TIGHT,
    DURATION.FAST_RELEASE / Math.max(1, teamMemberElements.size - 2)
  );

  for (const [id, element] of teamMemberElements.entries()) {
    if (id === selectedId) continue;

    trackedTimeout(() => {
      element.animate(
        [
          { transform: 'scale(1) translateY(0)', offset: 0 },
          { transform: 'scale(1.03) translateY(-3px)', offset: 0.3 },
          { transform: 'scale(0.98) translateY(1px)', offset: 0.6 },
          { transform: 'scale(1) translateY(0)', offset: 1 },
        ],
        {
          duration: DURATION.STANDARD,
          easing: EASING.SPRING,
        }
      );
    }, delay);

    delay += staggerMs;
  }
}
