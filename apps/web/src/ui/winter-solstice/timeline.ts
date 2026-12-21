/**
 * GSAP animation sequence and team-gathering choreography for Winter Solstice UI.
 *
 * @module ui/winter-solstice/timeline
 */

import { DURATION } from '../../config/animation-constants.js';
import { gsap } from '../../utils/gsap-setup.js';
import { haptics } from '../../utils/haptics.js';
import { ferniExpressions } from '../ferni-expressions.ui.js';
import { soundUI } from '../sound.ui.js';
import {
  generateAmbientStars,
  generateMemoryStars,
  getPersonaInitial,
} from './content-and-stars.js';
import {
  createConstellationLines,
  createSnowParticles,
  createStar,
} from './scene-svg.js';
import type { SolsticeContext, SolsticeReflection, Star } from './types.js';

const toSeconds = (ms: number) => ms / 1000;

function animateTeamGathering(container: HTMLElement, members: string[]): void {
  if (!members.length) return;

  const orbs = members.slice(0, 6).map((id, i) => {
    const orb = document.createElement('div');
    orb.className = `solstice-team-orb team-${id}`;
    orb.innerHTML = `
        <div class="team-orb-inner">
          <span class="team-orb-initial">${getPersonaInitial(id)}</span>
        </div>
      `;
    orb.style.setProperty('--orb-color', `var(--persona-${id}, var(--color-ferni))`);
    orb.style.setProperty('--orb-delay', `${i * 150}ms`);
    return orb;
  });

  orbs.forEach((orb) => container.appendChild(orb));

  gsap.fromTo(
    orbs,
    { opacity: 0, scale: 0, y: 50 },
    {
      opacity: 1,
      scale: 1,
      y: 0,
      duration: toSeconds(DURATION.SLOW),
      stagger: 0.15,
      ease: 'back.out(1.7)',
    }
  );

  orbs.forEach((orb, i) => {
    gsap.to(orb, {
      y: -10 + Math.random() * 20,
      x: -5 + Math.random() * 10,
      duration: 2 + Math.random(),
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
      delay: i * 0.3,
    });
  });
}

function startContinuousEffects(
  snowParticles: SVGElement[],
  ambientStars: Star[],
  starsLayer: Element | null
): void {
  snowParticles.forEach((particle) => {
    const duration = 8 + Math.random() * 4;
    const delay = Math.random() * 4;

    gsap.to(particle, {
      y: `+=1200`,
      x: `+=${(Math.random() - 0.5) * 100}`,
      duration,
      delay,
      repeat: -1,
      ease: 'none',
      modifiers: {
        y: (y: string) => parseFloat(y) % 1200,
      },
    });
  });

  ambientStars.forEach((_star, i) => {
    const star = starsLayer?.children[i] as SVGElement;
    if (!star) return;

    gsap.to(star, {
      opacity: 0.2 + Math.random() * 0.6,
      scale: 0.8 + Math.random() * 0.4,
      duration: 1 + Math.random() * 2,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
      delay: Math.random() * 3,
    });
  });
}

function appendStoryActs(
  masterTimeline: gsap.core.Timeline,
  container: HTMLElement,
  svg: SVGElement,
  context: SolsticeContext,
  content: SolsticeReflection,
  memoryStars: Star[]
): void {
  const auroraLayer = svg.querySelector('.aurora-layer');
  const starsLayer = svg.querySelector('.stars-layer');
  const constellationLayer = svg.querySelector('.constellation-layer');
  const sunLayer = svg.querySelector('.sun-layer');
  const sunCore = svg.querySelector('.sun-core');
  const mountainLayers = svg.querySelectorAll('.mountain-layer');
  const fogLayer = svg.querySelector('.fog-layer');

  const titleEl = container.querySelector('.solstice-title');
  const subtitleEl = container.querySelector('.solstice-subtitle');
  const reflectionEl = container.querySelector('.solstice-reflection');
  const promiseEl = container.querySelector('.solstice-promise');
  const teamGathering = container.querySelector('.solstice-team-gathering');

  masterTimeline
    .fromTo(container, { opacity: 0 }, { opacity: 1, duration: toSeconds(DURATION.DELIBERATE) })
    .to(
      starsLayer?.querySelectorAll('.solstice-star') || [],
      {
        opacity: () => 0.3 + Math.random() * 0.7,
        scale: 1,
        duration: toSeconds(DURATION.SLOW),
        stagger: { amount: 1.5, from: 'random' },
        ease: 'power2.out',
      },
      '<0.5'
    )
    .to(auroraLayer, { opacity: 0.6, duration: toSeconds(DURATION.DRAMATIC), ease: 'power1.inOut' }, '<1');

  if (memoryStars.length > 0) {
    masterTimeline
      .to(constellationLayer?.querySelectorAll('.solstice-star') || [], {
        opacity: 1,
        scale: 1.2,
        duration: toSeconds(DURATION.SLOW),
        stagger: 0.3,
        ease: 'elastic.out(1, 0.5)',
      })
      .to(
        constellationLayer?.querySelectorAll('line') || [],
        {
          opacity: 0.6,
          strokeDashoffset: 0,
          duration: toSeconds(DURATION.MODERATE),
          stagger: 0.2,
          ease: 'power2.inOut',
        },
        '<0.5'
      )
      .to(reflectionEl, { opacity: 1, y: 0, duration: toSeconds(DURATION.SLOW), ease: 'power2.out' }, '<');

    if (reflectionEl) {
      reflectionEl.textContent = content.reflection;
      gsap.set(reflectionEl, { opacity: 0, y: 20 });
    }
  }

  masterTimeline
    .to(sunLayer, { y: -350, duration: toSeconds(2000), ease: 'power1.out' })
    .to(sunCore, { scale: 1.3, duration: toSeconds(DURATION.DRAMATIC), ease: 'power2.out' }, '<')
    .add(() => {
      container.classList.add('solstice-dawn');
      ferniExpressions.delight();
    }, '<0.5')
    .to(fogLayer, { opacity: 0.4, y: -50, duration: toSeconds(DURATION.DRAMATIC), ease: 'power1.inOut' }, '<')
    .to(titleEl, { opacity: 1, y: 0, duration: toSeconds(DURATION.SLOW), ease: 'power2.out' }, '<0.5');

  if (titleEl) {
    titleEl.textContent = content.title;
    gsap.set(titleEl, { opacity: 0, y: -20 });
  }
  if (subtitleEl) {
    subtitleEl.textContent = content.subtitle;
    gsap.set(subtitleEl, { opacity: 0 });
  }

  masterTimeline
    .to(subtitleEl, { opacity: 0.8, duration: toSeconds(DURATION.SLOW), ease: 'power2.out' })
    .to(
      mountainLayers,
      {
        y: (_i: number, target: Element) => -10 - Array.from(mountainLayers).indexOf(target) * 5,
        duration: toSeconds(DURATION.DRAMATIC),
        ease: 'power1.out',
        stagger: 0.1,
      },
      '<'
    );

  if (context.unlockedTeamMembers?.length) {
    masterTimeline.add(() => {
      animateTeamGathering(teamGathering as HTMLElement, context.unlockedTeamMembers || []);
    });
  }

  masterTimeline
    .to(reflectionEl, { opacity: 0.3, duration: toSeconds(DURATION.SLOW) })
    .to(promiseEl, { opacity: 1, y: 0, duration: toSeconds(DURATION.SLOW), ease: 'power2.out' });

  if (promiseEl) {
    promiseEl.textContent = content.promise;
    gsap.set(promiseEl, { opacity: 0, y: 20 });
  }
}

export function runSolsticeSequence(
  container: HTMLElement,
  scene: HTMLElement,
  context: SolsticeContext,
  content: SolsticeReflection,
  onComplete: () => void
): gsap.core.Timeline | null {
  const svg = scene.querySelector('.solstice-scene') as SVGElement;
  if (!svg) return null;

  const starsLayer = svg.querySelector('.stars-layer');
  const constellationLayer = svg.querySelector('.constellation-layer');
  const snowLayer = svg.querySelector('.snow-layer');

  const memoryStars = generateMemoryStars(context.topTopics || []);
  const ambientStars = generateAmbientStars(50);

  ambientStars.forEach((star) => {
    starsLayer?.appendChild(createStar(star));
  });
  memoryStars.forEach((star) => {
    constellationLayer?.appendChild(createStar(star));
  });
  if (memoryStars.length > 1) {
    constellationLayer?.insertBefore(
      createConstellationLines(memoryStars),
      constellationLayer.firstChild
    );
  }

  const snowParticles = createSnowParticles(30);
  snowParticles.forEach((p) => snowLayer?.appendChild(p));

  soundUI.play('celebrate');
  haptics.bigWin();

  const masterTimeline = gsap.timeline({ onComplete });
  appendStoryActs(masterTimeline, container, svg, context, content, memoryStars);
  startContinuousEffects(snowParticles, ambientStars, starsLayer);

  return masterTimeline;
}
